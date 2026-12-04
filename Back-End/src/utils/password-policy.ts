/**
 * Password policy shared by register, reset and change.
 *
 * - at least 8 characters, with an upper-case letter, a lower-case letter and a digit;
 * - the password's letters alone (lower-cased, digits and symbols stripped) must not be a common
 *   English word or password from src/assets/common-words.txt;
 * - it must not contain the username.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const WORDS_FILE = "common-words.txt";
let commonWords: ReadonlySet<string> | null = null;

/** The bundled list, found under src/assets (dev, tests) or dist/assets (built image). */
function loadCommonWords(): ReadonlySet<string> {
	if (commonWords) return commonWords;
	const candidates = [
		path.join(process.cwd(), "src", "assets", WORDS_FILE),
		path.join(process.cwd(), "dist", "assets", WORDS_FILE),
		path.join(process.cwd(), "assets", WORDS_FILE),
	];
	const file = candidates.find((candidate) => existsSync(candidate));
	if (!file) {
		throw new Error(
			`Password word list ${WORDS_FILE} not found (looked in ${candidates.join(", ")})`,
		);
	}
	commonWords = new Set(
		readFileSync(file, "utf8")
			.split("\n")
			.map((word) => word.trim().toLowerCase())
			.filter(Boolean),
	);
	return commonWords;
}

export type PasswordCheck = { ok: true } | { ok: false; message: string };

export function checkPasswordPolicy(password: unknown, username?: string | null): PasswordCheck {
	if (typeof password !== "string" || password.length < 8) {
		return { ok: false, message: "Password must be at least 8 characters long" };
	}
	if (password.length > 128) {
		return { ok: false, message: "Password must be at most 128 characters long" };
	}
	if (!/[A-Z]/.test(password)) {
		return { ok: false, message: "Password must contain an upper-case letter" };
	}
	if (!/[a-z]/.test(password)) {
		return { ok: false, message: "Password must contain a lower-case letter" };
	}
	if (!/\d/.test(password)) {
		return { ok: false, message: "Password must contain a digit" };
	}
	const letters = password.toLowerCase().replace(/[^a-z]/g, "");
	if (loadCommonWords().has(letters)) {
		return { ok: false, message: "Password is based on a common English word" };
	}
	if (username && username.length >= 3 && password.toLowerCase().includes(username.toLowerCase())) {
		return { ok: false, message: "Password must not contain your username" };
	}
	return { ok: true };
}
