/**
 * Brings the docker compose stack (Postgres, Redis, Mailpit) up, waits until it is healthy and
 * stays alive until Playwright stops it; then tears the stack down, unless E2E_KEEP=1.
 *
 * It runs as the first `webServer` of playwright.config.ts rather than in globalSetup because
 * Playwright starts web servers before globalSetup and stops them after globalTeardown: this way
 * the database is up before the API starts and goes away only after the API has stopped.
 */
import { spawnSync } from "node:child_process";
import { COMPOSE_FILE, ports } from "../support/env.ts";

const env = {
	...process.env,
	E2E_DB_PORT: String(ports.db),
	E2E_REDIS_PORT: String(ports.redis),
	E2E_SMTP_PORT: String(ports.smtp),
	E2E_MAILPIT_PORT: String(ports.mailpit),
};

function compose(...args: string[]): void {
	const result = spawnSync("docker", ["compose", "-f", COMPOSE_FILE, ...args], {
		env,
		stdio: ["ignore", "inherit", "inherit"],
	});
	if (result.status !== 0) {
		throw new Error(`docker compose ${args.join(" ")} failed with exit code ${result.status}`);
	}
}

let stopping = false;
function stop(): void {
	if (stopping) return;
	stopping = true;
	if (process.env.E2E_KEEP === "1") {
		console.log("E2E_KEEP=1: leaving the e2e stack running (docker compose -p matcha-e2e down -v)");
	} else {
		compose("down", "-v", "--remove-orphans");
	}
	process.exit(0);
}

process.on("SIGTERM", stop);
process.on("SIGINT", stop);

compose("up", "-d", "--build", "--wait", "--quiet-pull");
console.log("e2e stack is healthy");
// Stay alive until Playwright sends SIGTERM.
setInterval(() => undefined, 60_000);
