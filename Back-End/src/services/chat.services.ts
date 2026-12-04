/**
 * Chat rules shared by REST (chat.controller) and Socket.IO (chat.sockets): a member may read or
 * write a room only while the two users are connected (a match and no block in either direction).
 */
import type { components, PaginatedResponse } from "@generated/typescript/api";
import type { ChatMessageRepository } from "@repositories/chatMessage.repository";
import type {
	ChatRoom,
	ChatRoomAccess,
	ChatRoomRepository,
} from "@repositories/chatRoom.repository";
import { forbidden, HttpError, notFound } from "@utils/http";

type ChatMessage = components["schemas"]["ChatMessage"];
type PaginationRequest = components["schemas"]["PaginationQuery"];

export const NOT_CONNECTED = "NOT_CONNECTED";

export class ChatService {
	constructor(
		private chatRoomRepository: ChatRoomRepository,
		private chatMessageRepository: ChatMessageRepository,
	) {}

	/**
	 * The room for a member who may use it. 404 when the room does not exist, 403 FORBIDDEN when
	 * the caller is not a member, 403 NOT_CONNECTED when the pair is no longer connected.
	 */
	public async requireUsableRoom(roomId: string, userId: string): Promise<ChatRoomAccess> {
		const access = await this.chatRoomRepository.access(roomId, userId);
		if (!access) {
			if (await this.chatRoomRepository.exists(roomId)) {
				throw forbidden("You are not a member of this chat");
			}
			throw notFound("Chat room not found");
		}
		if (!access.connected) {
			throw forbidden("You can only chat with users you are connected with", NOT_CONNECTED);
		}
		return access;
	}

	/** The rooms the user can chat in right now. */
	public async getUserChatRooms(userId: string): Promise<ChatRoom[]> {
		return this.chatRoomRepository.findConnectedByUserId(userId);
	}

	public async getChatRoomById(roomId: string, userId: string): Promise<ChatRoom> {
		await this.requireUsableRoom(roomId, userId);
		const room = await this.chatRoomRepository.findById(roomId);
		if (!room) throw notFound("Chat room not found");
		return room;
	}

	/** The room of a connected pair (it is created with the match). */
	public async getRoomWithUser(userId: string, peerId: string): Promise<ChatRoom> {
		const room = await this.chatRoomRepository.findByUserIds(userId, peerId);
		if (!room || !room.connected) {
			throw forbidden("You can only chat with users you are connected with", NOT_CONNECTED);
		}
		return room;
	}

	public async getChatMessages(
		roomId: string,
		userId: string,
		pagination: PaginationRequest,
		baseUrl: string,
	): Promise<PaginatedResponse<ChatMessage>> {
		await this.requireUsableRoom(roomId, userId);
		return this.chatMessageRepository.getByChatId(roomId, pagination, baseUrl);
	}

	/** Store a message from a member of a usable room. Returns it with the recipient's id. */
	public async sendMessage(
		roomId: string,
		senderId: string,
		message: Partial<ChatMessage>,
	): Promise<{ message: ChatMessage; recipientId: string }> {
		const access = await this.requireUsableRoom(roomId, senderId);
		const created = await this.chatMessageRepository.create({
			...message,
			chat_room_id: roomId,
			sender_id: senderId,
		});
		return { message: created, recipientId: access.peerId };
	}

	/** Members may delete their room whether or not they are still connected. */
	public async deleteChatRoom(roomId: string, userId: string): Promise<void> {
		const access = await this.chatRoomRepository.access(roomId, userId);
		if (!access) {
			if (await this.chatRoomRepository.exists(roomId)) {
				throw forbidden("You are not a member of this chat");
			}
			throw notFound("Chat room not found");
		}
		await this.chatRoomRepository.deleteChatRoom(roomId);
	}
}

export function isNotConnectedError(error: unknown): boolean {
	return error instanceof HttpError && error.code === NOT_CONNECTED;
}
