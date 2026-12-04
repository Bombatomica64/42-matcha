import { computed, Injectable, inject, signal } from "@angular/core";
import type { components } from "../../types/api";
import type { Gender, GeoPoint, Hashtag, Photo, SelfUser, SexualOrientation } from "../../types/matcha";
import { Api } from "./api";

type PhotoListResponse = components["schemas"]["PhotoListResponse"];
type PhotoResponse = components["schemas"]["PhotoResponse"];

export const MAX_PHOTOS = 5;

export interface ProfilePatch {
	first_name?: string;
	last_name?: string;
	email?: string;
	bio?: string;
	gender?: Gender;
	sexual_orientation?: SexualOrientation;
	birth_date?: string;
	location?: GeoPoint;
}

/** The signed-in user's own profile, photos and tags. */
@Injectable({ providedIn: "root" })
export class ProfileService {
	private readonly api = inject(Api);

	private readonly self = signal<SelfUser | null>(null);
	private readonly photoList = signal<Photo[]>([]);

	readonly profile = this.self.asReadonly();
	readonly photos = this.photoList.asReadonly();
	readonly hasProfilePicture = computed(
		() => this.self()?.has_profile_picture ?? this.photoList().some((p) => p.is_main),
	);

	/** Things still missing before the profile is complete. */
	readonly missing = computed(() => {
		const me = this.self();
		if (!me) return [];
		const todo: string[] = [];
		if (!this.hasProfilePicture()) todo.push("a profile picture (you cannot like anyone without one)");
		if (!me.gender) todo.push("your gender");
		if (!me.sexual_orientation) todo.push("your sexual preference");
		if (!me.bio?.trim()) todo.push("a short biography");
		if (!me.hashtags.length) todo.push("a few interest tags");
		if (!me.location) todo.push("your location");
		return todo;
	});

	async load(): Promise<SelfUser> {
		const res = await this.api.get<SelfUser | { user: SelfUser }>("/users/profile");
		const me = "user" in res ? res.user : res;
		this.self.set({ ...me, hashtags: me.hashtags ?? [], photos: me.photos ?? [] });
		return me;
	}

	async update(patch: ProfilePatch): Promise<void> {
		await this.api.patch("/users/profile", patch);
		await this.load();
	}

	clear(): void {
		this.self.set(null);
		this.photoList.set([]);
	}

	// Photos

	async loadPhotos(): Promise<void> {
		const res = await this.api.get<PhotoListResponse>("/photos");
		this.photoList.set([...res.photos].sort((a, b) => a.display_order - b.display_order));
	}

	async uploadPhoto(file: File): Promise<void> {
		const body = new FormData();
		body.append("photo", file);
		await this.api.post<PhotoResponse>("/photos", body);
		await this.refreshPhotos();
	}

	async deletePhoto(id: string): Promise<void> {
		await this.api.delete(`/photos/${id}`);
		await this.refreshPhotos();
	}

	async setMainPhoto(id: string): Promise<void> {
		await this.api.post(`/photos/${id}/main`);
		await this.refreshPhotos();
	}

	async reorderPhotos(ordered: Photo[]): Promise<void> {
		this.photoList.set(ordered);
		await this.api.put("/photos/order", { photoIds: ordered.map((p) => p.id) });
	}

	private async refreshPhotos(): Promise<void> {
		await Promise.all([this.loadPhotos(), this.load()]);
	}

	// Tags

	async searchTags(prefix: string): Promise<Hashtag[]> {
		const res = await this.api.get<Hashtag[] | null>("/hashtags/search", { q: prefix });
		return res ?? [];
	}

	async addTag(name: string): Promise<void> {
		await this.api.post<Hashtag>("/hashtags", { name });
		await this.load();
	}

	/** The profile lists tag names only, so the id to detach is looked up by exact name. */
	async removeTag(name: string): Promise<void> {
		const matches = await this.searchTags(name);
		const tag = matches.find((t) => t.name === name);
		if (tag) await this.api.delete(`/hashtags/${tag.id}`);
		await this.load();
	}
}
