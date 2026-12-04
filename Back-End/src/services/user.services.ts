/**
 * Profiles, browsing and the social graph (like, block, report, visits). Rules from the subject:
 * - a like needs a profile picture, and two likes make a connection (match + chat room);
 * - unlike or block removes the connection, which also disables the chat;
 * - blocked users vanish from browsing, cannot chat, and never cause notifications;
 * - every profile visit is recorded and notified, unless the pair is blocked.
 */
import type { PaginatedResponse } from "@generated/typescript/api";
import { type PublicUser, type Relation, toPublicUser } from "@mappers/user.mapper";
import type { User, UserUpdate } from "@models/user.entity";
import { type DiscoveryQuery, DiscoveryRepository } from "@repositories/discovery.repository";
import {
	InteractionRepository,
	type LikerRow,
	type MatchRow,
	type VisitorRow,
} from "@repositories/interaction.repository";
import { PhotoRepository } from "@repositories/photo.repository";
import { UserRepository } from "@repositories/user.repository";
import { badRequest, forbidden, notFound } from "@utils/http";
import { NotificationEmitter } from "@utils/notification-emitter";
import { createPaginatedResponse } from "@utils/pagination";
import type { Pool } from "pg";
import { pool as defaultPool } from "../database";

export interface PageRequest {
	page: number;
	limit: number;
	baseUrl: string;
	query?: Record<string, string | number>;
}

export interface LikeResult {
	liked: boolean;
	connected: boolean;
}

export class UserService {
	private users: UserRepository;
	private discovery: DiscoveryRepository;
	private interactions: InteractionRepository;
	private photos: PhotoRepository;

	constructor(pool: Pool = defaultPool) {
		this.users = new UserRepository(pool);
		this.discovery = new DiscoveryRepository(pool);
		this.interactions = new InteractionRepository(pool);
		this.photos = new PhotoRepository(pool);
	}

	async getUserById(id: string): Promise<User | null> {
		return this.users.findUserById(id);
	}

	/** Apply a validated profile update; a new email must not belong to someone else. */
	async updateProfile(id: string, update: UserUpdate): Promise<User> {
		if (update.email !== undefined) {
			const taken = await this.users.findTaken(update.email, undefined, id);
			if (taken.email) throw badRequest("Email already in use", "EMAIL_TAKEN");
		}
		const user =
			Object.keys(update).length === 0
				? await this.users.findUserById(id)
				: await this.users.updateUser(id, update);
		if (!user) throw notFound("User profile not found", "USER_NOT_FOUND");
		return user;
	}

	/**
	 * Another user's profile as seen by the viewer, with their relation. 404 when the target does
	 * not exist or blocked the viewer. Records the visit and notifies it unless the pair is
	 * blocked either way.
	 */
	async viewProfile(
		viewerId: string,
		targetId: string,
	): Promise<PublicUser & { relation: Relation }> {
		const [profile, blockedByTarget] = await Promise.all([
			this.discovery.findProfile(viewerId, targetId),
			this.interactions.hasBlocked(targetId, viewerId),
		]);
		if (!profile || blockedByTarget) throw notFound("User not found", "USER_NOT_FOUND");

		if (
			viewerId !== targetId &&
			!(await this.interactions.isBlockedEitherWay(viewerId, targetId))
		) {
			await this.interactions.recordView(viewerId, targetId);
			await NotificationEmitter.profileView(targetId, viewerId);
		}
		const relation = await this.interactions.relation(viewerId, targetId);
		// The view just recorded is part of the counters: re-read them.
		const fresh = (await this.discovery.findProfile(viewerId, targetId)) ?? profile;
		return { ...toPublicUser(fresh), relation };
	}

	async browse(query: DiscoveryQuery, page: PageRequest): Promise<PaginatedResponse<PublicUser>> {
		const { users, total } = await this.discovery.find(query);
		return createPaginatedResponse(
			users.map(toPublicUser),
			total,
			query.page,
			query.limit,
			page.baseUrl,
			page.query,
		);
	}

	/** The target must exist (activated) and not be the caller. */
	private async requireOtherUser(userId: string, targetId: string): Promise<void> {
		if (userId === targetId) throw badRequest("You cannot do this to yourself", "SELF_ACTION");
		if (!(await this.interactions.userExists(targetId))) {
			throw notFound("User not found", "USER_NOT_FOUND");
		}
	}

	async like(likerId: string, likedId: string): Promise<LikeResult> {
		await this.requireOtherUser(likerId, likedId);
		if (!(await this.photos.userHasMainPhoto(likerId))) {
			throw forbidden("Add a profile picture before liking someone", "NO_PROFILE_PICTURE");
		}
		if (await this.interactions.isBlockedEitherWay(likerId, likedId)) {
			throw forbidden("You cannot interact with this user", "BLOCKED");
		}

		const outcome = await this.interactions.like(likerId, likedId);
		if (outcome.newMatch) {
			await NotificationEmitter.match(likedId, likerId, outcome.chatRoomId);
			await NotificationEmitter.match(likerId, likedId, outcome.chatRoomId);
		} else if (outcome.created) {
			await NotificationEmitter.like(likedId, likerId);
		}
		return { liked: true, connected: outcome.connected };
	}

	async unlike(likerId: string, likedId: string): Promise<LikeResult> {
		await this.requireOtherUser(likerId, likedId);
		const { wasMatched } = await this.interactions.unlike(likerId, likedId);
		if (wasMatched) await NotificationEmitter.unlike(likedId, likerId);
		return { liked: false, connected: false };
	}

	/** Swipe left: hide `passedId` from the caller's suggestions. Nobody is notified. */
	async pass(passerId: string, passedId: string): Promise<{ passed: boolean }> {
		await this.requireOtherUser(passerId, passedId);
		await this.interactions.pass(passerId, passedId);
		return { passed: true };
	}

	async unpass(passerId: string, passedId: string): Promise<{ passed: boolean }> {
		await this.requireOtherUser(passerId, passedId);
		await this.interactions.unpass(passerId, passedId);
		return { passed: false };
	}

	async block(blockerId: string, blockedId: string): Promise<{ blocked: boolean }> {
		await this.requireOtherUser(blockerId, blockedId);
		await this.interactions.block(blockerId, blockedId);
		return { blocked: true };
	}

	async unblock(blockerId: string, blockedId: string): Promise<{ blocked: boolean }> {
		await this.requireOtherUser(blockerId, blockedId);
		await this.interactions.unblock(blockerId, blockedId);
		return { blocked: false };
	}

	/** Report a fake account. Returns whether this is a new report (201) or a repeat (200). */
	async report(reporterId: string, reportedId: string, reason: string | null): Promise<boolean> {
		await this.requireOtherUser(reporterId, reportedId);
		return this.interactions.report(reporterId, reportedId, reason);
	}

	async visitors(userId: string, page: PageRequest): Promise<PaginatedResponse<VisitorRow>> {
		const { rows, total } = await this.interactions.visitors(
			userId,
			page.limit,
			(page.page - 1) * page.limit,
		);
		return createPaginatedResponse(rows, total, page.page, page.limit, page.baseUrl);
	}

	async likers(userId: string, page: PageRequest): Promise<PaginatedResponse<LikerRow>> {
		const { rows, total } = await this.interactions.likers(
			userId,
			page.limit,
			(page.page - 1) * page.limit,
		);
		return createPaginatedResponse(rows, total, page.page, page.limit, page.baseUrl);
	}

	async matches(userId: string, page: PageRequest): Promise<PaginatedResponse<MatchRow>> {
		const { rows, total } = await this.interactions.matches(
			userId,
			page.limit,
			(page.page - 1) * page.limit,
		);
		return createPaginatedResponse(rows, total, page.page, page.limit, page.baseUrl);
	}
}
