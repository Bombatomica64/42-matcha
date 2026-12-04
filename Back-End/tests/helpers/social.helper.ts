/**
 * Helpers for the browsing / social / notification route tests: users with a gender, an
 * orientation, a position, tags and optionally a profile picture, all written straight to the
 * test database.
 */
import { randomUUID } from "node:crypto";
import { generateTokenPair } from "../../src/utils/jwt";
import { testQuery } from "./database.helper";

export interface SocialUser {
	id: string;
	token: string;
	username: string;
}

export interface SocialUserInput {
	username: string;
	gender?: "male" | "female" | "other";
	orientation?: "heterosexual" | "homosexual" | "bisexual";
	birthDate?: string;
	/** [latitude, longitude]; omitted means no location. */
	at?: [number, number];
	tags?: string[];
	withPhoto?: boolean;
	fame?: { likes?: number; views?: number; matches?: number };
}

/** Rome and Milan: about 480 km apart. Rome is the "same area" reference. */
export const ROME: [number, number] = [41.9028, 12.4964];
export const ROME_NEARBY: [number, number] = [41.95, 12.55];
export const MILAN: [number, number] = [45.4642, 9.19];

export async function makeUser(input: SocialUserInput): Promise<SocialUser> {
	const id = randomUUID();
	await testQuery(
		`INSERT INTO users (id, email, username, first_name, last_name, password, birth_date, gender,
			sexual_orientation, location, activated, profile_complete, email_verified_at)
		 VALUES ($1, $2, $3, $4, 'Test', 'x', $5, $6, $7,
			CASE WHEN $8::float8 IS NULL THEN NULL
				ELSE ST_SetSRID(ST_MakePoint($9::float8, $8::float8), 4326)::geography END,
			true, true, NOW())`,
		[
			id,
			`${input.username}@example.com`,
			input.username,
			input.username,
			input.birthDate ?? "1995-01-01",
			input.gender ?? "male",
			input.orientation ?? "bisexual",
			input.at?.[0] ?? null,
			input.at?.[1] ?? null,
		],
	);
	for (const tag of input.tags ?? []) {
		await testQuery(
			`WITH t AS (
				INSERT INTO hashtags (name) VALUES ($2)
				ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id
			)
			INSERT INTO user_hashtags (user_id, hashtag_id) SELECT $1, id FROM t`,
			[id, tag],
		);
	}
	if (input.withPhoto) await addMainPhoto(id);
	if (input.fame) {
		await testQuery(
			`UPDATE users SET likes_received_count = $2, views_count = $3, matches_count = $4
			 WHERE id = $1`,
			[id, input.fame.likes ?? 0, input.fame.views ?? 0, input.fame.matches ?? 0],
		);
	}
	const { accessToken } = generateTokenPair({ id, username: input.username });
	return { id, token: accessToken, username: input.username };
}

export async function addMainPhoto(userId: string): Promise<void> {
	await testQuery(
		`INSERT INTO user_photos (user_id, filename, file_path, mime_type, is_primary)
		 VALUES ($1, 'main.png', $2, 'image/png', true)`,
		[userId, `uploads/users/${userId}/main.png`],
	);
}

export const bearer = (user: SocialUser) => ({ Authorization: `Bearer ${user.token}` });

/**
 * Wait for a notification row (the queue is asynchronous). Polls the database for up to
 * `timeoutMs`; returns the matching rows.
 */
export async function waitForNotification(
	recipientId: string,
	type: string,
	actorId: string,
	timeoutMs = 8000,
): Promise<Array<{ id: string; type: string; actor_id: string }>> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const result = await testQuery(
			"SELECT id, type::text AS type, actor_id FROM notifications WHERE user_id = $1 AND type = $2 AND actor_id = $3",
			[recipientId, type, actorId],
		);
		if (result.rows.length > 0 || Date.now() > deadline) return result.rows;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

/** Give the notification worker time to process anything queued, then count rows. */
export async function countNotificationsAfterQueueDrains(
	recipientId: string,
	type: string,
	actorId: string,
): Promise<number> {
	const { notificationQueue } = await import("../../src/queues/notification.queue");
	const deadline = Date.now() + 8000;
	while (Date.now() < deadline) {
		const counts = await notificationQueue.getJobCounts("waiting", "active", "delayed");
		if (counts.waiting + counts.active + counts.delayed === 0) break;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	const result = await testQuery(
		"SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND type = $2 AND actor_id = $3",
		[recipientId, type, actorId],
	);
	return result.rows[0].n;
}
