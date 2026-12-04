import { computed, Injectable, inject, signal } from "@angular/core";
import type { Socket } from "socket.io-client";
import type { AppNotification, Paginated } from "../../types/matcha";
import { Api } from "./api";
import { SocketService } from "./socketio";
import { type ToastKind, ToastService } from "./toast";

interface UnreadCount {
	unread: number;
}

/** Text shown for a notification, with the actor's name. */
export function describeNotification(n: AppNotification): string {
	const who = n.actor?.name ?? "Someone";
	switch (n.type) {
		case "LIKE":
			return `${who} liked you`;
		case "PROFILE_VIEW":
			return `${who} viewed your profile`;
		case "MATCH":
			return `You and ${who} are connected`;
		case "UNLIKE":
			return `${who} unliked you`;
		case "MESSAGE":
			return `${who} sent you a message`;
		case "DATE_PROPOSED":
			return `${who} invited you on a date`;
		case "DATE_ACCEPTED":
			return `${who} accepted your date`;
		case "DATE_DECLINED":
			return `${who} declined your date`;
		case "DATE_CANCELLED":
			return `${who} cancelled your date`;
	}
}

/** Where a notification leads: the chat for a message, the actor's profile otherwise. */
export function notificationLink(n: AppNotification): string {
	if (n.type === "MESSAGE") {
		const room = n.metadata?.["chat_room_id"];
		return typeof room === "string" ? `/chat/${room}` : "/chat";
	}
	if (n.type.startsWith("DATE_")) return "/dates";
	return n.actor_id ? `/users/${n.actor_id}` : "/notifications";
}

/**
 * Notifications for the signed-in user: the latest ones for the bell, the unread ones for the
 * counters, and live updates from the socket.
 */
@Injectable({ providedIn: "root" })
export class NotificationService {
	private readonly api = inject(Api);
	private readonly sockets = inject(SocketService);
	private readonly toasts = inject(ToastService);

	private readonly recentList = signal<AppNotification[]>([]);
	private readonly unreadList = signal<AppNotification[]>([]);
	private readonly unreadTotal = signal(0);
	private socket: Socket | null = null;
	/** Sender whose chat is open: their messages are read as they arrive. */
	private activeChatWith: string | null = null;

	readonly recent = this.recentList.asReadonly();
	readonly unreadCount = this.unreadTotal.asReadonly();
	/** Unread MESSAGE notifications: the "new messages" badge. */
	readonly unreadMessages = computed(() => this.unreadList().filter((n) => n.type === "MESSAGE").length);
	/** Unread MESSAGE notifications per sender id. */
	readonly unreadMessagesByActor = computed(() => {
		const counts = new Map<string, number>();
		for (const n of this.unreadList()) {
			if (n.type === "MESSAGE" && n.actor_id) counts.set(n.actor_id, (counts.get(n.actor_id) ?? 0) + 1);
		}
		return counts;
	});

	start(): void {
		if (this.socket) return;
		this.socket = this.sockets.connect("/");
		if (!this.socket) return;
		this.socket.on("notification", (n: AppNotification) => this.receive(n));
		this.socket.on("notification:read", (data: { notificationId: string }) => this.markedRead([data.notificationId]));
		this.socket.on("notifications:allRead", () => this.allMarkedRead());
		// Re-sync after a reconnect, in case something arrived while offline.
		this.socket.on("connect", () => void this.refresh());
		void this.refresh();
	}

	stop(): void {
		this.socket?.off("notification");
		this.socket?.off("notification:read");
		this.socket?.off("notifications:allRead");
		this.socket?.off("connect");
		this.socket = null;
		this.recentList.set([]);
		this.unreadList.set([]);
		this.unreadTotal.set(0);
	}

	async refresh(): Promise<void> {
		try {
			const [recent, unread, count] = await Promise.all([
				this.api.get<Paginated<AppNotification>>("/notifications", { page: 1, limit: 20 }),
				this.api.get<Paginated<AppNotification>>("/notifications/unread", { page: 1, limit: 100 }),
				this.api.get<UnreadCount>("/notifications/unread-count"),
			]);
			this.recentList.set(recent.data);
			this.unreadList.set(unread.data);
			this.unreadTotal.set(count.unread);
		} catch {
			// The counters keep their last value; the next event or reconnect retries.
		}
	}

	async markRead(id: string): Promise<void> {
		this.markedRead([id]);
		try {
			await this.api.patch(`/notifications/${id}/read`);
		} catch {
			void this.refresh();
		}
	}

	async markAllRead(): Promise<void> {
		this.allMarkedRead();
		try {
			await this.api.post("/notifications/mark-all-read");
		} catch {
			void this.refresh();
		}
	}

	/** Marks the unread message notifications from one user as read, e.g. when their chat opens. */
	markMessagesFromRead(actorId: string): void {
		const ids = this.unreadList()
			.filter((n) => n.type === "MESSAGE" && n.actor_id === actorId)
			.map((n) => n.id);
		for (const id of ids) void this.markRead(id);
	}

	/** Called by the open chat room, with the other user's id, or null when it closes. */
	setActiveChat(userId: string | null): void {
		this.activeChatWith = userId;
		if (userId) this.markMessagesFromRead(userId);
	}

	private receive(n: AppNotification): void {
		if (n.type === "MESSAGE" && n.actor_id !== null && n.actor_id === this.activeChatWith) {
			void this.api.patch(`/notifications/${n.id}/read`).catch(() => undefined);
			return;
		}
		this.recentList.update((list) => [n, ...list.filter((x) => x.id !== n.id)].slice(0, 20));
		if (!n.read_at) {
			// A notification can arrive twice (a refresh and the socket, or a replay after a reconnect).
			const known = this.unreadList().some((x) => x.id === n.id);
			this.unreadList.update((list) => [n, ...list.filter((x) => x.id !== n.id)]);
			if (!known) this.unreadTotal.update((c) => c + 1);
		}
		const kind: ToastKind =
			n.type === "LIKE" || n.type === "MATCH" || n.type === "DATE_PROPOSED"
				? "love"
				: n.type === "DATE_ACCEPTED"
					? "success"
					: "info";
		this.toasts.show(describeNotification(n), notificationLink(n), kind);
	}

	private markedRead(ids: string[]): void {
		const now = new Date().toISOString();
		const unread = new Set([
			...this.unreadList().map((n) => n.id),
			...this.recentList().filter((n) => !n.read_at).map((n) => n.id),
		]);
		const cleared = ids.filter((id) => unread.has(id)).length;
		this.unreadList.update((list) => list.filter((n) => !ids.includes(n.id)));
		this.recentList.update((list) => list.map((n) => (ids.includes(n.id) && !n.read_at ? { ...n, read_at: now } : n)));
		this.unreadTotal.update((c) => Math.max(0, c - cleared));
	}

	private allMarkedRead(): void {
		const now = new Date().toISOString();
		this.unreadList.set([]);
		this.recentList.update((list) => list.map((n) => (n.read_at ? n : { ...n, read_at: now })));
		this.unreadTotal.set(0);
	}
}
