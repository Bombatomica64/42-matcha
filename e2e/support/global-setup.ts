/**
 * Runs after the web servers are up (see scripts/stack.ts): waits until the API has seeded the
 * empty database with its 500 profiles, which happens in one transaction right after start.
 */
import { execFileSync } from "node:child_process";
import { COMPOSE_FILE, SEED_USERS } from "./env.ts";

function countUsers(): number {
	const out = execFileSync(
		"docker",
		[
			"compose",
			"-f",
			COMPOSE_FILE,
			"exec",
			"-T",
			"db",
			"psql",
			"-U",
			"matcha",
			"-d",
			"matcha_e2e",
			"-tAc",
			"SELECT count(*) FROM users",
		],
		{ encoding: "utf8" },
	);
	return Number(out.trim());
}

export default async function globalSetup(): Promise<void> {
	const deadline = Date.now() + 180_000;
	for (;;) {
		const users = countUsers();
		if (users >= SEED_USERS) return;
		if (Date.now() > deadline) {
			throw new Error(`The API did not seed the database: ${users} users after 3 minutes`);
		}
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
}
