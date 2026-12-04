/**
 * The /chat namespace. Every join and every message is checked against the database through
 * ChatService: only members of a room whose pair is still connected (match, no block) may use it,
 * so an unlike or a block cuts the chat off immediately.
 */
import type { components } from "@generated/typescript/api";
import { ChatMessageRepository } from "@repositories/chatMessage.repository";
import { ChatRoomRepository } from "@repositories/chatRoom.repository";
import { ChatService } from "@services/chat.services";
import { HttpError, isUuid } from "@utils/http";
import { NotificationEmitter } from "@utils/notification-emitter";
import type { Server, Socket } from "socket.io";
import { pool } from "../database";
import { logger } from "../server";
import { authenticateSocket, userRoom } from "./connection.socket";
import { getIO } from "./init.socket";

type ChatMessage = components["schemas"]["ChatMessage"];

const chatService = new ChatService(new ChatRoomRepository(pool), new ChatMessageRepository(pool));

export const MAX_MESSAGE_LENGTH = 2000;
const chatRoomKey = (roomId: string) => `chat:${roomId}`;

function field(payload: unknown, name: string): unknown {
	if (typeof payload !== "object" || payload === null) return undefined;
	return new Map(Object.entries(payload)).get(name);
}

/** A room id given either as a string or as `{ roomId }`. */
function roomIdFrom(payload: unknown): string | null {
	const value = typeof payload === "string" ? payload : field(payload, "roomId");
	return isUuid(value) ? value : null;
}

/** A user id given either as a string or as `{ userId }`. */
function userIdFrom(payload: unknown): string | null {
	const value = typeof payload === "string" ? payload : field(payload, "userId");
	return isUuid(value) ? value : null;
}

type ParsedMessage = { roomId: string; message: Partial<ChatMessage> } | { error: string };

const MEDIA_TYPES = ["image", "video", "audio"] as const;

/** Validate a `message` payload into the columns to store. */
export function parseChatMessage(payload: unknown): ParsedMessage {
	const roomId = field(payload, "chat_room_id");
	if (!isUuid(roomId)) return { error: "chat_room_id is required" };
	const type = field(payload, "message_type") ?? "text";
	const content = field(payload, "content");
	if (content !== undefined && typeof content !== "string") {
		return { error: "content must be a string" };
	}
	if (typeof content === "string" && content.length > MAX_MESSAGE_LENGTH) {
		return { error: `content must be at most ${MAX_MESSAGE_LENGTH} characters` };
	}

	if (type === "text") {
		if (!content || content.trim().length === 0) {
			return { error: "content is required for text messages" };
		}
		return { roomId, message: { message_type: "text", content: content.trim() } };
	}

	const mediaType = MEDIA_TYPES.find((t) => t === type);
	if (!mediaType) return { error: "message_type must be text, image, video or audio" };
	const path = field(payload, "media_file_path");
	const mime = field(payload, "media_mime_type");
	if (typeof path !== "string" || typeof mime !== "string") {
		return { error: "media_file_path and media_mime_type are required for media messages" };
	}
	if (!mime.startsWith(`${mediaType}/`)) {
		return { error: `media_mime_type must start with ${mediaType}/` };
	}
	return {
		roomId,
		message: {
			message_type: mediaType,
			content: typeof content === "string" ? content : undefined,
			media_file_path: path,
			media_mime_type: mime,
		},
	};
}

/** Push a message stored over REST to the sockets in its room (no-op without Socket.IO). */
export function emitNewMessage(roomId: string, message: ChatMessage): void {
	try {
		getIO().of("/chat").to(chatRoomKey(roomId)).emit("newMessage", message);
	} catch (error) {
		logger.debug({ err: error }, "[chat] Socket.IO not running; message not pushed");
	}
}

function emitError(socket: Socket, error: unknown) {
	if (error instanceof HttpError) {
		socket.emit("error", { code: error.code, message: error.message });
		return;
	}
	logger.error({ err: error, userId: socket.userId }, "[chat] handler failed");
	socket.emit("error", { code: "SERVER_ERROR", message: "Something went wrong" });
}

export function registerChatNamespace(io: Server) {
	const nsp = io.of("/chat");

	nsp.use((socket, next) => {
		void authenticateSocket(socket, next);
	});

	nsp.on("connection", (socket: Socket) => {
		logger.info(`User ${socket.userId} connected to /chat (${socket.id})`);
		socket.join(userRoom(socket.userId));

		socket.on("join", async (payload: unknown) => {
			const roomId = roomIdFrom(payload);
			if (!roomId) {
				socket.emit("error", { code: "BAD_REQUEST", message: "roomId is required" });
				return;
			}
			try {
				await chatService.requireUsableRoom(roomId, socket.userId);
				await socket.join(chatRoomKey(roomId));
				socket.emit("joined", { roomId });
			} catch (error) {
				emitError(socket, error);
			}
		});

		socket.on("join:withUser", async (payload: unknown) => {
			const peerId = userIdFrom(payload);
			if (!peerId) {
				socket.emit("error", { code: "BAD_REQUEST", message: "userId is required" });
				return;
			}
			try {
				const room = await chatService.getRoomWithUser(socket.userId, peerId);
				await socket.join(chatRoomKey(room.id));
				socket.emit("joined", { roomId: room.id });
				socket.to(userRoom(peerId)).emit("chat:invite", {
					roomId: room.id,
					fromUserId: socket.userId,
				});
			} catch (error) {
				emitError(socket, error);
			}
		});

		socket.on("leave", async (payload: unknown) => {
			const roomId = roomIdFrom(payload);
			if (!roomId) return;
			await socket.leave(chatRoomKey(roomId));
		});

		socket.on("message", async (payload: unknown) => {
			const parsed = parseChatMessage(payload);
			if ("error" in parsed) {
				socket.emit("error", { code: "BAD_REQUEST", message: parsed.error });
				return;
			}
			const key = chatRoomKey(parsed.roomId);
			try {
				// Checked on every message: the pair may have been unliked or blocked since joining.
				const { message, recipientId } = await chatService.sendMessage(
					parsed.roomId,
					socket.userId,
					parsed.message,
				);
				if (!socket.rooms.has(key)) await socket.join(key);
				socket.to(key).emit("newMessage", message);
				socket.emit("newMessage", message);
				socket.emit("ack", { id: message.id, chat_room_id: parsed.roomId });
				await NotificationEmitter.message(recipientId, socket.userId, parsed.roomId, message.id);
			} catch (error) {
				if (error instanceof HttpError) await socket.leave(key);
				emitError(socket, error);
			}
		});

		socket.on("typing", (payload: unknown) => {
			const roomId = roomIdFrom(payload);
			if (!roomId || !socket.rooms.has(chatRoomKey(roomId))) return;
			socket.to(chatRoomKey(roomId)).emit("userTyping", {
				userId: socket.userId,
				isTyping: field(payload, "isTyping") === true,
			});
		});
	});
}
