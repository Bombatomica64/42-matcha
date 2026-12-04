/**
 * Talks to the API directly to set up state fast: real users (register + the Mailpit link),
 * photos, tags, likes, matches, blocks. The browser then only does what the test is about.
 */
import { randomBytes, randomInt } from "node:crypto";
import { type APIRequestContext, type APIResponse, expect, request } from "@playwright/test";
import { urls } from "./env.ts";
import { type FilePayload, photoFile } from "./images.ts";
import { Mailpit } from "./mailpit.ts";

export type Gender = "male" | "female" | "other";
export type Orientation = "heterosexual" | "homosexual" | "bisexual";

export interface GeoPoint {
	latitude: number;
	longitude: number;
}

export interface NewUserOptions {
	gender?: Gender;
	orientation?: Orientation;
	birthDate?: string;
	bio?: string;
	tags?: string[];
	/** Upload a profile picture (needed to like someone). */
	photo?: boolean;
	location?: GeoPoint;
}

export interface TestUser {
	id: string;
	username: string;
	email: string;
	password: string;
	firstName: string;
	lastName: string;
	token: string;
}

/** Credentials for a user that is registered but not created through the API yet. */
export interface UserDraft {
	username: string;
	email: string;
	password: string;
	firstName: string;
	lastName: string;
}

export interface PublicUserSummary {
	id: string;
	first_name: string;
	age: number;
	gender: Gender;
	sexual_orientation: Orientation | null;
	fame_rating: number;
	distance_km: number | null;
	common_tags: number;
	hashtags: string[];
}

export interface SelfProfile {
	id: string;
	email: string;
	first_name: string;
	last_name: string;
	bio: string | null;
	gender: Gender | null;
	sexual_orientation: Orientation | null;
	location: GeoPoint | null;
	location_manual: boolean;
	fame_rating: number;
	hashtags: string[];
}

export interface Paginated<T> {
	data: T[];
	meta: { total_items: number; has_next: boolean };
}

interface LoginBody {
	token: string;
	user_id: string;
}

interface ChatRoomBody {
	id: string;
	small_user1: { id: string };
	small_user2: { id: string };
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

/** Random lower-case letters: names and usernames that never collide between tests. */
export function randomLetters(length: number): string {
	return Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join("");
}

export function draftUser(): UserDraft {
	const tag = randomLetters(10);
	const first = randomLetters(6);
	return {
		username: `e2e_${tag}`,
		email: `e2e_${tag}@matcha.test`,
		// Letters "kxqzwv": not a dictionary word, and never contains the username.
		password: `Kx${randomBytes(3).toString("hex")}9qZwv!`,
		firstName: `${first[0].toUpperCase()}${first.slice(1)}`,
		lastName: "Tester",
	};
}

async function json<T>(res: APIResponse, what: string): Promise<T> {
	if (!res.ok()) throw new Error(`${what}: HTTP ${res.status()} ${await res.text()}`);
	return (await res.json()) as T;
}

export class Api {
	private constructor(
		private readonly http: APIRequestContext,
		readonly mail: Mailpit,
	) {}

	static async create(mail: Mailpit): Promise<Api> {
		return new Api(await request.newContext({ baseURL: urls.api }), mail);
	}

	dispose(): Promise<void> {
		return this.http.dispose();
	}

	/** Raw access for tests that check status codes and headers. */
	get raw(): APIRequestContext {
		return this.http;
	}

	auth(user: TestUser): Record<string, string> {
		return { Authorization: `Bearer ${user.token}` };
	}

	async register(draft: UserDraft, options: NewUserOptions = {}): Promise<string> {
		const res = await this.http.post("/auth/register", {
			data: {
				email: draft.email,
				username: draft.username,
				first_name: draft.firstName,
				last_name: draft.lastName,
				password: draft.password,
				birth_date: options.birthDate ?? "1996-05-17",
				gender: options.gender ?? "male",
				sexual_orientation: options.orientation ?? "bisexual",
				bio: options.bio ?? "Here for the e2e tests.",
				location: options.location
					? { lat: options.location.latitude, lng: options.location.longitude }
					: {},
				location_manual: options.location ? true : undefined,
			},
		});
		const body = await json<{ user_id: string }>(res, "register");
		return body.user_id;
	}

	/** Opens the verification link from Mailpit (through the API, not the browser). */
	async verify(email: string): Promise<void> {
		const mail = await this.mail.waitFor(email, "Verify your Matcha account");
		const link = new URL(Mailpit.link(mail, "/auth/verifyEmail"));
		const token = link.searchParams.get("token");
		if (!token) throw new Error(`No token in ${link.href}`);
		const res = await this.http.get("/auth/verifyEmail", { params: { token } });
		expect(res.ok(), `verify ${email}`).toBe(true);
	}

	async login(login: string, password: string): Promise<LoginBody> {
		const res = await this.http.post("/auth/login", {
			data: { email_or_username: login, password },
		});
		return json<LoginBody>(res, `login ${login}`);
	}

	/** A verified, logged-in user with a complete profile. */
	async createUser(options: NewUserOptions = {}): Promise<TestUser> {
		const draft = draftUser();
		await this.register(draft, options);
		await this.verify(draft.email);
		const { token, user_id } = await this.login(draft.username, draft.password);
		const user: TestUser = { ...draft, id: user_id, token };
		for (const tag of options.tags ?? []) await this.addTag(user, tag);
		if (options.photo) await this.uploadPhoto(user);
		return user;
	}

	async addTag(user: TestUser, name: string): Promise<void> {
		const res = await this.http.post("/hashtags", { headers: this.auth(user), data: { name } });
		expect(res.ok(), `add tag ${name}`).toBe(true);
	}

	uploadPhotoRaw(user: TestUser, file: FilePayload = photoFile()): Promise<APIResponse> {
		return this.http.post("/photos", { headers: this.auth(user), multipart: { photo: file } });
	}

	async uploadPhoto(user: TestUser, file: FilePayload = photoFile()): Promise<void> {
		const res = await this.uploadPhotoRaw(user, file);
		expect(res.status(), `upload photo: ${await res.text()}`).toBe(201);
	}

	async patchProfile(user: TestUser, patch: Record<string, unknown>): Promise<void> {
		const res = await this.http.patch("/users/profile", { headers: this.auth(user), data: patch });
		expect(res.ok(), `patch profile: ${await res.text()}`).toBe(true);
	}

	async profile(user: TestUser): Promise<SelfProfile> {
		const res = await this.http.get("/users/profile", { headers: this.auth(user) });
		return (await json<{ user: SelfProfile }>(res, "profile")).user;
	}

	/** GET /users/:id as `viewer`: records a visit. */
	async view(viewer: TestUser, target: TestUser): Promise<void> {
		const res = await this.http.get(`/users/${target.id}`, { headers: this.auth(viewer) });
		expect(res.ok(), "view profile").toBe(true);
	}

	async like(liker: TestUser, target: TestUser): Promise<{ liked: boolean; connected: boolean }> {
		const res = await this.http.post(`/users/${target.id}/like`, { headers: this.auth(liker) });
		return json(res, "like");
	}

	async unlike(liker: TestUser, target: TestUser): Promise<void> {
		const res = await this.http.delete(`/users/${target.id}/like`, { headers: this.auth(liker) });
		expect(res.ok(), "unlike").toBe(true);
	}

	async block(blocker: TestUser, target: TestUser): Promise<void> {
		const res = await this.http.post(`/users/${target.id}/block`, { headers: this.auth(blocker) });
		expect(res.ok(), "block").toBe(true);
	}

	/** Two users with photos who like each other; returns their chat room id. */
	async match(a: TestUser, b: TestUser): Promise<string> {
		await this.like(a, b);
		const second = await this.like(b, a);
		expect(second.connected, "the second like connects them").toBe(true);
		return this.chatRoomWith(a, b);
	}

	async chatRoomWith(a: TestUser, b: TestUser): Promise<string> {
		let roomId: string | undefined;
		await expect
			.poll(async () => {
				const res = await this.http.get("/chat/user", { headers: this.auth(a) });
				const rooms = await json<ChatRoomBody[]>(res, "chat rooms");
				roomId = rooms.find((r) => r.small_user1.id === b.id || r.small_user2.id === b.id)?.id;
				return roomId;
			})
			.toBeTruthy();
		return roomId as string;
	}

	async sendMessage(from: TestUser, roomId: string, content: string): Promise<void> {
		const res = await this.http.post(`/chat/${roomId}/messages`, {
			headers: this.auth(from),
			data: { content },
		});
		expect(res.ok(), `send message: ${await res.text()}`).toBe(true);
	}

	async discover(
		user: TestUser,
		query: Record<string, string | number> = {},
	): Promise<Paginated<PublicUserSummary>> {
		const res = await this.http.get("/users/discover", {
			headers: this.auth(user),
			params: { limit: 100, ...query },
		});
		return json(res, "discover");
	}

	async search(
		user: TestUser,
		query: Record<string, string | number> = {},
	): Promise<Paginated<PublicUserSummary>> {
		const res = await this.http.get("/users/search", {
			headers: this.auth(user),
			params: { limit: 100, ...query },
		});
		return json(res, "search");
	}

	async proposeDate(from: TestUser, to: TestUser, place: string): Promise<void> {
		const startsAt = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
		const res = await this.http.post("/dates", {
			headers: this.auth(from),
			data: { userId: to.id, startsAt, place },
		});
		expect(res.status(), `propose date: ${await res.text()}`).toBe(201);
	}
}
