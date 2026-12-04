/**
 * Shapes of the Matcha API that the generated OpenAPI types do not describe (yet).
 * They follow the API contract for the "finish mandatory" work.
 */
import type { components } from "./api";

export type Photo = components["schemas"]["Photo"];
export type ChatMessage = components["schemas"]["ChatMessage"];
export type PaginationMeta = components["schemas"]["PaginationMeta"];

export type Gender = "male" | "female" | "other";
export type SexualOrientation = "heterosexual" | "homosexual" | "bisexual";

export const GENDERS: readonly { value: Gender; label: string }[] = [
	{ value: "male", label: "Man" },
	{ value: "female", label: "Woman" },
	{ value: "other", label: "Other" },
];

export const ORIENTATIONS: readonly { value: SexualOrientation; label: string }[] = [
	{ value: "heterosexual", label: "Heterosexual" },
	{ value: "homosexual", label: "Homosexual" },
	{ value: "bisexual", label: "Bisexual" },
];

export interface GeoPoint {
	latitude: number;
	longitude: number;
}

export interface Paginated<T> {
	data: T[];
	meta: PaginationMeta;
}

export interface ApiErrorBody {
	error: string;
	message: string;
	code?: string;
}

/** Any user other than the caller. Never carries email, password or tokens. */
export interface PublicUser {
	id: string;
	name: string;
	first_name: string;
	last_name: string;
	birth_date: string;
	age: number;
	bio: string | null;
	gender: Gender | null;
	sexual_orientation: SexualOrientation | null;
	location: GeoPoint | null;
	distance_km: number | null;
	fame_rating: number;
	online_status: boolean;
	last_seen: string | null;
	photos: Photo[];
	main_photo_url: string | null;
	hashtags: string[];
	common_tags: number;
	likes_received: number;
	views: number;
	matches: number;
}

/** The caller, from GET /users/profile. */
export interface SelfUser extends PublicUser {
	email: string;
	location_manual: boolean;
	has_profile_picture: boolean;
}

export interface UserSummary {
	id: string;
	name: string;
	first_name: string;
	age: number;
	main_photo_url: string | null;
	fame_rating: number;
	online_status: boolean;
	last_seen: string | null;
}

export interface Relation {
	liked_by_me: boolean;
	likes_me: boolean;
	connected: boolean;
	blocked_by_me: boolean;
	reported_by_me: boolean;
}

export type UserWithRelation = PublicUser & { relation: Relation };

export interface Hashtag {
	id: number;
	name: string;
}

export interface PassResult {
	passed: boolean;
}

export interface LikeResult {
	liked: boolean;
	connected: boolean;
}

export interface VisitorEntry {
	user: UserSummary;
	viewed_at: string;
}

export interface LikerEntry {
	user: UserSummary;
	liked_at: string;
	connected: boolean;
}

export interface MatchEntry {
	user: UserSummary;
	matched_at: string;
	chat_room_id: string;
}

export type NotificationType =
	| "LIKE"
	| "PROFILE_VIEW"
	| "MATCH"
	| "UNLIKE"
	| "MESSAGE"
	| "DATE_PROPOSED"
	| "DATE_ACCEPTED"
	| "DATE_DECLINED"
	| "DATE_CANCELLED";

export interface NotificationActor {
	id: string;
	name: string;
	main_photo_url: string | null;
}

export interface AppNotification {
	id: string;
	user_id: string;
	actor_id: string | null;
	actor: NotificationActor | null;
	type: NotificationType;
	read_at: string | null;
	created_at: string;
	metadata: Record<string, unknown> | null;
}

/** The other participant, as GET /chat/user describes them. */
export interface ChatParticipant {
	id: string;
	first_name: string;
	last_name: string;
	online_status: boolean;
	main_photo: Photo | null;
}

export interface ChatRoom {
	id: string;
	small_user1: ChatParticipant;
	small_user2: ChatParticipant;
	created_at: string;
}
