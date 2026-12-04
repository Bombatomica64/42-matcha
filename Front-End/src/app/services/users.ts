import { Injectable, inject } from "@angular/core";
import type {
	LikeResult,
	PassResult,
	LikerEntry,
	MatchEntry,
	Paginated,
	PublicUser,
	UserWithRelation,
	VisitorEntry,
} from "../../types/matcha";
import { Api, type Query } from "./api";

/** Other users: browsing, search, profiles and the actions on them. */
@Injectable({ providedIn: "root" })
export class UsersService {
	private readonly api = inject(Api);

	discover(query: Query): Promise<Paginated<PublicUser>> {
		return this.api.get<Paginated<PublicUser>>("/users/discover", query);
	}

	search(query: Query): Promise<Paginated<PublicUser>> {
		return this.api.get<Paginated<PublicUser>>("/users/search", query);
	}

	/** Also records a profile view for the target. */
	async get(id: string): Promise<UserWithRelation> {
		const { user } = await this.api.get<{ user: UserWithRelation }>(`/users/${encodeURIComponent(id)}`);
		return user;
	}

	like(id: string): Promise<LikeResult> {
		return this.api.post<LikeResult>(`/users/${encodeURIComponent(id)}/like`);
	}

	unlike(id: string): Promise<LikeResult> {
		return this.api.delete<LikeResult>(`/users/${encodeURIComponent(id)}/like`);
	}

	/** Swipe left: hidden from discover until `unpass`. */
	pass(id: string): Promise<PassResult> {
		return this.api.post<PassResult>(`/users/${encodeURIComponent(id)}/pass`);
	}

	unpass(id: string): Promise<PassResult> {
		return this.api.delete<PassResult>(`/users/${encodeURIComponent(id)}/pass`);
	}

	block(id: string): Promise<unknown> {
		return this.api.post(`/users/${encodeURIComponent(id)}/block`);
	}

	unblock(id: string): Promise<unknown> {
		return this.api.delete(`/users/${encodeURIComponent(id)}/block`);
	}

	report(id: string, reason: string): Promise<{ reported: boolean }> {
		return this.api.post<{ reported: boolean }>(`/users/${encodeURIComponent(id)}/report`, reason ? { reason } : {});
	}

	visitors(page: number, limit = 20): Promise<Paginated<VisitorEntry>> {
		return this.api.get<Paginated<VisitorEntry>>("/users/me/visitors", { page, limit });
	}

	likers(page: number, limit = 20): Promise<Paginated<LikerEntry>> {
		return this.api.get<Paginated<LikerEntry>>("/users/me/likers", { page, limit });
	}

	matches(page: number, limit = 20): Promise<Paginated<MatchEntry>> {
		return this.api.get<Paginated<MatchEntry>>("/users/me/matches", { page, limit });
	}
}
