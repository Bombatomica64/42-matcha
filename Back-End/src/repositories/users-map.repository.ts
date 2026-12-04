import type { Pool } from "pg";

export interface BoundingBox {
	north: number;
	south: number;
	east: number;
	west: number;
}

/** Raw row: the true position never leaves the service layer. */
export interface UserMapRow {
	id: string;
	name: string;
	age: number | null;
	fame_rating: number;
	online_status: boolean;
	main_photo_url: string | null;
	latitude: number;
	longitude: number;
}

export class UsersMapRepository {
	constructor(private readonly pool: Pool) {}

	/**
	 * Users whose stored position falls inside the box, excluding the caller and anyone
	 * blocked in either direction. The box is a plain lon/lat rectangle, so the test runs on
	 * the geometry (a geography envelope has great-circle edges and degenerates at 360 deg);
	 * idx_users_location_geom in init.sql indexes that expression.
	 */
	async findInBoundingBox(
		callerId: string,
		box: BoundingBox,
		limit: number,
	): Promise<UserMapRow[]> {
		const sql = `
			SELECT
				u.id,
				u.username AS name,
				EXTRACT(YEAR FROM AGE(u.birth_date))::int AS age,
				COALESCE(u.fame_rating, 0)::float AS fame_rating,
				COALESCE(u.online_status, false) AS online_status,
				p.file_path AS main_photo_url,
				ST_Y(u.location::geometry) AS latitude,
				ST_X(u.location::geometry) AS longitude
			FROM users u
			LEFT JOIN LATERAL (
				SELECT up.file_path FROM user_photos up
				WHERE up.user_id = u.id AND up.is_primary = true
				LIMIT 1
			) p ON TRUE
			WHERE u.id <> $1
				AND u.activated = true
				AND u.location IS NOT NULL
				AND u.location::geometry && ST_MakeEnvelope($2, $3, $4, $5, 4326)
				AND NOT EXISTS (
					SELECT 1 FROM user_blocks b
					WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
						OR (b.blocker_id = u.id AND b.blocked_id = $1)
				)
			ORDER BY u.online_status DESC, u.fame_rating DESC, u.id
			LIMIT $6`;
		const result = await this.pool.query<UserMapRow>(sql, [
			callerId,
			box.west,
			box.south,
			box.east,
			box.north,
			limit,
		]);
		return result.rows;
	}
}
