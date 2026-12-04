/**
 * Ports and URLs of the e2e stack. Every value can be overridden from the environment or from a
 * git-ignored e2e/.env (see .env.example); the defaults avoid the dev stack (3000/4200/5432...).
 */
import { existsSync } from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname);
export const E2E_DIR = path.resolve(here, "..");
export const REPO_DIR = path.resolve(E2E_DIR, "..");

const dotenv = path.join(E2E_DIR, ".env");
if (existsSync(dotenv)) process.loadEnvFile(dotenv);

function port(name: string, fallback: number): number {
	const raw = process.env[name];
	if (!raw) return fallback;
	const value = Number(raw);
	if (!Number.isInteger(value) || value <= 0 || value > 65535) {
		throw new Error(`${name}=${raw} is not a valid port`);
	}
	return value;
}

export const ports = {
	db: port("E2E_DB_PORT", 5434),
	redis: port("E2E_REDIS_PORT", 6381),
	smtp: port("E2E_SMTP_PORT", 1027),
	mailpit: port("E2E_MAILPIT_PORT", 8027),
	api: port("E2E_API_PORT", 3100),
	web: port("E2E_WEB_PORT", 4201),
} as const;

export const urls = {
	api: `http://localhost:${ports.api}`,
	web: `http://localhost:${ports.web}`,
	mailpit: `http://localhost:${ports.mailpit}`,
} as const;

export const COMPOSE_FILE = path.join(E2E_DIR, "docker-compose.e2e.yml");

/** Password of every seeded profile (Back-End/src/utils/seeder.ts). */
export const SEED_PASSWORD = "Password123!";
export const SEED_USERS = 500;
