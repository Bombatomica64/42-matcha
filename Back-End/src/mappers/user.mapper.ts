/**
 * DB user -> API shapes. Private fields are stripped here:
 * - toPublicUser: any user other than the caller. Never email, password or tokens.
 * - toSelfUser: the caller's own profile, adds email, location_manual, has_profile_picture.
 */
import type { components } from "@generated/typescript/api";
import type { Photo } from "@models/photo.entity";
import type { GeoJsonPoint, LatLng, User, UserUpdate } from "@models/user.entity";

type ApiUser = components["schemas"]["User"];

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
	fame_rating: number;
	online_status: boolean;
	last_seen: string;
	photos: Photo[];
	main_photo_url: string | null;
	hashtags: string[];
	likes_received: number;
	views: number;
	matches: number;
}

export interface SelfUser extends PublicUser {
	email: string;
	location_manual: boolean;
	has_profile_picture: boolean;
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

export function toPublicUser(user: User): PublicUser {
	const photos = user.photos ?? [];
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
		fame_rating: Number(user.fame_rating),
		online_status: user.online_status,
		last_seen: new Date(user.last_seen).toISOString(),
		photos,
		main_photo_url: mainPhotoUrl(photos),
		hashtags: user.hashtags ?? [],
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

/** Validated profile input (API names) -> columns to write. */
export function apiUserToDbUser(apiData: Partial<ApiUser>): UserUpdate {
	const dbData: UserUpdate = {};
	if (apiData.name !== undefined) dbData.username = apiData.name;
	if (apiData.email !== undefined) dbData.email = apiData.email;
	if (apiData.birth_date !== undefined) dbData.birth_date = new Date(apiData.birth_date);
	if (apiData.bio !== undefined) dbData.bio = apiData.bio;
	if (apiData.first_name !== undefined) dbData.first_name = apiData.first_name;
	if (apiData.last_name !== undefined) dbData.last_name = apiData.last_name;
	if (apiData.gender !== undefined) dbData.gender = apiData.gender;
	if (apiData.sexual_orientation !== undefined) {
		// The DB has no 'other': an unset preference counts as bisexual.
		dbData.sexual_orientation =
			apiData.sexual_orientation === "other" ? "bisexual" : apiData.sexual_orientation;
	}
	const { latitude, longitude } = apiData.location ?? {};
	if (latitude !== undefined && longitude !== undefined) {
		const point: GeoJsonPoint = { type: "Point", coordinates: [longitude, latitude] };
		dbData.location = point;
		dbData.location_manual = true;
	}
	return dbData;
}
