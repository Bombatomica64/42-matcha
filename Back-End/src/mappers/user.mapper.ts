/**
 * DB user -> API shapes. Private fields are stripped here:
 * - toPublicUser: any user other than the caller. Never email, password or tokens.
 * - toSelfUser: the caller's own profile, adds email, location_manual, has_profile_picture.
 */
import type { Photo } from "@models/photo.entity";
import type { LatLng, User } from "@models/user.entity";

export interface PublicUser {
	id: string;
	name: string;
	first_name: string | null;
	last_name: string | null;
	birth_date: string | null;
	age: number | null;
	bio: string | null;
	gender: User["gender"];
	sexual_orientation: User["sexual_orientation"];
	location: LatLng | null;
	/** From the caller (or the search origin); null when either position is unknown. */
	distance_km: number | null;
	fame_rating: number;
	online_status: boolean;
	last_seen: string;
	photos: Photo[];
	main_photo_url: string | null;
	hashtags: string[];
	/** Tags shared with the caller. */
	common_tags: number;
	likes_received: number;
	views: number;
	matches: number;
}

export interface SelfUser extends PublicUser {
	email: string;
	location_manual: boolean;
	has_profile_picture: boolean;
}

/** Per-viewer values computed in SQL next to a user row. */
export interface ViewerMetrics {
	distance_km: number | null;
	common_tags: number;
}

/** On another user's profile: what the caller and that user are to each other. */
export interface Relation {
	liked_by_me: boolean;
	likes_me: boolean;
	connected: boolean;
	blocked_by_me: boolean;
	reported_by_me: boolean;
}

/** Compact user for visitor/liker/match lists (built in SQL, see USER_SUMMARY_JSON). */
export interface UserSummary {
	id: string;
	name: string;
	first_name: string | null;
	age: number | null;
	main_photo_url: string | null;
	fame_rating: number;
	online_status: boolean;
	last_seen: string;
}

function toIsoDate(value: Date | string | null): string | null {
	if (value === null) return null;
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	// birth_date is a DATE: keep the calendar day regardless of the server's timezone.
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function ageFromBirthDate(birthDate: Date | string | null, now = new Date()): number | null {
	if (birthDate === null) return null;
	const date = birthDate instanceof Date ? birthDate : new Date(birthDate);
	if (Number.isNaN(date.getTime())) return null;
	let age = now.getFullYear() - date.getFullYear();
	const beforeBirthday =
		now.getMonth() < date.getMonth() ||
		(now.getMonth() === date.getMonth() && now.getDate() < date.getDate());
	if (beforeBirthday) age -= 1;
	return age;
}

export function mainPhotoUrl(photos: Photo[]): string | null {
	return photos.find((photo) => photo.is_main)?.image_url ?? null;
}

export function toPublicUser(user: User & Partial<ViewerMetrics>): PublicUser {
	const photos = user.photos ?? [];
	const distance = user.distance_km ?? null;
	return {
		id: user.id,
		name: user.username,
		first_name: user.first_name,
		last_name: user.last_name,
		birth_date: toIsoDate(user.birth_date),
		age: ageFromBirthDate(user.birth_date),
		bio: user.bio,
		gender: user.gender,
		sexual_orientation: user.sexual_orientation,
		location: user.location,
		distance_km: distance === null ? null : Math.round(Number(distance) * 10) / 10,
		fame_rating: Number(user.fame_rating),
		online_status: user.online_status,
		last_seen: new Date(user.last_seen).toISOString(),
		photos,
		main_photo_url: mainPhotoUrl(photos),
		hashtags: user.hashtags ?? [],
		common_tags: user.common_tags ?? 0,
		likes_received: user.likes_received_count,
		views: user.views_count,
		matches: user.matches_count,
	};
}

export function toSelfUser(user: User): SelfUser {
	const publicUser = toPublicUser(user);
	return {
		...publicUser,
		email: user.email,
		location_manual: user.location_manual,
		has_profile_picture: publicUser.main_photo_url !== null,
	};
}
