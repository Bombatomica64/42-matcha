import { createHash, randomBytes } from "node:crypto";
import type { Redis } from "ioredis";

/** Single-use secrets kept in Redis for the OAuth flows: CSRF `state` and the login hand-off code. */

const CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const STATE_PATTERN = /^[A-Za-z0-9_-]{32}$/; // 24 random bytes, base64url

export const LOGIN_CODE_TTL_SECONDS = 60;
export const STATE_TTL_SECONDS = 600;

export const loginCodeKey = (code: string) =>
	`oauth:code:${createHash("sha256").update(code).digest("hex")}`;
const stateKey = (provider: string, state: string) => `oauth:state:${provider}:${state}`;

export class OAuthLoginService {
	/** Takes a getter so importing the routes does not open a Redis connection. */
	constructor(private readonly getRedis: () => Redis) {}

	private get redis(): Redis {
		return this.getRedis();
	}

	/**
	 * Code handed to the browser in the redirect to `/oauth/callback`. Only its hash is stored;
	 * it is valid for 60 seconds and once.
	 */
	async createLoginCode(userId: string): Promise<string> {
		const code = randomBytes(32).toString("base64url");
		await this.redis.set(loginCodeKey(code), userId, "EX", LOGIN_CODE_TTL_SECONDS);
		return code;
	}

	/** Returns the user id and burns the code, or null when it is malformed, unknown, expired or used. */
	async consumeLoginCode(code: unknown): Promise<string | null> {
		if (typeof code !== "string" || !CODE_PATTERN.test(code)) return null;
		return this.redis.getdel(loginCodeKey(code));
	}

	async createState(provider: string): Promise<string> {
		const state = randomBytes(24).toString("base64url");
		await this.redis.set(stateKey(provider, state), "1", "EX", STATE_TTL_SECONDS);
		return state;
	}

	async consumeState(provider: string, state: unknown): Promise<boolean> {
		if (typeof state !== "string" || !STATE_PATTERN.test(state)) return false;
		return (await this.redis.getdel(stateKey(provider, state))) !== null;
	}
}
