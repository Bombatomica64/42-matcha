import type { Pool } from "pg";

export type DateStatus = "pending" | "accepted" | "declined" | "cancelled";
export type DateScope = "upcoming" | "pending" | "past";

export interface DateParticipantRow {
	id: string;
	name: string;
	main_photo_url: string | null;
}

export interface DateProposalRow {
	id: string;
	match_id: string | null;
	proposer_id: string;
	recipient_id: string;
	starts_at: Date;
	place: string;
	note: string | null;
	status: DateStatus;
	created_at: Date;
	responded_at: Date | null;
	proposer: DateParticipantRow;
	recipient: DateParticipantRow;
}

const participant = (alias: string): string => `json_build_object(
	'id', ${alias}.id,
	'name', ${alias}.username,
	'main_photo_url', (
		SELECT up.file_path FROM user_photos up
		WHERE up.user_id = ${alias}.id AND up.is_primary = true
		LIMIT 1
	)
)`;

const SELECT_WITH_PARTICIPANTS = `
	SELECT d.*, ${participant("pu")} AS proposer, ${participant("ru")} AS recipient
	FROM date_proposals d
	JOIN users pu ON pu.id = d.proposer_id
	JOIN users ru ON ru.id = d.recipient_id`;

/** WHERE fragment and ORDER BY for each list scope. Fixed strings: no request input. */
const SCOPES: Record<DateScope, { where: string; order: string }> = {
	upcoming: { where: "d.status = 'accepted' AND d.starts_at > now()", order: "d.starts_at ASC" },
	pending: { where: "d.status = 'pending' AND d.starts_at > now()", order: "d.starts_at ASC" },
	past: {
		where: "(d.starts_at <= now() OR d.status IN ('declined', 'cancelled'))",
		order: "d.starts_at DESC",
	},
};

export class DateProposalRepository {
	constructor(private readonly pool: Pool) {}

	/**
	 * The match id when the two users are connected (a row in matches, no block either way),
	 * else null.
	 *
	 * NOTE: the mandatory backend may later expose a shared "are connected" helper (chat needs
	 * the same rule). Switch to it then, so the definition lives in one place.
	 */
	async findConnection(userA: string, userB: string): Promise<string | null> {
		const result = await this.pool.query<{ id: string }>(
			`SELECT m.id FROM matches m
			WHERE ((m.user1_id = $1 AND m.user2_id = $2) OR (m.user1_id = $2 AND m.user2_id = $1))
				AND NOT EXISTS (
					SELECT 1 FROM user_blocks b
					WHERE (b.blocker_id = $1 AND b.blocked_id = $2)
						OR (b.blocker_id = $2 AND b.blocked_id = $1)
				)
			LIMIT 1`,
			[userA, userB],
		);
		return result.rows[0]?.id ?? null;
	}

	/** The other participant of a chat room the caller belongs to, else null. */
	async findChatPartner(chatRoomId: string, callerId: string): Promise<string | null> {
		const result = await this.pool.query<{ partner_id: string }>(
			`SELECT CASE WHEN user1_id = $2 THEN user2_id ELSE user1_id END AS partner_id
			FROM chat_rooms
			WHERE id = $1 AND (user1_id = $2 OR user2_id = $2)`,
			[chatRoomId, callerId],
		);
		return result.rows[0]?.partner_id ?? null;
	}

	async countPendingBetween(proposerId: string, recipientId: string): Promise<number> {
		const result = await this.pool.query<{ count: number }>(
			`SELECT COUNT(*)::int AS count FROM date_proposals
			WHERE proposer_id = $1 AND recipient_id = $2 AND status = 'pending' AND starts_at > now()`,
			[proposerId, recipientId],
		);
		return result.rows[0]?.count ?? 0;
	}

	async create(input: {
		matchId: string;
		proposerId: string;
		recipientId: string;
		startsAt: Date;
		place: string;
		note: string | null;
	}): Promise<DateProposalRow> {
		const inserted = await this.pool.query<{ id: string }>(
			`INSERT INTO date_proposals (match_id, proposer_id, recipient_id, starts_at, place, note)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id`,
			[input.matchId, input.proposerId, input.recipientId, input.startsAt, input.place, input.note],
		);
		const row = await this.findById(inserted.rows[0].id);
		if (!row) throw new Error("Date proposal vanished right after insert");
		return row;
	}

	async findById(id: string): Promise<DateProposalRow | null> {
		const result = await this.pool.query<DateProposalRow>(
			`${SELECT_WITH_PARTICIPANTS} WHERE d.id = $1`,
			[id],
		);
		return result.rows[0] ?? null;
	}

	async listForUser(userId: string, scope: DateScope, limit: number): Promise<DateProposalRow[]> {
		const { where, order } = SCOPES[scope];
		const result = await this.pool.query<DateProposalRow>(
			`${SELECT_WITH_PARTICIPANTS}
			WHERE (d.proposer_id = $1 OR d.recipient_id = $1) AND ${where}
			ORDER BY ${order}, d.id
			LIMIT $2`,
			[userId, limit],
		);
		return result.rows;
	}

	/**
	 * Move a proposal to `to` only if it is still in one of the `from` states and has not
	 * started: the WHERE clause makes the transition atomic against concurrent requests.
	 */
	async transition(id: string, from: readonly DateStatus[], to: DateStatus): Promise<boolean> {
		const result = await this.pool.query(
			`UPDATE date_proposals
			SET status = $3, responded_at = now()
			WHERE id = $1 AND status = ANY($2::varchar[]) AND starts_at > now()`,
			[id, from, to],
		);
		return (result.rowCount ?? 0) > 0;
	}
}
