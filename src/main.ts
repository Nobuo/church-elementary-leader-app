import { createDatabase } from '@infrastructure/persistence/database';
import { resolveDbPath } from '@infrastructure/config/data-dir';
import { resolveMcpAuthToken, getNetworkAddresses } from '@infrastructure/config/mcp-token';
import { SqliteMemberRepository } from '@infrastructure/persistence/sqlite-member-repository';
import { SqliteScheduleRepository } from '@infrastructure/persistence/sqlite-schedule-repository';
import { SqliteAssignmentRepository } from '@infrastructure/persistence/sqlite-assignment-repository';
import { createServer } from '@presentation/server';

const dbPath = process.env.DB_PATH ?? resolveDbPath();
const db = createDatabase(dbPath);

const memberRepo = new SqliteMemberRepository(db);
const scheduleRepo = new SqliteScheduleRepository(db);
const assignmentRepo = new SqliteAssignmentRepository(db);
const mcpAuthToken = resolveMcpAuthToken();

const app = createServer(memberRepo, scheduleRepo, assignmentRepo, { db, mcpAuthToken });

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
