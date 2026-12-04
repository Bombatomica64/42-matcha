import type { components, PaginatedResponse } from "@generated/typescript/api";
import { BaseRepository } from "@orm/base-repository";
import type { Pool } from "pg";

type Hashtag = components["schemas"]["Hashtag"];
type PaginationRequest = components["schemas"]["PaginationQuery"];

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

	/**
	 * Find hashtags by user ID.
	 */
	async hashtagFindByUserId(userId: string): Promise<Hashtag[]> {
		const result = await this.pool.query<Hashtag>(
			`SELECT h.* FROM hashtags h
			 JOIN user_hashtags uh ON uh.hashtag_id = h.id
			 WHERE uh.user_id = $1
			 ORDER BY h.name`,
			[userId],
		);
		return result.rows;
	}

	/**
	 * Search hashtags by keyword.
	 */
	async hashtagSearchByKeyword(
		keyword: string,
		pagination: PaginationRequest,
		baseUrl: string,
	): Promise<PaginatedResponse<Hashtag>> {
		return this.searchPaginated({ name: keyword }, pagination, baseUrl, {
			textFields: ["name"],
		});
	}

	/**
	 * Add a hashtag to a user's profile.
	 */
	async hashtagAddToUser(userId: string, hashtagId: number): Promise<Hashtag> {
		// First, check if the hashtag exists
		const hashtag = await this.findById(hashtagId.toString());
		if (!hashtag) {
			throw new Error("Hashtag not found");
		}

		// Create the relationship
		await this.pool.query(
			`INSERT INTO user_hashtags (user_id, hashtag_id) VALUES ($1, $2)
			 ON CONFLICT (user_id, hashtag_id) DO NOTHING`,
			[userId, hashtagId],
		);

		// Return the hashtag data
		return hashtag;
	}

	/**
	 * Remove a hashtag from a user's profile.
	 */
	async hashtagRemoveFromUser(userId: string, hashtagId: number): Promise<boolean> {
		const result = await this.pool.query(
			"DELETE FROM user_hashtags WHERE user_id = $1 AND hashtag_id = $2",
			[userId, hashtagId],
		);
		return (result.rowCount ?? 0) > 0;
	}
}
