/**
 * Chat rooms. One room per pair, stored sorted (user1_id < user2_id). A room outlives an unlike
 * so the history is kept, but it can only be used while the pair is connected
 * (`users_connected`: a match and no block).
 */
import type { Photo } from "@models/photo.entity";
import type { Pool } from "pg";

export interface ChatRoomMember {
	id: string;
	name: string;
	first_name: string | null;
	last_name: string | null;
	online_status: boolean;
	main_photo: Photo | null;
}

export interface ChatRoom {
	id: string;
	small_user1: ChatRoomMember;
	small_user2: ChatRoomMember;
	/** The pair is connected, so the room can be used. */
	connected: boolean;
	created_at: string;
}

/** A room's members and whether `userId` may use it. */
export interface ChatRoomAccess {
	roomId: string;
	peerId: string;
	connected: boolean;
}

const member = (u: string, p: string) => `json_build_object(
	'id', ${u}.id,
	'name', ${u}.username,
	'first_name', ${u}.first_name,
	'last_name', ${u}.last_name,
	'online_status', ${u}.online_status,
	'main_photo', CASE WHEN ${p}.id IS NULL THEN NULL ELSE json_build_object(
		'id', ${p}.id,
		'user_id', ${p}.user_id,
		'filename', ${p}.filename,
		'image_url', '/' || ltrim(${p}.file_path, '/'),
		'file_size', ${p}.file_size,
		'mime_type', ${p}.mime_type,
		'is_main', ${p}.is_primary,
		'display_order', ${p}.display_order,
		'uploaded_at', ${p}.created_at
	) END
)`;

const SELECT_ROOM = `
	SELECT
		cr.id,
		${member("u1", "p1")} AS small_user1,
		${member("u2", "p2")} AS small_user2,
		users_connected(cr.user1_id, cr.user2_id) AS connected,
		to_char(cr.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
	FROM chat_rooms cr
	JOIN users u1 ON u1.id = cr.user1_id
	JOIN users u2 ON u2.id = cr.user2_id
	LEFT JOIN LATERAL (
		SELECT * FROM user_photos up WHERE up.user_id = cr.user1_id AND up.is_primary LIMIT 1
	) p1 ON TRUE
	LEFT JOIN LATERAL (
		SELECT * FROM user_photos up WHERE up.user_id = cr.user2_id AND up.is_primary LIMIT 1
	) p2 ON TRUE`;

export class ChatRoomRepository {
	constructor(private pool: Pool) {}

	async findById(id: string): Promise<ChatRoom | null> {
		const result = await this.pool.query<ChatRoom>(`${SELECT_ROOM} WHERE cr.id = $1`, [id]);
		return result.rows[0] ?? null;
	}

	/** The rooms `userId` can currently use (connected pairs), newest first. */
	async findConnectedByUserId(userId: string): Promise<ChatRoom[]> {
		const result = await this.pool.query<ChatRoom>(
			`${SELECT_ROOM}
			 WHERE (cr.user1_id = $1 OR cr.user2_id = $1) AND users_connected(cr.user1_id, cr.user2_id)
			 ORDER BY cr.created_at DESC, cr.id`,
			[userId],
		);
		return result.rows;
	}

	async findByUserIds(a: string, b: string): Promise<ChatRoom | null> {
		const result = await this.pool.query<ChatRoom>(
			`${SELECT_ROOM}
			 WHERE cr.user1_id = LEAST($1::uuid, $2::uuid) AND cr.user2_id = GREATEST($1::uuid, $2::uuid)`,
			[a, b],
		);
		return result.rows[0] ?? null;
	}

	/** Membership and connection for `userId` in `roomId`; null when not a member (or no room). */
	async access(roomId: string, userId: string): Promise<ChatRoomAccess | null> {
		const result = await this.pool.query<ChatRoomAccess>(
			`SELECT id AS "roomId",
				CASE WHEN user1_id = $2 THEN user2_id ELSE user1_id END AS "peerId",
				users_connected(user1_id, user2_id) AS connected
			 FROM chat_rooms WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)`,
			[roomId, userId],
		);
		return result.rows[0] ?? null;
	}

	async exists(roomId: string): Promise<boolean> {
		const result = await this.pool.query("SELECT 1 FROM chat_rooms WHERE id = $1", [roomId]);
		return (result.rowCount ?? 0) > 0;
	}

	async deleteChatRoom(chatRoomId: string): Promise<boolean> {
		const result = await this.pool.query("DELETE FROM chat_rooms WHERE id = $1", [chatRoomId]);
		return (result.rowCount ?? 0) > 0;
	}
}
