import type { components, PaginatedResponse } from "@generated/typescript/api";
import { HashtagRepository, type TagRef } from "@repositories/hashtag.repository";
import { badRequest } from "@utils/http";
import { pool } from "../database";

type Hashtag = components["schemas"]["Hashtag"];
type PaginationRequest = components["schemas"]["PaginationQuery"];

export const TAG_NAME = /^[a-z0-9_]{1,30}$/;
export const TAG_SEARCH_LIMIT = 10;

/** "#Travel " -> "travel"; anything that is not [a-z0-9_]{1,30} afterwards is a 400. */
export function normalizeTagName(raw: unknown): string {
	if (typeof raw !== "string") throw badRequest("'name' is required", "INVALID_TAG");
	const name = raw.trim().replace(/^#/, "").toLowerCase();
	if (!TAG_NAME.test(name)) {
		throw badRequest(
			"Tag names are 1-30 characters: lower-case letters, digits and _",
			"INVALID_TAG",
		);
	}
	return name;
}

export class HashtagService {
	private hashtagRepository = new HashtagRepository(pool);

	async listAll(
		pagination: PaginationRequest,
		baseUrl: string,
	): Promise<PaginatedResponse<Hashtag>> {
		return this.hashtagRepository.listPaginated(pagination, baseUrl);
	}

	/** Up to 10 tags starting with `prefix` (a leading # is ignored). */
	async search(prefix: string): Promise<TagRef[]> {
		const cleaned = prefix.trim().replace(/^#/, "").toLowerCase().slice(0, 30);
		return this.hashtagRepository.searchByPrefix(cleaned, TAG_SEARCH_LIMIT);
	}

	async mine(userId: string): Promise<TagRef[]> {
		return this.hashtagRepository.findByUserId(userId);
	}

	async createAndAttach(userId: string, rawName: unknown): Promise<TagRef> {
		return this.hashtagRepository.createAndAttach(userId, normalizeTagName(rawName));
	}

	async attach(userId: string, hashtagId: number): Promise<TagRef | null> {
		return this.hashtagRepository.attach(userId, hashtagId);
	}

	async detach(userId: string, hashtagId: number): Promise<boolean> {
		return this.hashtagRepository.detach(userId, hashtagId);
	}
}
