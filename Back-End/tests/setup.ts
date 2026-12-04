import { config } from "dotenv";

// Load optional overrides, then fall back to the containers from
// `npm run test:db:start` (docker-compose.test.yml). Never default to 5432:
// clearDatabase() truncates every table of whatever database it reaches.
config({ path: ".env.test" });
process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://matcha:matcha@localhost:5433/matcha_test";
process.env.REDIS_URL ??= "redis://localhost:6380";
process.env.JWT_SECRET ??= "test-jwt-secret";
process.env.SESSION_SECRET ??= "test-session-secret";

// Mock console.log to reduce noise during tests
global.console = {
	...console,
	log: jest.fn(),
	info: jest.fn(),
	warn: jest.fn(),
	error: jest.fn(),
};

// Setup test timeout
jest.setTimeout(30000);

// Global test setup
beforeAll(async () => {
	// Any global setup needed for all tests
});

afterAll(async () => {
	// Cleanup after all tests
});
