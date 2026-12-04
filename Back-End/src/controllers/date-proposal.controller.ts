import type { DateScope } from "@repositories/date-proposal.repository";
import {
	type DateAction,
	DateProposalError,
	DateProposalService,
	type NewDateInput,
} from "@services/date-proposal.service";
import type { Request, Response } from "express";
import { logger } from "../server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** ISO 8601 date-time with an explicit offset, e.g. 2026-05-01T19:30:00.000Z or +02:00. */
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
const SCOPES: readonly DateScope[] = ["upcoming", "pending", "past"];

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseNewDate(body: unknown, now = Date.now()): Parsed<NewDateInput> {
	if (!isRecord(body)) return { ok: false, message: "Request body must be a JSON object" };
	const { userId, chatRoomId, startsAt, place, note } = body;

	if (userId !== undefined && (typeof userId !== "string" || !UUID_RE.test(userId))) {
		return { ok: false, message: "userId must be a UUID" };
	}
	if (chatRoomId !== undefined && (typeof chatRoomId !== "string" || !UUID_RE.test(chatRoomId))) {
		return { ok: false, message: "chatRoomId must be a UUID" };
	}
	if (userId === undefined && chatRoomId === undefined) {
		return { ok: false, message: "userId is required" };
	}

	if (typeof startsAt !== "string" || !ISO_DATETIME_RE.test(startsAt)) {
		return { ok: false, message: "startsAt must be an ISO 8601 date-time with a time zone" };
	}
	const start = new Date(startsAt);
	if (Number.isNaN(start.getTime())) {
		return { ok: false, message: "startsAt is not a valid date" };
	}
	if (start.getTime() <= now) {
		return { ok: false, message: "startsAt must be in the future" };
	}
	if (start.getTime() > now + MAX_AHEAD_MS) {
		return { ok: false, message: "startsAt must be within one year" };
	}

	if (typeof place !== "string") return { ok: false, message: "place is required" };
	const trimmedPlace = place.trim();
	if (trimmedPlace.length < 1 || trimmedPlace.length > 120 || CONTROL_CHARS_RE.test(trimmedPlace)) {
		return { ok: false, message: "place must be 1 to 120 characters of plain text" };
	}

	let trimmedNote: string | null = null;
	if (note !== undefined && note !== null) {
		if (typeof note !== "string") return { ok: false, message: "note must be a string" };
		trimmedNote = note.trim() || null;
		if (trimmedNote && (trimmedNote.length > 500 || CONTROL_CHARS_RE.test(trimmedNote))) {
			return { ok: false, message: "note must be at most 500 characters of plain text" };
		}
	}

	return {
		ok: true,
		value: {
			partnerId: typeof userId === "string" ? userId.toLowerCase() : undefined,
			chatRoomId: typeof chatRoomId === "string" ? chatRoomId : undefined,
			startsAt: start,
			place: trimmedPlace,
			note: trimmedNote,
		},
	};
}

export class DateProposalController {
	constructor(private readonly service = new DateProposalService()) {}

	/** POST /dates {userId | chatRoomId, startsAt, place, note?} */
	create = async (req: Request, res: Response): Promise<void> => {
		const callerId = this.caller(res);
		if (!callerId) return;
		const parsed = parseNewDate(req.body);
		if (!parsed.ok) {
			res.status(400).json({ error: "VALIDATION_ERROR", message: parsed.message });
			return;
		}
		await this.run(res, 201, () => this.service.propose(callerId, parsed.value));
	};

	/** GET /dates?scope=upcoming|pending|past */
	list = async (req: Request, res: Response): Promise<void> => {
		const callerId = this.caller(res);
		if (!callerId) return;
		const raw = req.query.scope ?? "upcoming";
		const scope = SCOPES.find((s) => s === raw);
		if (!scope) {
			res
				.status(400)
				.json({ error: "VALIDATION_ERROR", message: "scope must be upcoming, pending or past" });
			return;
		}
		await this.run(res, 200, async () => ({ data: await this.service.list(callerId, scope) }));
	};

	accept = (req: Request, res: Response) => this.act(req, res, "accept");
	decline = (req: Request, res: Response) => this.act(req, res, "decline");
	cancel = (req: Request, res: Response) => this.act(req, res, "cancel");

	private async act(req: Request, res: Response, action: DateAction): Promise<void> {
		const callerId = this.caller(res);
		if (!callerId) return;
		const id = req.params.id;
		if (typeof id !== "string" || !UUID_RE.test(id)) {
			res.status(400).json({ error: "VALIDATION_ERROR", message: "Invalid date id" });
			return;
		}
		await this.run(res, 200, () => this.service.act(callerId, id, action));
	}

	private caller(res: Response): string | null {
		const id = res.locals.user?.id;
		if (!id) {
			res.status(401).json({ error: "UNAUTHORIZED", message: "Authentication required" });
			return null;
		}
		return id;
	}

	private async run<T>(res: Response, status: number, work: () => Promise<T>): Promise<void> {
		try {
			res.status(status).json(await work());
		} catch (error) {
			if (error instanceof DateProposalError) {
				res.status(error.status).json({ error: error.code, message: error.message });
				return;
			}
			logger.error({ err: error }, "Date proposal request failed");
			res.status(500).json({ error: "SERVER_ERROR", message: "Something went wrong" });
		}
	}
}
