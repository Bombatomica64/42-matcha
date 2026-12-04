import { Injectable, inject, signal } from "@angular/core";
import type { Socket } from "socket.io-client";
import type { ChatMessage, ChatParticipant, ChatRoom, Paginated } from "../../types/matcha";
import { Api } from "./api";
import { SocketService } from "./socketio";
import { TokenStore } from "./token-store";

export interface ChatSocketError {
	code: string;
	message: string;
}

export const MESSAGE_MAX = 2000;

/** Chat rooms of the signed-in user and the /chat socket. */
@Injectable({ providedIn: "root" })
export class ChatService {
	private readonly api = inject(Api);
	private readonly sockets = inject(SocketService);
	private readonly tokens = inject(TokenStore);

	private readonly roomList = signal<ChatRoom[]>([]);
	readonly rooms = this.roomList.asReadonly();
	readonly loaded = signal(false);

	async loadRooms(): Promise<void> {
		const res = await this.api.get<ChatRoom[] | { data: ChatRoom[] }>("/chat/user");
		this.roomList.set(Array.isArray(res) ? res : res.data);
		this.loaded.set(true);
	}

	/** The participant of a room who is not the signed-in user. */
	other(room: ChatRoom): ChatParticipant {
		return room.small_user1.id === this.tokens.userId() ? room.small_user2 : room.small_user1;
	}

	roomWith(userId: string): ChatRoom | undefined {
		return this.roomList().find((r) => this.other(r).id === userId);
	}

	/** One page of a room's history, newest first. */
	messages(roomId: string, page: number, limit = 30): Promise<Paginated<ChatMessage>> {
		return this.api.get<Paginated<ChatMessage>>(`/chat/${roomId}/messages`, {
			page,
			limit,
			sort: "created_at",
			order: "desc",
		});
	}

	socket(): Socket | null {
		return this.sockets.connect("/chat");
	}

	join(roomId: string): void {
		this.socket()?.emit("join", roomId);
	}

	leave(roomId: string): void {
		this.socket()?.emit("leave", roomId);
	}

	send(roomId: string, content: string): void {
		this.socket()?.emit("message", { chat_room_id: roomId, message_type: "text", content });
	}
}
