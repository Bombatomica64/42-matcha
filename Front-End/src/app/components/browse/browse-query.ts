import type { Query } from "../../services/api";
import { normaliseTag, TAG_PATTERN } from "../forms/rules";

export type SortKey = "score" | "age" | "distance" | "fame" | "tags";
export type SortOrder = "asc" | "desc";

export const SORTS: readonly { value: SortKey; label: string }[] = [
	{ value: "score", label: "Best match" },
	{ value: "distance", label: "Distance" },
	{ value: "age", label: "Age" },
	{ value: "fame", label: "Fame" },
	{ value: "tags", label: "Common tags" },
];

/** The API's default direction for each sort: distance and age ascend, the rest descend. */
export const DEFAULT_ORDER: Record<SortKey, SortOrder> = {
	score: "desc",
	distance: "asc",
	age: "asc",
	fame: "desc",
	tags: "desc",
};

/** Sort, filters and (for search) the location criterion, as edited in the form. */
export interface BrowseCriteria {
	sort: SortKey;
	order: SortOrder;
	ageMin: number | null;
	ageMax: number | null;
	maxDistance: number | null;
	minFame: number | null;
	maxFame: number | null;
	minCommonTags: number | null;
	/** Free text: "#vegan, geek". */
	tags: string;
	lat: number | null;
	lng: number | null;
	radius: number | null;
}

export const EMPTY_CRITERIA: BrowseCriteria = {
	sort: "score",
	order: "desc",
	ageMin: null,
	ageMax: null,
	maxDistance: null,
	minFame: null,
	maxFame: null,
	minCommonTags: null,
	tags: "",
	lat: null,
	lng: null,
	radius: null,
};

/** Tag names from free text, normalised, valid and without duplicates. */
export function parseTags(text: string): string[] {
	const names = text
		.split(/[\s,]+/)
		.map(normaliseTag)
		.filter((t) => TAG_PATTERN.test(t));
	return [...new Set(names)];
}

/** Query parameters for GET /users/discover and /users/search. Empty criteria are left out. */
export function buildBrowseQuery(c: BrowseCriteria, page: number, limit: number): Query {
	const query: Query = { page, limit, sort: c.sort };
	if (c.order !== DEFAULT_ORDER[c.sort]) query["order"] = c.order;
	const numbers: [keyof BrowseCriteria & keyof Query, number | null][] = [
		["ageMin", c.ageMin],
		["ageMax", c.ageMax],
		["maxDistance", c.maxDistance],
		["minFame", c.minFame],
		["maxFame", c.maxFame],
		["minCommonTags", c.minCommonTags],
	];
	for (const [key, value] of numbers) {
		if (value !== null && Number.isFinite(value)) query[key] = value;
	}
	const tags = parseTags(c.tags);
	if (tags.length) query["tags"] = tags;
	if (c.lat !== null && c.lng !== null) {
		query["lat"] = c.lat;
		query["lng"] = c.lng;
		if (c.radius !== null && c.radius > 0) query["radius"] = c.radius;
	}
	return query;
}

/** A range problem (min above max), or null. */
export function rangeProblem(min: number | null, max: number | null, what: string): string | null {
	if (min !== null && max !== null && min > max) return `The minimum ${what} is above the maximum.`;
	return null;
}
