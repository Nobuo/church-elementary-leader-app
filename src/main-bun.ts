/**
 * コンパイル済みバイナリ用の Bun エントリーポイント。
 * better-sqlite3 の代わりに bun:sqlite を使う。
 */
import path from 'path';
import { Database } from 'bun:sqlite';
import type { AppDatabase } from '@infrastructure/persistence/app-database';
import { resolveDbPath, migrateOldDbIfNeeded } from '@infrastructure/config/data-dir';
import { resolveMcpAuthToken, getNetworkAddresses } from '@infrastructure/config/mcp-token';
import { runMigrations, handleMigrateTarget } from '@infrastructure/persistence/migrations/index';
import { SqliteMemberRepository } from '@infrastructure/persistence/sqlite-member-repository';
import { SqliteScheduleRepository } from '@infrastructure/persistence/sqlite-schedule-repository';
import { SqliteAssignmentRepository } from '@infrastructure/persistence/sqlite-assignment-repository';
import { createServer } from '@presentation/server';

const dbPath = resolveDbPath();
if (!process.env.DB_PATH) {
  migrateOldDbIfNeeded(dbPath);
}
const db = new Database(dbPath) as unknown as AppDatabase;
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
runMigrations(db);
handleMigrateTarget(db);

const memberRepo = new SqliteMemberRepository(db);
const scheduleRepo = new SqliteScheduleRepository(db);
const assignmentRepo = new SqliteAssignmentRepository(db);
const mcpAuthToken = resolveMcpAuthToken();

// コンパイル済みバイナリでは、public/ は実行ファイルの隣にある
const staticDir = path.join(path.dirname(process.execPath), 'public');
const app = createServer(memberRepo, scheduleRepo, assignmentRepo, { db, staticDir, mcpAuthToken });

const PORT = process.env.PORT ?? 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
  console.log(`Database: ${dbPath}`);
  const { lan, tailscale } = getNetworkAddresses();
  if (lan.length > 0) {
    console.log(`MCP (Wi-Fi): ${lan.map((ip) => `http://${ip}:${PORT}/mcp`).join(', ')}`);
  } else {
    console.log(`MCP (Local): http://localhost:${PORT}/mcp`);
  }
  if (tailscale.length > 0) {
    console.log(`MCP (Tailscale): ${tailscale.map((ip) => `http://${ip}:${PORT}/mcp`).join(', ')}`);
    console.log(`Web (Tailscale): ${tailscale.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  }
  console.log(`MCP Auth Token: ${mcpAuthToken}`);
});
