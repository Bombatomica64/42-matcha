import {
	type DateParticipantRow,
	DateProposalRepository,
	type DateProposalRow,
	type DateScope,
	type DateStatus,
} from "@repositories/date-proposal.repository";
import { pool } from "../database";
import type { NotificationType } from "../types/notification";
import { NotificationEmitter } from "../utils/notification-emitter";

const MAX_PENDING_PER_PAIR = 3;
const LIST_LIMIT = 100;

export interface DateProposalDTO {
	id: string;
	status: DateStatus;
	starts_at: string;
	place: string;
	note: string | null;
	created_at: string;
	responded_at: string | null;
	/** The caller's side: "outgoing" when the caller proposed it. */
	direction: "outgoing" | "incoming";
	proposer: DateParticipantRow;
	recipient: DateParticipantRow;
}

export type DateAction = "accept" | "decline" | "cancel";

/** A refusal the controller turns into a 4xx response. */
export class DateProposalError extends Error {
	constructor(
		readonly status: 400 | 403 | 404 | 409,
		readonly code: string,
		message: string,
	) {
		super(message);
	}
}

export interface NewDateInput {
	partnerId?: string;
	chatRoomId?: string;
	startsAt: Date;
	place: string;
	note: string | null;
}

function toDTO(row: DateProposalRow, callerId: string): DateProposalDTO {
	return {
		id: row.id,
		status: row.status,
		starts_at: new Date(row.starts_at).toISOString(),
		place: row.place,
		note: row.note,
		created_at: new Date(row.created_at).toISOString(),
		responded_at: row.responded_at ? new Date(row.responded_at).toISOString() : null,
		direction: row.proposer_id === callerId ? "outgoing" : "incoming",
		proposer: row.proposer,
		recipient: row.recipient,
	};
}

const ACTION_RESULT: Record<
	DateAction,
	{ to: DateStatus; notify: Extract<NotificationType, `DATE_${string}`> }
> = {
	accept: { to: "accepted", notify: "DATE_ACCEPTED" },
	decline: { to: "declined", notify: "DATE_DECLINED" },
	cancel: { to: "cancelled", notify: "DATE_CANCELLED" },
};

export class DateProposalService {
	constructor(private readonly repository = new DateProposalRepository(pool)) {}

	async propose(callerId: string, input: NewDateInput): Promise<DateProposalDTO> {
		let partnerId = input.partnerId;
		if (!partnerId && input.chatRoomId) {
			partnerId = (await this.repository.findChatPartner(input.chatRoomId, callerId)) ?? undefined;
			if (!partnerId) {
				throw new DateProposalError(404, "CHAT_NOT_FOUND", "Chat room not found");
			}
		}
		if (!partnerId) {
			throw new DateProposalError(400, "VALIDATION_ERROR", "userId is required");
		}
		if (partnerId === callerId) {
			throw new DateProposalError(400, "VALIDATION_ERROR", "You cannot propose a date to yourself");
		}
		const matchId = await this.repository.findConnection(callerId, partnerId);
		if (!matchId) {
			throw new DateProposalError(
				403,
				"NOT_CONNECTED",
				"You can only propose a date to someone you are connected with",
			);
		}
		if ((await this.repository.countPendingBetween(callerId, partnerId)) >= MAX_PENDING_PER_PAIR) {
			throw new DateProposalError(
				409,
				"TOO_MANY_PENDING",
				"Wait for an answer to your pending proposals first",
			);
		}
		const row = await this.repository.create({
			matchId,
			proposerId: callerId,
			recipientId: partnerId,
			startsAt: input.startsAt,
			place: input.place,
			note: input.note,
		});
		await this.notify(row.recipient_id, callerId, "DATE_PROPOSED", row);
		return toDTO(row, callerId);
	}

	async list(callerId: string, scope: DateScope): Promise<DateProposalDTO[]> {
		const rows = await this.repository.listForUser(callerId, scope, LIST_LIMIT);
		return rows.map((row) => toDTO(row, callerId));
	}

	/**
	 * State machine:
	 *   pending  -> accepted | declined   (recipient only)
	 *   pending  -> cancelled             (proposer only; the recipient declines instead)
	 *   accepted -> cancelled             (either party)
	 * Every transition requires the date not to have started; accepting also requires the
	 * pair to still be connected.
	 */
	async act(callerId: string, dateId: string, action: DateAction): Promise<DateProposalDTO> {
		const row = await this.repository.findById(dateId);
		if (!row || (row.proposer_id !== callerId && row.recipient_id !== callerId)) {
			throw new DateProposalError(404, "NOT_FOUND", "Date not found");
		}
		const isProposer = row.proposer_id === callerId;
		const from = this.allowedFrom(action, isProposer, row.status);

		if (new Date(row.starts_at).getTime() <= Date.now()) {
			throw new DateProposalError(409, "DATE_PASSED", "This date has already started");
		}
		if (action === "accept") {
			const matchId = await this.repository.findConnection(row.proposer_id, row.recipient_id);
			if (!matchId) {
				throw new DateProposalError(403, "NOT_CONNECTED", "You are no longer connected");
			}
		}

		const { to, notify } = ACTION_RESULT[action];
		if (!(await this.repository.transition(dateId, from, to))) {
			// Someone else moved it between our read and our write.
			throw new DateProposalError(409, "INVALID_TRANSITION", "This date has changed, reload it");
		}
		const updated = await this.repository.findById(dateId);
		if (!updated) throw new DateProposalError(404, "NOT_FOUND", "Date not found");
		const otherId = isProposer ? row.recipient_id : row.proposer_id;
		await this.notify(otherId, callerId, notify, updated);
		return toDTO(updated, callerId);
	}

	/** The states `action` may start from for this party, or a 403/409 refusal. */
	private allowedFrom(action: DateAction, isProposer: boolean, status: DateStatus): DateStatus[] {
		if (action === "accept" || action === "decline") {
			if (isProposer) {
				throw new DateProposalError(
					403,
					"FORBIDDEN",
					`Only the person invited can ${action} this date`,
				);
			}
			if (status !== "pending") {
				throw new DateProposalError(409, "INVALID_TRANSITION", `This date is already ${status}`);
			}
			return ["pending"];
		}
		// cancel
		if (status === "pending") {
			if (!isProposer) {
				throw new DateProposalError(
					403,
					"FORBIDDEN",
					"Only the proposer can cancel a pending date; decline it instead",
				);
			}
			return ["pending"];
		}
		if (status === "accepted") return ["accepted"];
		throw new DateProposalError(409, "INVALID_TRANSITION", `This date is already ${status}`);
	}

	private notify(
		userId: string,
		actorId: string,
		type: Extract<NotificationType, `DATE_${string}`>,
		row: DateProposalRow,
	): Promise<void> {
		// The emitter logs queue failures itself; the saved date never fails because of them.
		return NotificationEmitter.date(userId, actorId, type, {
			date_id: row.id,
			starts_at: new Date(row.starts_at).toISOString(),
			place: row.place,
		});
	}
}
