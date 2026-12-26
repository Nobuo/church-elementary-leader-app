import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const HELPERS = path.join(REPO_ROOT, 'scripts/ios-renew-helpers.py');
const RENEW_SCRIPT = path.join(REPO_ROOT, 'scripts/ios-renew.sh');
const AGENT_SCRIPT = path.join(REPO_ROOT, 'scripts/ios-renew-agent.sh');
const PLIST_TEMPLATE = path.join(
  REPO_ROOT,
  'scripts/launchd/local.mach-leader.ios-renew.plist.template',
);

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ios-renew-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeFakeMobileProvision(opts: {
  appId: string;
  creationDate: string;
  expirationDate: string;
  devices?: string[];
}): Buffer {
  const devicesXml = (opts.devices ?? ['UDID-IPHONE-1'])
    .map((d) => `\t\t<string>${d}</string>`)
    .join('\n');
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>CreationDate</key>
\t<date>${opts.creationDate}</date>
\t<key>ExpirationDate</key>
\t<date>${opts.expirationDate}</date>
\t<key>Entitlements</key>
\t<dict>
\t\t<key>application-identifier</key>
\t\t<string>${opts.appId}</string>
\t</dict>
\t<key>ProvisionedDevices</key>
\t<array>
${devicesXml}
\t</array>
</dict>
</plist>`;
  // CMS 署名ラッパーの前後にバイナリノイズを模倣
  return Buffer.concat([
    Buffer.from([0x30, 0x82, 0x01, 0x02]),
    Buffer.from(plist, 'utf8'),
    Buffer.from([0x00, 0xff]),
  ]);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('iOS weekly auto-renew scripts', () => {
  it('passes bash syntax check for ios-renew.sh and ios-renew-agent.sh', () => {
    const renewCheck = spawnSync('bash', ['-n', RENEW_SCRIPT], { encoding: 'utf8' });
    expect(renewCheck.status, renewCheck.stderr).toBe(0);

    const agentCheck = spawnSync('bash', ['-n', AGENT_SCRIPT], { encoding: 'utf8' });
    expect(agentCheck.status, agentCheck.stderr).toBe(0);
  });

  describe('select-device', () => {
    it('selects paired physical iPhone and ignores Apple Watch in Xcode 27 properties format', () => {
      const dir = makeTempDir();
      const jsonPath = path.join(dir, 'devices.json');
      fs.writeFileSync(
        jsonPath,
        JSON.stringify({
          result: {
            devices: [
              {
                identifier: 'WATCH-UUID',
                properties: {
                  hardware: {
                    udid: 'UDID-WATCH',
                    productFamily: 'appleWatch',
                    osPlatform: 'watchOS',
                    fidelity: 'physical',
                  },
                  state: { name: 'Test Watch' },
                  connection: {
                    pairingState: 'paired',
                    transportType: 'localNetwork',
                    state: 'connected',
                    lastConnectionDate: 900000000,
                  },
                },
              },
              {
                identifier: 'IPHONE-UUID',
                properties: {
                  hardware: {
                    udid: 'UDID-IPHONE',
                    productFamily: 'iPhone',
                    osPlatform: 'iOS',
                    fidelity: 'physical',
                  },
                  state: { name: 'Test iPhone' },
                  connection: {
                    pairingState: 'paired',
                    transportType: 'localNetwork',
                    state: 'disconnected',
                    lastConnectionDate: 820000000,
                  },
                },
              },
            ],
          },
        }),
      );

      const out = execFileSync('python3', [HELPERS, 'select-device', '--json', jsonPath], {
        encoding: 'utf8',
      });
      const selected = JSON.parse(out);
      expect(selected.udid).toBe('UDID-IPHONE');
      expect(selected.name).toBe('Test iPhone');
      expect(selected.transportType).toBe('localNetwork');

      const watchOut = execFileSync(
        'python3',
        [HELPERS, 'select-device', '--json', jsonPath, '--platform', 'watchos'],
        { encoding: 'utf8' },
      );
      const selectedWatch = JSON.parse(watchOut);
      expect(selectedWatch.udid).toBe('UDID-WATCH');
      expect(selectedWatch.name).toBe('Test Watch');
      expect(selectedWatch.transportType).toBe('localNetwork');
    });

    it('supports legacy devicectl hardwareProperties/connectionProperties schema and prefers connected device', () => {
      const dir = makeTempDir();
      const jsonPath = path.join(dir, 'devices.json');
      fs.writeFileSync(
        jsonPath,
        JSON.stringify({
          result: {
            devices: [
              {
                identifier: 'OLD-UUID',
                hardwareProperties: {
                  udid: 'UDID-OLD',
                  deviceType: 'iPhone',
                  platform: 'iOS',
                  reality: 'physical',
                },
                deviceProperties: { name: 'Older iPhone' },
                connectionProperties: {
                  pairingState: 'paired',
                  transportType: 'localNetwork',
                  tunnelState: 'disconnected',
                  lastConnectionDate: '2026-12-01T00:00:00Z',
                },
              },
              {
                identifier: 'NEW-UUID',
                hardwareProperties: {
                  udid: 'UDID-CONNECTED',
                  deviceType: 'iPhone',
                  platform: 'iOS',
                  reality: 'physical',
                },
                deviceProperties: { name: 'Active iPhone' },
                connectionProperties: {
                  pairingState: 'paired',
                  transportType: 'wired',
                  tunnelState: 'connected',
                  lastConnectionDate: '2026-12-26T00:00:00Z',
                },
              },
            ],
          },
        }),
      );

      const out = execFileSync('python3', [HELPERS, 'select-device', '--json', jsonPath], {
        encoding: 'utf8',
      });
      const selected = JSON.parse(out);
      expect(selected.udid).toBe('UDID-CONNECTED');
      expect(selected.name).toBe('Active iPhone');
    });

    it('fails with non-zero exit when no paired physical iPhone exists', () => {
      const dir = makeTempDir();
      const jsonPath = path.join(dir, 'devices.json');
      fs.writeFileSync(
        jsonPath,
        JSON.stringify({
          result: {
            devices: [
              {
                identifier: 'UNPAIRED-UUID',
                properties: {
                  hardware: {
                    udid: 'UDID-UNPAIRED',
                    productFamily: 'iPhone',
                    osPlatform: 'iOS',
                    fidelity: 'physical',
                  },
                  state: { name: 'Unpaired iPhone' },
                  connection: { pairingState: 'unpaired' },
                },
              },
            ],
          },
        }),
      );

      const res = spawnSync('python3', [HELPERS, 'select-device', '--json', jsonPath], {
        encoding: 'utf8',
      });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('No paired physical iPhone');

      const watchRes = spawnSync(
        'python3',
        [HELPERS, 'select-device', '--json', jsonPath, '--platform', 'watchos'],
        { encoding: 'utf8' },
      );
      expect(watchRes.status).toBe(1);
      expect(watchRes.stderr).toContain('No paired physical Apple Watch');
    });
  });

  describe('find-expiring-profiles & inspect-profile', () => {
    it('finds only matching bundle profiles expiring within threshold days and respects --force', () => {
      const dir = makeTempDir();
      const expiringApp = path.join(dir, '1-expiring-app.mobileprovision');
      const expiringWatch = path.join(dir, '2-expiring-watch.mobileprovision');
      const freshApp = path.join(dir, '3-fresh-app.mobileprovision');
      const unrelatedApp = path.join(dir, '4-unrelated.mobileprovision');

      fs.writeFileSync(
        expiringApp,
        makeFakeMobileProvision({
          appId: 'TEAM123.com.nobuo.church-elementary-leader-app',
          creationDate: '2026-12-20T00:00:00Z',
          expirationDate: '2026-12-27T00:00:00Z',
          devices: ['UDID-IPHONE', 'UDID-WATCH'],
        }),
      );
      fs.writeFileSync(
        expiringWatch,
        makeFakeMobileProvision({
          appId: 'TEAM123.com.nobuo.church-elementary-leader-app.watchkitapp',
          creationDate: '2026-12-20T00:00:00Z',
          expirationDate: '2026-12-27T00:00:00Z',
        }),
      );
      fs.writeFileSync(
        freshApp,
        makeFakeMobileProvision({
          appId: 'TEAM123.com.nobuo.church-elementary-leader-app.watchkitapp.widgets',
          creationDate: '2026-12-26T00:00:00Z',
          expirationDate: '2027-01-02T00:00:00Z',
        }),
      );
      fs.writeFileSync(
        unrelatedApp,
        makeFakeMobileProvision({
          appId: 'TEAM123.com.example.other-app',
          creationDate: '2026-12-20T00:00:00Z',
          expirationDate: '2026-12-26T01:00:00Z',
        }),
      );

      const out = execFileSync(
        'python3',
        [
          HELPERS,
          'find-expiring-profiles',
          '--bundle-prefix',
          'com.nobuo.church-elementary-leader-app',
          '--threshold-days',
          '5',
          '--now-iso',
          '2026-12-26T00:00:00Z',
          '--profile-dir',
          dir,
        ],
        { encoding: 'utf8' },
      );
      const found = out.trim().split('\n').filter(Boolean);
      expect(found).toEqual([expiringApp, expiringWatch]);

      const forcedOut = execFileSync(
        'python3',
        [
          HELPERS,
          'find-expiring-profiles',
          '--bundle-prefix',
          'com.nobuo.church-elementary-leader-app',
          '--force',
          '--now-iso',
          '2026-12-26T00:00:00Z',
          '--profile-dir',
          dir,
        ],
        { encoding: 'utf8' },
      );
      const forced = forcedOut.trim().split('\n').filter(Boolean);
      expect(forced).toEqual([expiringApp, expiringWatch, freshApp]);

      const inspected = JSON.parse(
        execFileSync('python3', [HELPERS, 'inspect-profile', expiringApp], { encoding: 'utf8' }),
      );
      expect(inspected).toEqual({
        applicationIdentifier: 'TEAM123.com.nobuo.church-elementary-leader-app',
        creationDate: '2026-12-20T00:00:00Z',
        expirationDate: '2026-12-27T00:00:00Z',
        provisionedDevices: ['UDID-IPHONE', 'UDID-WATCH'],
      });
    });
  });

  describe('render-plist', () => {
    it('renders a valid LaunchAgent plist from the template with XML escaping', () => {
      const dir = makeTempDir();
      const outPath = path.join(dir, 'local.mach-leader.ios-renew.plist');

      execFileSync('python3', [
        HELPERS,
        'render-plist',
        '--template',
        PLIST_TEMPLATE,
        '--output',
        outPath,
        '--label',
        'local.mach-leader.ios-renew',
        '--repo-root',
        '/tmp/my & repo',
        '--home',
        '/Users/tester',
        '--device-id',
        'UDID-123',
        '--watch-device-id',
        'WATCH-UDID-456',
        '--build-configuration',
        'Debug',
        '--log-dir',
        '/Users/tester/Library/Logs/leader-app',
        '--weekday',
        '6',
        '--hour',
        '10',
        '--minute',
        '30',
      ]);

      const rendered = fs.readFileSync(outPath, 'utf8');
      expect(rendered).not.toContain('__');
      expect(rendered).toContain('<string>/tmp/my &amp; repo/scripts/ios-renew.sh</string>');
      expect(rendered).toContain('<integer>6</integer>');
      expect(rendered).toContain('<integer>10</integer>');
      expect(rendered).toContain('<integer>30</integer>');
      expect(rendered).toContain('<string>UDID-123</string>');
      expect(rendered).toContain('<string>WATCH-UDID-456</string>');

      if (process.platform === 'darwin') {
        const lint = spawnSync('plutil', ['-lint', outPath], { encoding: 'utf8' });
        expect(lint.status, lint.stderr).toBe(0);
      }
    });

    it('rejects invalid weekday/hour/minute values', () => {
      const dir = makeTempDir();
      const outPath = path.join(dir, 'invalid.plist');
      const res = spawnSync(
        'python3',
        [
          HELPERS,
          'render-plist',
          '--template',
          PLIST_TEMPLATE,
          '--output',
          outPath,
          '--label',
          'local.mach-leader.ios-renew',
          '--repo-root',
          '/tmp/repo',
          '--home',
          '/Users/tester',
          '--log-dir',
          '/tmp/logs',
          '--weekday',
          '7',
        ],
        { encoding: 'utf8' },
      );
      expect(res.status).toBe(1);
      expect(res.stderr).toContain('weekday must be 0..6');
    });
  });

  describe('ios-renew.sh failure logging and notification', () => {
    it('logs error, writes failed status file, and triggers notification when preflight fails', () => {
      const dir = makeTempDir();
      const logDir = path.join(dir, 'logs');
      const notifyLog = path.join(dir, 'notify.txt');
      const fakeNotify = path.join(dir, 'notify.sh');
      fs.writeFileSync(
        fakeNotify,
        `#!/usr/bin/env bash\nprintf '%s|%s|%s|%s\\n' "$1" "$2" "$3" "$4" > "${notifyLog}"\n`,
        { mode: 0o755 },
      );

      const res = spawnSync('bash', [RENEW_SCRIPT], {
        encoding: 'utf8',
        env: {
          ...process.env,
          IOS_PROJECT_PATH: path.join(dir, 'NonExistent.xcodeproj'),
          IOS_RENEW_LOG_DIR: logDir,
          IOS_RENEW_NOTIFY_CMD: fakeNotify,
        },
      });

      expect(res.status).toBe(1);

      const logContent = fs.readFileSync(path.join(logDir, 'ios-renew.log'), 'utf8');
      expect(logContent).toContain('[ERROR] [事前確認]');
      expect(logContent).toContain('NonExistent.xcodeproj');

      const statusContent = fs.readFileSync(path.join(logDir, 'ios-renew-last-status.txt'), 'utf8');
      expect(statusContent).toContain('status=failed');
      expect(statusContent).toContain('[事前確認]');

      const notifyContent = fs.readFileSync(notifyLog, 'utf8');
      expect(notifyContent).toContain('LeaderApp iOS自動更新に失敗');
      expect(notifyContent).toContain('事前確認');
      expect(notifyContent).toContain('Basso');
    });
  });
});
