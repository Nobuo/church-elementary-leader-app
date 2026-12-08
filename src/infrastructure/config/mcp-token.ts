import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveDataDir } from './data-dir';

const APP_NAME = 'leader-app';
const TOKEN_FILENAME = 'mcp-token';

/**
 * MCP 共有トークンを解決する。
 * 1. 環境変数 MCP_AUTH_TOKEN があればそれを使用
 * 2. なければデータディレクトリ内の mcp-token ファイルから読み込み（未作成なら自動生成して 0600 で保存）
 */
export function resolveMcpAuthToken(dataDirOverride?: string): string {
  const fromEnv = process.env.MCP_AUTH_TOKEN?.trim();
  if (fromEnv) {
    return fromEnv;
  }

  const dataDir = dataDirOverride ?? resolveDataDir(APP_NAME);
  fs.mkdirSync(dataDir, { recursive: true });
  const tokenPath = path.join(dataDir, TOKEN_FILENAME);

  if (fs.existsSync(tokenPath)) {
    const saved = fs.readFileSync(tokenPath, 'utf8').trim();
    if (saved.length > 0) {
      return saved;
    }
  }

  const generated = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(tokenPath, `${generated}\n`, { mode: 0o600 });
  return generated;
}

/**
 * Authorization: Bearer <token> ヘッダーをタイミング攻撃耐性のある比較で検証する。
 */
export function verifyBearerToken(
  authorizationHeader: string | undefined,
  expectedToken: string,
): boolean {
  if (!authorizationHeader || !expectedToken) {
    return false;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return false;
  }
  const provided = match[1];
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  const expectedHash = crypto.createHash('sha256').update(expectedToken).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

/**
 * Tailscale の CGNAT 範囲（100.64.0.0/10）かどうかを判定する。
 */
export function isTailscaleIp(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

/**
 * RFC1918 プライベート LAN IP（10.x / 172.16-31.x / 192.168.x）かどうかを判定する。
 * リンクローカル（169.254.x.x）は除外する。
 */
export function isPrivateLanIp(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  return false;
}

/**
 * 稼働中のネットワークインターフェースから LAN IP と Tailscale IP を分類して返す。
 */
export function getNetworkAddresses(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): { lan: string[]; tailscale: string[] } {
  const lan: string[] = [];
  const tailscale: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (isTailscaleIp(entry.address)) {
        if (!tailscale.includes(entry.address)) tailscale.push(entry.address);
      } else if (isPrivateLanIp(entry.address)) {
        if (!lan.includes(entry.address)) lan.push(entry.address);
      }
    }
  }

  return { lan, tailscale };
}

/**
 * 同一 Wi-Fi（LAN）からアクセス可能な MCP エンドポイント URL 候補を返す。
 */
export function getLanMcpUrls(port: number | string): string[] {
  return getNetworkAddresses().lan.map((ip) => `http://${ip}:${port}/mcp`);
}

/**
 * Tailscale 経由でアクセス可能な MCP エンドポイント URL 候補を返す。
 */
export function getTailscaleMcpUrls(port: number | string): string[] {
  return getNetworkAddresses().tailscale.map((ip) => `http://${ip}:${port}/mcp`);
}
