import { createHash } from "node:crypto";
import {
	type BoundingBox,
	type UserMapRow,
	UsersMapRepository,
} from "@repositories/users-map.repository";
import { pool } from "../database";

export const MAP_MAX_RESULTS = 2000;

/** Grid step in degrees: 0.01 deg of latitude is about 1.1 km, a neighbourhood. */
const CELL_DEG = 0.01;

export type UserMapPoint = UserMapRow;

/**
 * Blur a position to neighbourhood precision. The point is snapped to the centre of its
 * 0.01 deg grid cell, then moved by an offset derived from the user id, so markers in the
 * same cell do not stack. The offset is stable: repeating the request never reveals more
 * than the cell, unlike fresh random noise that averages out.
 */
export function blurCoordinates(
	userId: string,
	latitude: number,
	longitude: number,
): { latitude: number; longitude: number } {
	const digest = createHash("sha256").update(userId).digest();
	// Two values in [-0.4, 0.4] cell widths.
	const dLat = (digest.readUInt16BE(0) / 0xffff - 0.5) * 0.8;
	const dLng = (digest.readUInt16BE(2) / 0xffff - 0.5) * 0.8;
	const snap = (value: number, offset: number): number =>
		(Math.floor(value / CELL_DEG) + 0.5 + offset) * CELL_DEG;
	const lat = Math.min(90, Math.max(-90, snap(latitude, dLat)));
	const lng = Math.min(180, Math.max(-180, snap(longitude, dLng)));
	return { latitude: Number(lat.toFixed(5)), longitude: Number(lng.toFixed(5)) };
}

export class UsersMapService {
	constructor(private readonly repository = new UsersMapRepository(pool)) {}

	async usersInBox(callerId: string, box: BoundingBox, limit: number): Promise<UserMapPoint[]> {
		const rows = await this.repository.findInBoundingBox(callerId, box, limit);
		return rows.map((row) => ({
			id: row.id,
			name: row.name,
			age: row.age,
			fame_rating: Number(row.fame_rating),
			online_status: row.online_status,
			main_photo_url: row.main_photo_url,
			...blurCoordinates(row.id, row.latitude, row.longitude),
		}));
	}
}
