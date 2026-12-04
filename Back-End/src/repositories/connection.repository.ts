import type { Pool } from "pg";

/**
 * "Connected" = a match row exists between the two users and neither has blocked the other.
 *
 * Bonus features (calls) need this rule before the mandatory backend exposes a shared helper.
 * When it does (e.g. a `RelationService.areConnected`), switch the callers to it and drop this file.
 */
export class ConnectionRepository {
	constructor(private readonly pool: Pool) {}

	async areConnected(userA: string, userB: string): Promise<boolean> {
		if (userA === userB) return false;
		const result = await this.pool.query<{ connected: boolean }>(
			`SELECT
				EXISTS (
					SELECT 1 FROM matches
					WHERE (user1_id = $1 AND user2_id = $2) OR (user1_id = $2 AND user2_id = $1)
				)
				AND NOT EXISTS (
					SELECT 1 FROM user_blocks
					WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
				) AS connected`,
			[userA, userB],
		);
		return result.rows[0]?.connected === true;
	}
}
