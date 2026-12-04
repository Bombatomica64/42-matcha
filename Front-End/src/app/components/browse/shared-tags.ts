import type { Photo, PublicUser } from "../../../types/matcha";

export interface TagBadge {
	name: string;
	shared: boolean;
}

export type FameMark = "full" | "half" | "empty";

type PhotoLike = Pick<Photo, "image_url" | "is_main" | "display_order">;

/**
 * Orders a profile's tags so interests shared with the signed-in user come first,
 * preserving the original order within each group.
 */
export function orderTagsByShared(
	tags: readonly string[],
	myTags: readonly string[] | null | undefined,
): TagBadge[] {
	if (!tags.length) return [];
	const mine = new Set((myTags ?? []).map((t) => t.toLowerCase()));
	const shared: TagBadge[] = [];
	const other: TagBadge[] = [];
	for (const name of tags) {
		if (mine.has(name.toLowerCase())) shared.push({ name, shared: true });
		else other.push({ name, shared: false });
	}
	return [...shared, ...other];
}

/**
 * Ordered, deduplicated photo URLs for a user, starting with their main profile picture
 * so swipe cards and galleries always open on the portrait they chose.
 */
export function userPhotos(
	user: { photos?: readonly PhotoLike[]; main_photo_url: PublicUser["main_photo_url"] },
	toUrl: (path: string | null | undefined) => string | null,
): string[] {
	const list = [...(user.photos ?? [])].sort((a, b) => {
		if (a.is_main !== b.is_main) return a.is_main ? -1 : 1;
		return a.display_order - b.display_order;
	});
	const urls: string[] = [];
	const seen = new Set<string>();
	const push = (path: string | null | undefined): void => {
		const url = toUrl(path);
		if (url && !seen.has(url)) {
			seen.add(url);
			urls.push(url);
		}
	};
	push(user.main_photo_url);
	for (const photo of list) push(photo.image_url);
	return urls;
}

/** Five marks representing a 0–5 fame rating in half-step increments. */
export function fameMarks(rating: number): readonly FameMark[] {
	const clamped = Math.max(0, Math.min(5, Number.isFinite(rating) ? rating : 0));
	const rounded = Math.round(clamped * 2) / 2;
	return Array.from({ length: 5 }, (_, i) => {
		if (rounded >= i + 1) return "full";
		if (rounded >= i + 0.5) return "half";
		return "empty";
	});
}
