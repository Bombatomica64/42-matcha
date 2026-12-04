import type { BoundingBox } from "@repositories/users-map.repository";
import { MAP_MAX_RESULTS, UsersMapService } from "@services/users-map.service";
import type { Request, Response } from "express";
import { logger } from "../server";

const DEFAULT_LIMIT = 500;
const NUMBER_RE = /^-?\d{1,3}(\.\d{1,12})?$/;

type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

function parseCoordinate(raw: unknown, name: string, bound: number): ParseResult<number> {
	if (typeof raw !== "string" || !NUMBER_RE.test(raw)) {
		return { ok: false, message: `${name} must be a decimal number` };
	}
	const value = Number(raw);
	if (!Number.isFinite(value) || value < -bound || value > bound) {
		return { ok: false, message: `${name} must be between -${bound} and ${bound}` };
	}
	return { ok: true, value };
}

export function parseBoundingBox(query: Request["query"]): ParseResult<BoundingBox> {
	const north = parseCoordinate(query.north, "north", 90);
	if (!north.ok) return north;
	const south = parseCoordinate(query.south, "south", 90);
	if (!south.ok) return south;
	const east = parseCoordinate(query.east, "east", 180);
	if (!east.ok) return east;
	const west = parseCoordinate(query.west, "west", 180);
	if (!west.ok) return west;
	if (south.value >= north.value) {
		return { ok: false, message: "south must be lower than north" };
	}
	if (west.value >= east.value) {
		return {
			ok: false,
			message: "west must be lower than east (split boxes across the antimeridian)",
		};
	}
	return {
		ok: true,
		value: { north: north.value, south: south.value, east: east.value, west: west.value },
	};
}

function parseLimit(raw: unknown): ParseResult<number> {
	if (raw === undefined) return { ok: true, value: DEFAULT_LIMIT };
	if (typeof raw !== "string" || !/^\d{1,4}$/.test(raw)) {
		return { ok: false, message: "limit must be a positive integer" };
	}
	const value = Number(raw);
	if (value < 1 || value > MAP_MAX_RESULTS) {
		return { ok: false, message: `limit must be between 1 and ${MAP_MAX_RESULTS}` };
	}
	return { ok: true, value };
}

export class UsersMapController {
	constructor(private readonly service = new UsersMapService()) {}

	/** GET /users/map?north&south&east&west[&limit] */
	getUsersInBox = async (req: Request, res: Response): Promise<void> => {
		const callerId = res.locals.user?.id;
		if (!callerId) {
			res.status(401).json({ error: "UNAUTHORIZED", message: "Authentication required" });
			return;
		}
		const box = parseBoundingBox(req.query);
		if (!box.ok) {
			res.status(400).json({ error: "INVALID_BOUNDING_BOX", message: box.message });
			return;
		}
		const limit = parseLimit(req.query.limit);
		if (!limit.ok) {
			res.status(400).json({ error: "INVALID_LIMIT", message: limit.message });
			return;
		}
		try {
			// One extra row tells the client whether the box holds more users than it got.
			const rows = await this.service.usersInBox(callerId, box.value, limit.value + 1);
			const truncated = rows.length > limit.value;
			res.json({ data: truncated ? rows.slice(0, limit.value) : rows, truncated });
		} catch (error) {
			logger.error({ err: error }, "Failed to load users for the map");
			res.status(500).json({ error: "SERVER_ERROR", message: "Failed to load users for the map" });
		}
	};
}
