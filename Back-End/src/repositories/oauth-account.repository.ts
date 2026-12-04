import { randomBytes } from "node:crypto";
import { hashPassword } from "@utils/hash";
import type { Pool, PoolClient } from "pg";

export interface ExternalIdentity {
	/** auth_providers.key, e.g. "fortytwo" or "google" */
	provider: string;
	providerUserId: string;
	email: string;
	firstName: string;
	lastName: string;
	/** Preferred username (e.g. the 42 login); made unique if taken. */
	usernameHint: string;
	/** Safe subset of the provider profile, stored in user_identities.profile. */
	profile: Record<string, unknown>;
}

export interface OAuthUser {
	id: string;
	username: string;
	created: boolean;
}

/**
 * Links an external identity to a local user: by an existing identity row, else by e-mail,
 * else by creating an activated account with a random, unusable password.
 */
export class OAuthAccountRepository {
	constructor(private readonly pool: Pool) {}

	async findOrCreate(identity: ExternalIdentity): Promise<OAuthUser> {
		const client = await this.pool.connect();
		try {
			await client.query("BEGIN");
			const providerId = await this.providerId(client, identity.provider);

			const linked = await client.query<{ id: string; username: string }>(
				`SELECT u.id, u.username FROM user_identities ui
				 JOIN users u ON u.id = ui.user_id
				 WHERE ui.provider_id = $1 AND ui.provider_user_id = $2`,
				[providerId, identity.providerUserId],
			);
			let user: OAuthUser | null = linked.rows[0] ? { ...linked.rows[0], created: false } : null;

			if (!user) {
				const byEmail = await client.query<{ id: string; username: string }>(
					"SELECT id, username FROM users WHERE lower(email) = lower($1)",
					[identity.email],
				);
				if (byEmail.rows[0]) {
					user = { ...byEmail.rows[0], created: false };
					// The provider verified this address, so the account is now verified too.
					await client.query(
						"UPDATE users SET activated = TRUE, email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $1",
						[user.id],
					);
				}
			}

			if (!user) user = await this.createUser(client, identity);

			await client.query(
				`INSERT INTO user_identities (user_id, provider_id, provider_user_id, email, profile)
				 VALUES ($1, $2, $3, $4, $5)
				 ON CONFLICT (provider_id, provider_user_id)
				 DO UPDATE SET email = EXCLUDED.email, profile = EXCLUDED.profile`,
				[
					user.id,
					providerId,
					identity.providerUserId,
					identity.email,
					JSON.stringify(identity.profile),
				],
			);
			await client.query("UPDATE users SET online_status = TRUE, last_seen = NOW() WHERE id = $1", [
				user.id,
			]);
			await client.query("COMMIT");
			return user;
		} catch (err) {
			await client.query("ROLLBACK");
			throw err;
		} finally {
			client.release();
		}
	}

	private async providerId(client: PoolClient, key: string): Promise<number> {
		const res = await client.query<{ id: number }>(
			"SELECT id FROM auth_providers WHERE key = $1 AND enabled = TRUE",
			[key],
		);
		if (!res.rows[0]) throw new Error(`Auth provider '${key}' is missing from auth_providers`);
		return res.rows[0].id;
	}

	private async createUser(client: PoolClient, identity: ExternalIdentity): Promise<OAuthUser> {
		const username = await this.uniqueUsername(client, identity.usernameHint);
		// Nobody knows this password: the account signs in through the provider (or a reset).
		const password = await hashPassword(randomBytes(32).toString("base64url"));
		const res = await client.query<{ id: string; username: string }>(
			`INSERT INTO users (username, email, password, first_name, last_name, activated, email_verified_at)
			 VALUES ($1, $2, $3, $4, $5, TRUE, NOW())
			 RETURNING id, username`,
			[
				username,
				identity.email,
				password,
				identity.firstName.slice(0, 50) || null,
				identity.lastName.slice(0, 50) || null,
			],
		);
		return { ...res.rows[0], created: true };
	}

	private async uniqueUsername(client: PoolClient, hint: string): Promise<string> {
		const base = (hint.toLowerCase().replace(/[^a-z0-9_]/g, "") || "user").slice(0, 40);
		for (let attempt = 0; attempt < 10; attempt++) {
			const candidate = attempt === 0 ? base : `${base}_${randomBytes(3).toString("hex")}`;
			const taken = await client.query("SELECT 1 FROM users WHERE lower(username) = $1", [
				candidate,
			]);
			if (taken.rowCount === 0) return candidate;
		}
		return `${base}_${randomBytes(6).toString("hex")}`;
	}
}
