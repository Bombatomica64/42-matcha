/**
 * The social graph between two users: likes, matches (connections), blocks, reports, profile
 * views, and the lists built from them. Matches and chat rooms store the pair sorted
 * (user1_id < user2_id), hence the LEAST/GREATEST.
 */
import type { Relation, UserSummary } from "@mappers/user.mapper";
import type { Pool, PoolClient } from "pg";

/** A compact user object for lists, built from `u`. */
export const USER_SUMMARY_JSON = `json_build_object(
	'id', u.id,
	'name', u.username,
	'first_name', u.first_name,
	'age', EXTRACT(YEAR FROM AGE(u.birth_date))::int,
	'main_photo_url', (
		SELECT '/' || ltrim(p.file_path, '/') FROM user_photos p
		WHERE p.user_id = u.id AND p.is_primary LIMIT 1
	),
	'fame_rating', u.fame_rating::float8,
	'online_status', u.online_status,
	'last_seen', to_char(u.last_seen, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
)`;

const ISO = (column: string) => `to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export interface VisitorRow {
	user: UserSummary;
	viewed_at: string;
}

export interface LikerRow {
	user: UserSummary;
	liked_at: string;
	connected: boolean;
}

export interface MatchRow {
	user: UserSummary;
	matched_at: string;
	chat_room_id: string | null;
}

export interface LikeOutcome {
	/** A new like row was written (false when the like already existed). */
	created: boolean;
	/** The pair is connected after this like. */
	connected: boolean;
	/** This like created the match. */
	newMatch: boolean;
	chatRoomId: string | null;
}

async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
	const client = await pool.connect();
	try {
		await client.query("BEGIN");
		const result = await work(client);
		await client.query("COMMIT");
		return result;
	} catch (error) {
		await client.query("ROLLBACK");
		throw error;
	} finally {
		client.release();
	}
}

export class InteractionRepository {
	constructor(private pool: Pool) {}

	async userExists(id: string): Promise<boolean> {
		const result = await this.pool.query("SELECT 1 FROM users WHERE id = $1 AND activated = true", [
			id,
		]);
		return (result.rowCount ?? 0) > 0;
	}

	async relation(viewerId: string, targetId: string): Promise<Relation> {
		const result = await this.pool.query<Relation>(
			`SELECT
				EXISTS (SELECT 1 FROM user_likes WHERE liker_id = $1 AND liked_id = $2 AND is_like) AS liked_by_me,
				EXISTS (SELECT 1 FROM user_likes WHERE liker_id = $2 AND liked_id = $1 AND is_like) AS likes_me,
				users_connected($1, $2) AS connected,
				EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2) AS blocked_by_me,
				EXISTS (SELECT 1 FROM user_reports WHERE reporter_id = $1 AND reported_id = $2) AS reported_by_me`,
			[viewerId, targetId],
		);
		return result.rows[0];
	}

	/** Did `blockerId` block `blockedId`? (one direction) */
	async hasBlocked(blockerId: string, blockedId: string): Promise<boolean> {
		const result = await this.pool.query(
			"SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2",
			[blockerId, blockedId],
		);
		return (result.rowCount ?? 0) > 0;
	}

	async isBlockedEitherWay(a: string, b: string): Promise<boolean> {
		const result = await this.pool.query<{ blocked: boolean }>(
			"SELECT users_blocked($1, $2) AS blocked",
			[a, b],
		);
		return result.rows[0].blocked;
	}

	async isConnected(a: string, b: string): Promise<boolean> {
		const result = await this.pool.query<{ connected: boolean }>(
			"SELECT users_connected($1, $2) AS connected",
			[a, b],
		);
		return result.rows[0].connected;
	}

	/**
	 * Like `likedId`. When the other user already liked the caller, the pair becomes a match and
	 * gets a chat room (kept if it already exists). Idempotent.
	 */
	async like(likerId: string, likedId: string): Promise<LikeOutcome> {
		return inTransaction(this.pool, async (client) => {
			// A pass (is_like = false) turns into a like; the counter triggers fire on insert/delete.
			await client.query(
				"DELETE FROM user_likes WHERE liker_id = $1 AND liked_id = $2 AND NOT is_like",
				[likerId, likedId],
			);
			const inserted = await client.query(
				`INSERT INTO user_likes (liker_id, liked_id, is_like) VALUES ($1, $2, true)
				 ON CONFLICT (liker_id, liked_id) DO NOTHING`,
				[likerId, likedId],
			);
			const created = (inserted.rowCount ?? 0) > 0;

			const mutual = await client.query(
				"SELECT 1 FROM user_likes WHERE liker_id = $2 AND liked_id = $1 AND is_like",
				[likerId, likedId],
			);
			if ((mutual.rowCount ?? 0) === 0) {
				return { created, connected: false, newMatch: false, chatRoomId: null };
			}

			const match = await client.query(
				`INSERT INTO matches (user1_id, user2_id) VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid))
				 ON CONFLICT (user1_id, user2_id) DO NOTHING`,
				[likerId, likedId],
			);
			await client.query(
				`INSERT INTO chat_rooms (user1_id, user2_id) VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid))
				 ON CONFLICT (user1_id, user2_id) DO NOTHING`,
				[likerId, likedId],
			);
			const room = await client.query<{ id: string }>(
				"SELECT id FROM chat_rooms WHERE user1_id = LEAST($1::uuid, $2::uuid) AND user2_id = GREATEST($1::uuid, $2::uuid)",
				[likerId, likedId],
			);
			return {
				created,
				connected: true,
				newMatch: (match.rowCount ?? 0) > 0,
				chatRoomId: room.rows[0]?.id ?? null,
			};
		});
	}

	/**
	 * Pass on `passedId` (swipe left): an `is_like = false` row, which hides them from discover
	 * and touches no counter. An existing like is kept. Idempotent.
	 */
	async pass(passerId: string, passedId: string): Promise<void> {
		await this.pool.query(
			`INSERT INTO user_likes (liker_id, liked_id, is_like) VALUES ($1, $2, false)
			 ON CONFLICT (liker_id, liked_id) DO NOTHING`,
			[passerId, passedId],
		);
	}

	/** Undo a pass; a like is left alone. */
	async unpass(passerId: string, passedId: string): Promise<void> {
		await this.pool.query(
			"DELETE FROM user_likes WHERE liker_id = $1 AND liked_id = $2 AND NOT is_like",
			[passerId, passedId],
		);
	}

	/** Remove the caller's like and any match. Returns whether the pair was connected. */
	async unlike(
		likerId: string,
		likedId: string,
	): Promise<{ removed: boolean; wasMatched: boolean }> {
		return inTransaction(this.pool, async (client) => {
			const removed = await client.query(
				"DELETE FROM user_likes WHERE liker_id = $1 AND liked_id = $2",
				[likerId, likedId],
			);
			const match = await client.query(
				"DELETE FROM matches WHERE user1_id = LEAST($1::uuid, $2::uuid) AND user2_id = GREATEST($1::uuid, $2::uuid)",
				[likerId, likedId],
			);
			return { removed: (removed.rowCount ?? 0) > 0, wasMatched: (match.rowCount ?? 0) > 0 };
		});
	}

	/** Block, and drop likes in both directions and the match. Idempotent. */
	async block(blockerId: string, blockedId: string): Promise<void> {
		await inTransaction(this.pool, async (client) => {
			await client.query(
				`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)
				 ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
				[blockerId, blockedId],
			);
			await client.query(
				`DELETE FROM user_likes
				 WHERE (liker_id = $1 AND liked_id = $2) OR (liker_id = $2 AND liked_id = $1)`,
				[blockerId, blockedId],
			);
			await client.query(
				"DELETE FROM matches WHERE user1_id = LEAST($1::uuid, $2::uuid) AND user2_id = GREATEST($1::uuid, $2::uuid)",
				[blockerId, blockedId],
			);
		});
	}

	async unblock(blockerId: string, blockedId: string): Promise<void> {
		await this.pool.query("DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2", [
			blockerId,
			blockedId,
		]);
	}

	/** Record a report; false when this pair was already reported. */
	async report(reporterId: string, reportedId: string, reason: string | null): Promise<boolean> {
		const result = await this.pool.query(
			`INSERT INTO user_reports (reporter_id, reported_id, reason) VALUES ($1, $2, $3)
			 ON CONFLICT (reporter_id, reported_id) DO NOTHING`,
			[reporterId, reportedId, reason],
		);
		return (result.rowCount ?? 0) > 0;
	}

	async recordView(viewerId: string, viewedId: string): Promise<void> {
		await this.pool.query("INSERT INTO profile_views (viewer_id, viewed_id) VALUES ($1, $2)", [
			viewerId,
			viewedId,
		]);
	}

	/** Who viewed `userId`: one row per visitor (their latest visit), newest first. */
	async visitors(
		userId: string,
		limit: number,
		offset: number,
	): Promise<{ rows: VisitorRow[]; total: number }> {
		const visible = `
			FROM (
				SELECT viewer_id, MAX(created_at) AS viewed_at FROM profile_views
				WHERE viewed_id = $1 AND viewer_id <> $1
				GROUP BY viewer_id
			) v JOIN users u ON u.id = v.viewer_id
			WHERE NOT users_blocked($1, u.id)`;
		const [rows, count] = await Promise.all([
			this.pool.query<VisitorRow>(
				`SELECT ${USER_SUMMARY_JSON} AS user, ${ISO("v.viewed_at")} AS viewed_at ${visible}
				 ORDER BY v.viewed_at DESC, u.id LIMIT $2 OFFSET $3`,
				[userId, limit, offset],
			),
			this.pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total ${visible}`, [userId]),
		]);
		return { rows: rows.rows, total: count.rows[0].total };
	}

	/** Who liked `userId`, newest first, and whether each one is a connection. */
	async likers(
		userId: string,
		limit: number,
		offset: number,
	): Promise<{ rows: LikerRow[]; total: number }> {
		const visible = `
			FROM user_likes l JOIN users u ON u.id = l.liker_id
			WHERE l.liked_id = $1 AND l.is_like AND NOT users_blocked($1, u.id)`;
		const [rows, count] = await Promise.all([
			this.pool.query<LikerRow>(
				`SELECT ${USER_SUMMARY_JSON} AS user, ${ISO("l.created_at")} AS liked_at,
					users_connected($1, u.id) AS connected
				 ${visible} ORDER BY l.created_at DESC, u.id LIMIT $2 OFFSET $3`,
				[userId, limit, offset],
			),
			this.pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total ${visible}`, [userId]),
		]);
		return { rows: rows.rows, total: count.rows[0].total };
	}

	/** `userId`'s connections with their chat room, newest first. */
	async matches(
		userId: string,
		limit: number,
		offset: number,
	): Promise<{ rows: MatchRow[]; total: number }> {
		const visible = `
			FROM matches m
			JOIN users u ON u.id = CASE WHEN m.user1_id = $1 THEN m.user2_id ELSE m.user1_id END
			LEFT JOIN chat_rooms cr ON cr.user1_id = m.user1_id AND cr.user2_id = m.user2_id
			WHERE (m.user1_id = $1 OR m.user2_id = $1) AND NOT users_blocked($1, u.id)`;
		const [rows, count] = await Promise.all([
			this.pool.query<MatchRow>(
				`SELECT ${USER_SUMMARY_JSON} AS user, ${ISO("m.created_at")} AS matched_at,
					cr.id AS chat_room_id
				 ${visible} ORDER BY m.created_at DESC, u.id LIMIT $2 OFFSET $3`,
				[userId, limit, offset],
			),
			this.pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total ${visible}`, [userId]),
		]);
		return { rows: rows.rows, total: count.rows[0].total };
	}

	/** The other member of a chat room, when `userId` is one of its two members. */
	async chatPeer(roomId: string, userId: string): Promise<string | null> {
		const result = await this.pool.query<{ peer: string }>(
			`SELECT CASE WHEN user1_id = $2 THEN user2_id ELSE user1_id END AS peer
			 FROM chat_rooms WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)`,
			[roomId, userId],
		);
		return result.rows[0]?.peer ?? null;
	}
}
