#!/usr/bin/env python3
"""Helper utilities for unattended iOS/Watch app signing renewal."""

from __future__ import annotations

import argparse
import datetime
import json
import os
import plistlib
import sys
from typing import Any
from xml.sax.saxutils import escape as xml_escape


def _first_non_empty(*values: Any) -> Any:
    for v in values:
        if v is not None and v != "":
            return v
    return None


def _extract_device(raw: dict[str, Any]) -> dict[str, Any]:
    props = raw.get("properties") or {}
    hw = props.get("hardware") or {}
    conn = props.get("connection") or {}
    state = props.get("state") or {}

    legacy_hw = raw.get("hardwareProperties") or {}
    legacy_conn = raw.get("connectionProperties") or {}
    legacy_dev = raw.get("deviceProperties") or {}

    return {
        "identifier": raw.get("identifier") or "",
        "udid": _first_non_empty(hw.get("udid"), legacy_hw.get("udid")) or "",
        "name": _first_non_empty(state.get("name"), legacy_dev.get("name")) or "",
        "productFamily": _first_non_empty(
            hw.get("productFamily"), hw.get("deviceType"), legacy_hw.get("deviceType")
        )
        or "",
        "osPlatform": _first_non_empty(
            hw.get("osPlatform"), hw.get("platform"), legacy_hw.get("platform")
        )
        or "",
        "fidelity": _first_non_empty(
            hw.get("fidelity"), hw.get("reality"), legacy_hw.get("reality")
        )
        or "",
        "pairingState": _first_non_empty(
            conn.get("pairingState"), legacy_conn.get("pairingState")
        )
        or "",
        "transportType": _first_non_empty(
            conn.get("transportType"), legacy_conn.get("transportType")
        )
        or "",
        "tunnelState": _first_non_empty(
            conn.get("state"), legacy_conn.get("tunnelState")
        )
        or "",
        "lastConnectionDate": _first_non_empty(
            conn.get("lastConnectionDate"), legacy_conn.get("lastConnectionDate")
        ),
    }


def _last_connection_sort_key(value: Any) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            normalized = value.replace("Z", "+00:00")
            return datetime.datetime.fromisoformat(normalized).timestamp()
        except ValueError:
            return 0.0
    return 0.0


def cmd_select_device(args: argparse.Namespace) -> int:
    with open(args.json_path, "r", encoding="utf-8") as f:
        payload = json.load(f)

    devices = [_extract_device(d) for d in (payload.get("result") or {}).get("devices") or []]
    requested = (args.device_id or "").strip()
    target_platform = (args.platform or "ios").lower()
    expected_family = "applewatch" if target_platform == "watchos" else "iphone"
    platform_label = "Apple Watch" if target_platform == "watchos" else "iPhone"

    if requested:
        matches = [
            d
            for d in devices
            if requested in (d["udid"], d["identifier"], d["name"])
        ]
        if not matches:
            sys.stderr.write(f"Specified device not found in devicectl list: {requested}\n")
            return 1
        chosen = matches[0]
        if chosen["pairingState"] != "paired":
            sys.stderr.write(
                f"Specified device is not paired (state={chosen['pairingState']}): {chosen['name'] or requested}\n"
            )
            return 1
    else:
        candidates = [
            d
            for d in devices
            if d["osPlatform"].lower() == target_platform
            and d["productFamily"].lower() == expected_family
            and d["fidelity"].lower() in ("", "physical")
            and d["pairingState"] == "paired"
            and d["udid"]
        ]
        if not candidates:
            sys.stderr.write(
                f"No paired physical {platform_label} found via devicectl (check Wi-Fi or USB connection).\n"
            )
            return 1

        candidates.sort(
            key=lambda d: (
                1 if d["tunnelState"] == "connected" else 0,
                1 if d["transportType"] == "wired" else 0,
                _last_connection_sort_key(d["lastConnectionDate"]),
            ),
            reverse=True,
        )
        chosen = candidates[0]

    if not chosen["udid"]:
        sys.stderr.write(f"Selected device has no UDID: {chosen['name'] or chosen['identifier']}\n")
        return 1

    print(json.dumps(chosen, ensure_ascii=False))
    return 0


def _load_mobileprovision(path: str) -> dict[str, Any] | None:
    try:
        with open(path, "rb") as f:
            raw = f.read()
    except OSError:
        return None
    start = raw.find(b"<?xml")
    if start == -1:
        start = raw.find(b"<plist")
    end = raw.find(b"</plist>")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        data = plistlib.loads(raw[start : end + len(b"</plist>")])
    except Exception:
        return None
    return data if isinstance(data, dict) else None


def _as_utc(dt: datetime.datetime) -> datetime.datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=datetime.timezone.utc)
    return dt.astimezone(datetime.timezone.utc)


def _matches_bundle_prefix(app_id: str, bundle_prefix: str) -> bool:
    if "." not in app_id:
        return False
    _, bundle_id = app_id.split(".", 1)
    return bundle_id == bundle_prefix or bundle_id.startswith(f"{bundle_prefix}.")


def cmd_find_expiring_profiles(args: argparse.Namespace) -> int:
    if args.now_iso:
        now = _as_utc(datetime.datetime.fromisoformat(args.now_iso.replace("Z", "+00:00")))
    else:
        now = datetime.datetime.now(datetime.timezone.utc)

    threshold_seconds = args.threshold_days * 86400
    matched: list[str] = []

    for directory in args.profile_dir:
        if not os.path.isdir(directory):
            continue
        for entry in sorted(os.listdir(directory)):
            if not entry.endswith(".mobileprovision"):
                continue
            full_path = os.path.join(directory, entry)
            pl = _load_mobileprovision(full_path)
            if not pl:
                continue
            entitlements = pl.get("Entitlements") or {}
            app_id = str(entitlements.get("application-identifier") or "")
            if not _matches_bundle_prefix(app_id, args.bundle_prefix):
                continue

            if args.force:
                matched.append(full_path)
                continue

            expires = pl.get("ExpirationDate")
            if not isinstance(expires, datetime.datetime):
                matched.append(full_path)
                continue

            remaining = (_as_utc(expires) - now).total_seconds()
            if remaining < threshold_seconds:
                matched.append(full_path)

    for path in matched:
        print(path)
    return 0


def cmd_inspect_profile(args: argparse.Namespace) -> int:
    pl = _load_mobileprovision(args.profile_path)
    if not pl:
        sys.stderr.write(f"Failed to parse provisioning profile: {args.profile_path}\n")
        return 1

    entitlements = pl.get("Entitlements") or {}
    created = pl.get("CreationDate")
    expires = pl.get("ExpirationDate")
    info = {
        "applicationIdentifier": str(entitlements.get("application-identifier") or ""),
        "creationDate": _as_utc(created).isoformat().replace("+00:00", "Z")
        if isinstance(created, datetime.datetime)
        else "",
        "expirationDate": _as_utc(expires).isoformat().replace("+00:00", "Z")
        if isinstance(expires, datetime.datetime)
        else "",
        "provisionedDevices": list(pl.get("ProvisionedDevices") or []),
    }
    print(json.dumps(info, ensure_ascii=False))
    return 0


def cmd_render_plist(args: argparse.Namespace) -> int:
    if not (0 <= args.weekday <= 6):
        sys.stderr.write(f"weekday must be 0..6, got {args.weekday}\n")
        return 1
    if not (0 <= args.hour <= 23):
        sys.stderr.write(f"hour must be 0..23, got {args.hour}\n")
        return 1
    if not (0 <= args.minute <= 59):
        sys.stderr.write(f"minute must be 0..59, got {args.minute}\n")
        return 1

    with open(args.template, "r", encoding="utf-8") as f:
        content = f.read()

    replacements = {
        "__LABEL__": xml_escape(args.label),
        "__REPO_ROOT__": xml_escape(args.repo_root),
        "__HOME__": xml_escape(args.home),
        "__DEVICE_ID__": xml_escape(args.device_id),
        "__WATCH_DEVICE_ID__": xml_escape(args.watch_device_id),
        "__BUILD_CONFIGURATION__": xml_escape(args.build_configuration),
        "__LOG_DIR__": xml_escape(args.log_dir),
        "__WEEKDAY__": str(args.weekday),
        "__HOUR__": str(args.hour),
        "__MINUTE__": str(args.minute),
    }

    for token, value in replacements.items():
        content = content.replace(token, value)

    if args.output == "-":
        sys.stdout.write(content)
    else:
        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(content)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Helpers for scripts/ios-renew.sh")
    sub = parser.add_subparsers(dest="command", required=True)

    p_select = sub.add_parser(
        "select-device", help="Select target paired iPhone or Apple Watch from devicectl JSON"
    )
    p_select.add_argument("--json", dest="json_path", required=True)
    p_select.add_argument("--device-id", default="")
    p_select.add_argument("--platform", choices=["ios", "watchos"], default="ios")
    p_select.set_defaults(func=cmd_select_device)

    p_exp = sub.add_parser(
        "find-expiring-profiles", help="List cached provisioning profiles nearing expiration"
    )
    p_exp.add_argument("--bundle-prefix", required=True)
    p_exp.add_argument("--threshold-days", type=float, default=5.0)
    p_exp.add_argument("--force", action="store_true")
    p_exp.add_argument("--now-iso", default="")
    p_exp.add_argument("--profile-dir", action="append", required=True)
    p_exp.set_defaults(func=cmd_find_expiring_profiles)

    p_inspect = sub.add_parser("inspect-profile", help="Inspect embedded.mobileprovision metadata")
    p_inspect.add_argument("profile_path")
    p_inspect.set_defaults(func=cmd_inspect_profile)

    p_render = sub.add_parser("render-plist", help="Render LaunchAgent plist from template")
    p_render.add_argument("--template", required=True)
    p_render.add_argument("--output", required=True)
    p_render.add_argument("--label", required=True)
    p_render.add_argument("--repo-root", required=True)
    p_render.add_argument("--home", required=True)
    p_render.add_argument("--device-id", default="")
    p_render.add_argument("--watch-device-id", default="")
    p_render.add_argument("--build-configuration", default="Debug")
    p_render.add_argument("--log-dir", required=True)
    p_render.add_argument("--weekday", type=int, default=6)
    p_render.add_argument("--hour", type=int, default=10)
    p_render.add_argument("--minute", type=int, default=0)
    p_render.set_defaults(func=cmd_render_plist)

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
