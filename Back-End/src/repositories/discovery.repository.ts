/**
 * Discover and search: candidate users for a viewer with distance, shared tags, filters and a
 * whitelisted sort. Who may be suggested to whom is decided by the SQL functions in
 * Db/procedures.sql (users_compatible, users_blocked).
 */
import type { ViewerMetrics } from "@mappers/user.mapper";
import type { User } from "@models/user.entity";
import type { Pool } from "pg";
import { USER_DETAILS_COLUMNS } from "./user.repository";

export const DISCOVERY_SORTS = ["score", "age", "distance", "fame", "tags"] as const;
export type DiscoverySort = (typeof DISCOVERY_SORTS)[number];
export type SortOrder = "asc" | "desc";

/** Users within this distance count as "the same area" and come first in the default sort. */
export const SAME_AREA_KM = 50;

export interface DiscoveryFilters {
	ageMin?: number;
	ageMax?: number;
	maxDistance?: number;
	minFame?: number;
	maxFame?: number;
	minCommonTags?: number;
	tags?: string[];
}

export interface DiscoveryQuery extends DiscoveryFilters {
	viewerId: string;
	/** discover hides users the viewer already liked; search keeps them. */
	mode: "discover" | "search";
	/** Origin for distances; the viewer's own location when absent. */
	origin?: { lat: number; lng: number };
	sort: DiscoverySort;
	order: SortOrder;
	page: number;
	limit: number;
}

export type DiscoveredUser = User & ViewerMetrics;

/** Default direction per sort: distance and age ascend, the rest descend. */
export function defaultOrder(sort: DiscoverySort): SortOrder {
	return sort === "distance" || sort === "age" ? "asc" : "desc";
}

function orderBy(sort: DiscoverySort, order: SortOrder): string {
	const dir = order === "asc" ? "ASC" : "DESC";
	const flip = order === "asc" ? "DESC" : "ASC";
	// "score" in its natural (desc) direction: same area first, then nearest, most shared tags,
	// most famous. asc reverses the whole ranking.
	const score =
		order === "desc"
			? `c.same_area DESC, c.distance_km ASC NULLS LAST, c.common_tags DESC, c.fame DESC`
			: `c.same_area ASC, c.distance_km DESC NULLS FIRST, c.common_tags ASC, c.fame ASC`;
	const columns: Record<DiscoverySort, string> = {
		score,
		age: `c.age ${dir} NULLS LAST, ${score}`,
		distance: `c.distance_km ${dir} NULLS LAST, c.common_tags ${flip}, c.fame ${flip}`,
		fame: `c.fame ${dir}, ${score}`,
		tags: `c.common_tags ${dir}, ${score}`,
	};
	return `${columns[sort]}, c.id`;
}

export class DiscoveryRepository {
	constructor(private pool: Pool) {}

	/**
	 * The candidates CTE ($1 = viewer id, $2/$3 = origin lng/lat or NULL). Everything else is
	 * appended as parameters by `filters()`.
	 */
	private candidates(mode: DiscoveryQuery["mode"]): string {
		const notLiked =
			mode === "discover"
				? "AND NOT EXISTS (SELECT 1 FROM user_likes l WHERE l.liker_id = me.id AND l.liked_id = u.id)"
				: "";
		return `
			WITH me AS (
				SELECT id, gender, sexual_orientation, location FROM users WHERE id = $1
			),
			origin AS (
				SELECT COALESCE(
					CASE WHEN $2::float8 IS NULL OR $3::float8 IS NULL THEN NULL
						ELSE ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)::geography END,
					(SELECT location FROM me)
				) AS point
			),
			c AS (
				SELECT
					u.id,
					EXTRACT(YEAR FROM AGE(u.birth_date))::int AS age,
					CASE WHEN u.location IS NULL OR o.point IS NULL THEN NULL
						ELSE ST_Distance(u.location, o.point) / 1000.0 END AS distance_km,
					(
						SELECT COUNT(*)::int FROM user_hashtags mine
						JOIN user_hashtags theirs ON theirs.hashtag_id = mine.hashtag_id
						WHERE mine.user_id = me.id AND theirs.user_id = u.id
					) AS common_tags,
					u.fame_rating::float8 AS fame
				FROM users u CROSS JOIN me CROSS JOIN origin o
				WHERE u.id <> me.id
					AND u.activated = true
					AND users_compatible(me.gender, me.sexual_orientation, u.gender, u.sexual_orientation)
					AND NOT users_blocked(me.id, u.id)
					${notLiked}
			),
			ranked AS (
				SELECT c.*,
					CASE WHEN c.distance_km IS NOT NULL AND c.distance_km <= ${SAME_AREA_KM} THEN 1 ELSE 0 END AS same_area
				FROM c
			)`;
	}

	private filters(query: DiscoveryFilters, params: unknown[]): string {
		const conditions: string[] = [];
		const add = (sql: (n: string) => string, value: unknown) => {
			params.push(value);
			conditions.push(sql(`$${params.length}`));
		};
		if (query.ageMin !== undefined) add((n) => `c.age >= ${n}`, query.ageMin);
		if (query.ageMax !== undefined) add((n) => `c.age <= ${n}`, query.ageMax);
		if (query.maxDistance !== undefined) add((n) => `c.distance_km <= ${n}`, query.maxDistance);
		if (query.minFame !== undefined) add((n) => `c.fame >= ${n}`, query.minFame);
		if (query.maxFame !== undefined) add((n) => `c.fame <= ${n}`, query.maxFame);
		if (query.minCommonTags !== undefined) {
			add((n) => `c.common_tags >= ${n}`, query.minCommonTags);
		}
		if (query.tags && query.tags.length > 0) {
			add(
				(n) => `EXISTS (
					SELECT 1 FROM user_hashtags uh JOIN hashtags h ON h.id = uh.hashtag_id
					WHERE uh.user_id = c.id AND h.name = ANY(${n}::text[]))`,
				query.tags,
			);
		}
		return conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
	}

	async find(query: DiscoveryQuery): Promise<{ users: DiscoveredUser[]; total: number }> {
		const params: unknown[] = [
			query.viewerId,
			query.origin?.lng ?? null,
			query.origin?.lat ?? null,
		];
		const where = this.filters(query, params);
		const base = `${this.candidates(query.mode)} SELECT * FROM ranked c ${where}`;

		const countResult = await this.pool.query<{ total: number }>(
			`SELECT COUNT(*)::int AS total FROM (${base}) counted`,
			params,
		);

		const pageParams = [...params, query.limit, (query.page - 1) * query.limit];
		const result = await this.pool.query<DiscoveredUser>(
			`SELECT ${USER_DETAILS_COLUMNS}, c.distance_km::float8 AS distance_km, c.common_tags
			 FROM (${base}) c JOIN users u ON u.id = c.id
			 ORDER BY ${orderBy(query.sort, query.order)}
			 LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
			pageParams,
		);
		return { users: result.rows, total: countResult.rows[0].total };
	}

	/** One user as seen by `viewerId`: details plus distance from the viewer and shared tags. */
	async findProfile(viewerId: string, targetId: string): Promise<DiscoveredUser | null> {
		const result = await this.pool.query<DiscoveredUser>(
			`SELECT ${USER_DETAILS_COLUMNS},
				CASE WHEN u.location IS NULL OR me.location IS NULL THEN NULL
					ELSE ST_Distance(u.location, me.location) / 1000.0 END::float8 AS distance_km,
				(
					SELECT COUNT(*)::int FROM user_hashtags mine
					JOIN user_hashtags theirs ON theirs.hashtag_id = mine.hashtag_id
					WHERE mine.user_id = me.id AND theirs.user_id = u.id
				) AS common_tags
			 FROM users u CROSS JOIN (SELECT id, location FROM users WHERE id = $1) me
			 WHERE u.id = $2 AND u.activated = true`,
			[viewerId, targetId],
		);
		return result.rows[0] ?? null;
	}
}
