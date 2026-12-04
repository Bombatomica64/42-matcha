import { config } from "dotenv";
import { afterAll, vi } from "vitest";

// Runs before every test file, before the file imports anything from src/.
// Load optional overrides, then fall back to the containers from
// `npm run test:db:start` (docker-compose.test.yml). Never default to 5432:
// clearDatabase() truncates every table of whatever database it reaches.
config({ path: ".env.test", quiet: true });
process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://matcha:matcha@localhost:5433/matcha_test";
process.env.REDIS_URL ??= "redis://localhost:6380";
process.env.JWT_SECRET ??= "test-jwt-secret";
process.env.SESSION_SECRET ??= "test-session-secret";

// Keep the reporter output readable: application logging is silent in tests.
for (const level of ["log", "info", "warn", "error"] as const) {
	vi.spyOn(console, level).mockImplementation(() => undefined);
}

// Close what the file opened (pg pools, Redis, the BullMQ worker, Socket.IO) so the run exits
// on its own instead of waiting on open handles.
afterAll(async () => {
	const { closeTestPool } = await import("./helpers/database.helper");
	const { shutdown } = await import("../src/utils/shutdown");
	await closeTestPool();
	const failed = await shutdown();
	if (failed.length > 0) throw new Error(`Could not close: ${failed.join(", ")}`);
});
