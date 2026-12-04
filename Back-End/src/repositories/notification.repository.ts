import type { Pool } from "pg";
import { pool as defaultPool } from "../database";
import type { NotificationDTO, NotificationType } from "../types/notification";

const ISO = (column: string) => `to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** A notification row in NotificationDTO shape, with its actor (`n` joined to actor `a`). */
const DTO_COLUMNS = `
	n.id, n.user_id, n.actor_id, n.type::text AS type, ${ISO("n.read_at")} AS read_at,
	${ISO("n.delivered_at")} AS delivered_at, n.status, n.metadata,
	${ISO("n.created_at")} AS created_at,
	CASE WHEN a.id IS NULL THEN NULL ELSE json_build_object(
		'id', a.id,
		'name', a.username,
		'main_photo_url', (
			SELECT '/' || ltrim(p.file_path, '/') FROM user_photos p
			WHERE p.user_id = a.id AND p.is_primary LIMIT 1
		)
	) END AS actor`;

const FROM = "FROM notifications n LEFT JOIN users a ON a.id = n.actor_id";

/** Notifications involving a blocked pair are neither created nor listed. */
const NOT_BLOCKED = "(n.actor_id IS NULL OR NOT users_blocked(n.user_id, n.actor_id))";

const SORTABLE: Record<string, string> = {
	created_at: "n.created_at",
	read_at: "n.read_at",
	type: "n.type",
};

export class NotificationRepository {
	constructor(private pool: Pool = defaultPool) {}

	async getPage(
		userId: string,
		options: {
			page: number;
			limit: number;
			sort?: string;
			order?: "asc" | "desc";
			unreadOnly?: boolean;
		},
	): Promise<{ rows: NotificationDTO[]; total: number }> {
		const { page, limit } = options;
		const sortColumn = SORTABLE[options.sort ?? "created_at"] ?? SORTABLE.created_at;
		const direction = options.order === "asc" ? "ASC" : "DESC";
		const unread = options.unreadOnly ? " AND n.read_at IS NULL" : "";
		const where = `WHERE n.user_id = $1 AND ${NOT_BLOCKED}${unread}`;
		const [list, count] = await Promise.all([
			this.pool.query<NotificationDTO>(
				`SELECT ${DTO_COLUMNS} ${FROM} ${where}
				 ORDER BY ${sortColumn} ${direction}, n.id ${direction} LIMIT $2 OFFSET $3`,
				[userId, limit, (page - 1) * limit],
			),
			this.pool.query<{ total: number }>(
				`SELECT COUNT(*)::int AS total FROM notifications n ${where}`,
				[userId],
			),
		]);
		return { rows: list.rows, total: count.rows[0].total };
	}

	async countUnread(userId: string): Promise<number> {
		const result = await this.pool.query<{ unread: number }>(
			`SELECT COUNT(*)::int AS unread FROM notifications n
			 WHERE n.user_id = $1 AND n.read_at IS NULL AND ${NOT_BLOCKED}`,
			[userId],
		);
		return result.rows[0].unread;
	}

	async markRead(userId: string, id: string): Promise<{ id: string; read_at: string } | null> {
		const result = await this.pool.query<{ id: string; read_at: string }>(
			`UPDATE notifications SET read_at = NOW()
			 WHERE id = $1 AND user_id = $2 AND read_at IS NULL
			 RETURNING id, ${ISO("read_at")} AS read_at`,
			[id, userId],
		);
		return result.rows[0] ?? null;
	}

	async markAllRead(userId: string): Promise<number> {
		const result = await this.pool.query(
			"UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL",
			[userId],
		);
		return result.rowCount ?? 0;
	}

	/**
	 * Store a notification. Writes nothing and returns null when either user blocked the other,
	 * or when the actor is the recipient.
	 */
	async create(notification: {
		user_id: string;
		actor_id: string | null;
		type: NotificationType;
		metadata: Record<string, unknown> | null;
	}): Promise<NotificationDTO | null> {
		const result = await this.pool.query<NotificationDTO>(
			`WITH n AS (
				INSERT INTO notifications (user_id, actor_id, type, metadata, status)
				SELECT $1::uuid, $2::uuid, $3::notification_type, $4::jsonb, 'pending'
				WHERE $2::uuid IS NULL OR ($2::uuid <> $1::uuid AND NOT users_blocked($1::uuid, $2::uuid))
				RETURNING *
			)
			SELECT ${DTO_COLUMNS} FROM n LEFT JOIN users a ON a.id = n.actor_id`,
			[
				notification.user_id,
				notification.actor_id,
				notification.type,
				notification.metadata === null ? null : JSON.stringify(notification.metadata),
			],
		);
		return result.rows[0] ?? null;
	}

	async markDelivered(userId: string, notificationId: string): Promise<void> {
		await this.pool.query(
			`UPDATE notifications SET status = 'sent', delivered_at = NOW()
			 WHERE id = $1 AND user_id = $2 AND status = 'pending'`,
			[notificationId, userId],
		);
	}

	async markFailed(notificationId: string): Promise<void> {
		await this.pool.query(
			"UPDATE notifications SET status = 'failed' WHERE id = $1 AND status = 'pending'",
			[notificationId],
		);
	}
}
