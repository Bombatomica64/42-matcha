import type { components, PaginatedResponse } from "@generated/typescript/api";
import { BaseRepository } from "@orm/base-repository";
import type { Pool } from "pg";

type Hashtag = components["schemas"]["Hashtag"];
type PaginationRequest = components["schemas"]["PaginationQuery"];

export interface TagRef {
	id: number;
	name: string;
}

export class HashtagRepository extends BaseRepository<Hashtag> {
	constructor(pool: Pool) {
		super(pool, {
			tableName: "hashtags",
			primaryKey: "id",
			columns: ["name", "created_at"],
			sortableColumns: ["id", "name", "created_at"],
			autoManagedColumns: ["id"],
			defaultTextFields: ["name"],
			defaultOrderBy: "name",
			defaultOrderDirection: "ASC",
		});
	}

	async findByUserId(userId: string): Promise<TagRef[]> {
		const result = await this.pool.query<TagRef>(
			`SELECT h.id, h.name FROM hashtags h
			 JOIN user_hashtags uh ON uh.hashtag_id = h.id
			 WHERE uh.user_id = $1 ORDER BY h.name`,
			[userId],
		);
		return result.rows;
	}

	/**
	 * Autocomplete: tags starting with `prefix`, most used first. An empty prefix returns the most
	 * used tags.
	 */
	async searchByPrefix(prefix: string, limit: number): Promise<TagRef[]> {
		const escaped = prefix.replace(/[\\%_]/g, (c) => `\\${c}`);
		const result = await this.pool.query<TagRef>(
			`SELECT h.id, h.name FROM hashtags h
			 LEFT JOIN user_hashtags uh ON uh.hashtag_id = h.id
			 WHERE h.name LIKE $1 || '%'
			 GROUP BY h.id, h.name
			 ORDER BY COUNT(uh.user_id) DESC, h.name
			 LIMIT $2`,
			[escaped, limit],
		);
		return result.rows;
	}

	async listPaginated(
		pagination: PaginationRequest,
		baseUrl: string,
	): Promise<PaginatedResponse<Hashtag>> {
		return this.findAllPaginated(pagination, baseUrl);
	}

	/** Create the tag if it is new, and attach it to the user. Never duplicates a name. */
	async createAndAttach(userId: string, name: string): Promise<TagRef> {
		const result = await this.pool.query<TagRef>(
			`WITH tag AS (
				INSERT INTO hashtags (name) VALUES ($2)
				ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
				RETURNING id, name
			), link AS (
				INSERT INTO user_hashtags (user_id, hashtag_id)
				SELECT $1, id FROM tag
				ON CONFLICT (user_id, hashtag_id) DO NOTHING
			)
			SELECT id, name FROM tag`,
			[userId, name],
		);
		return result.rows[0];
	}

	/** Attach an existing tag; null when no tag has this id. */
	async attach(userId: string, hashtagId: number): Promise<TagRef | null> {
		const result = await this.pool.query<TagRef>(
			`WITH tag AS (SELECT id, name FROM hashtags WHERE id = $2), link AS (
				INSERT INTO user_hashtags (user_id, hashtag_id)
				SELECT $1, id FROM tag
				ON CONFLICT (user_id, hashtag_id) DO NOTHING
			)
			SELECT id, name FROM tag`,
			[userId, hashtagId],
		);
		return result.rows[0] ?? null;
	}

	async detach(userId: string, hashtagId: number): Promise<boolean> {
		const result = await this.pool.query(
			"DELETE FROM user_hashtags WHERE user_id = $1 AND hashtag_id = $2",
			[userId, hashtagId],
		);
		return (result.rowCount ?? 0) > 0;
	}
}
