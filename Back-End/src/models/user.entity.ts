import type { Photo } from "./photo.entity";

export type Gender = "male" | "female" | "other";
export type SexualOrientation = "heterosexual" | "homosexual" | "bisexual";
export type AuthProviderKind = "local" | "google" | "university";

/** A position as the API exposes it. */
export interface LatLng {
	latitude: number;
	longitude: number;
}

/** GeoJSON Point, [longitude, latitude]: what we write into `users.location`. */
export interface GeoJsonPoint {
	type: "Point";
	coordinates: [number, number];
}

/** Columns of `users` that are safe to load for business logic. No password, no tokens. */
export interface UserRow {
	id: string;
	username: string;
	email: string;
	birth_date: Date | null;
	bio: string | null;
	first_name: string | null;
	last_name: string | null;
	activated: boolean;
	profile_complete: boolean;
	gender: Gender | null;
	sexual_orientation: SexualOrientation | null;
	location: LatLng | null;
	location_manual: boolean;
	fame_rating: number;
	last_seen: Date;
	online_status: boolean;
	email_verified_at: Date | null;
	likes_received_count: number;
	likes_given_count: number;
	views_count: number;
	matches_count: number;
	created_at: Date;
	updated_at: Date;
	google_id: string | null;
	university_id: string | null;
	auth_provider: AuthProviderKind | null;
}

/** A user with its photos (ordered, API shape) and hashtag names. */
export interface User extends UserRow {
	hashtags: string[];
	photos: Photo[];
}

/** Secret columns: only the auth service reads these, through dedicated queries. */
export interface UserSecrets {
	password: string;
	email_verification_token: string | null;
	password_reset_token: string | null;
	password_reset_expires_at: Date | null;
}

/**
 * Raw `SELECT *` row, as the generic repository methods see it. `location` is PostGIS'
 * hex-encoded value there, so code that needs coordinates uses the dedicated queries instead.
 */
export type UserRecord = Omit<UserRow, "location"> & UserSecrets & { location: string | null };

/** What may be written through UserRepository.updateUser(). */
export type UserUpdate = Partial<
	Omit<UserRecord, "id" | "created_at" | "updated_at" | "location"> & {
		location: GeoJsonPoint | null;
	}
>;

/** The row the login flow needs. */
export interface UserCredentials {
	id: string;
	username: string;
	password: string;
	activated: boolean;
	has_location: boolean;
}

export type RegisterUserData = {
	username: string;
	email: string;
	password?: string; // Optional for OAuth users
	first_name: string;
	last_name: string;
	birth_date: Date;
	bio?: string;
	gender: Gender;
	sexual_orientation: SexualOrientation | "other";
	location?: GeoJsonPoint;
	location_manual?: boolean;
	google_id?: string;
	university_id?: string;
	auth_provider?: AuthProviderKind;
};
