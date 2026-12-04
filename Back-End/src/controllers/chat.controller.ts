import type { ChatService } from "@services/chat.services";
import { badRequest, bodyObject, parseUuidParam, requireUserId } from "@utils/http";
import { NotificationEmitter } from "@utils/notification-emitter";
import type { Request, Response } from "express";
import { emitNewMessage, parseChatMessage } from "../sockets/chat.sockets";
import { buildBaseUrl, extractPaginationQuery } from "../utils/pagination";

/**
 * Chat over REST. Access rules live in ChatService (members only, and only while connected);
 * its HttpErrors are rendered by the global error handler.
 */
export class ChatController {
	constructor(private chatService: ChatService) {}

	public async getUserChats(_req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		res.json(await this.chatService.getUserChatRooms(userId));
	}

	public async getChatById(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const roomId = parseUuidParam(req.params.id, "Chat room");
		res.json(await this.chatService.getChatRoomById(roomId, userId));
	}

	public async getChatMessages(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const roomId = parseUuidParam(req.params.id, "Chat room");
		const pagination = extractPaginationQuery(req);
		res.json(await this.chatService.getChatMessages(roomId, userId, pagination, buildBaseUrl(req)));
	}

	/** Send a text message over REST (same rules and notification as the socket `message`). */
	public async sendMessage(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const roomId = parseUuidParam(req.params.id, "Chat room");
		const parsed = parseChatMessage({ ...bodyObject(req.body), chat_room_id: roomId });
		if ("error" in parsed) throw badRequest(parsed.error);
		const { message, recipientId } = await this.chatService.sendMessage(
			roomId,
			userId,
			parsed.message,
		);
		emitNewMessage(roomId, message);
		await NotificationEmitter.message(recipientId, userId, roomId, message.id);
		res.status(201).json(message);
	}

	public async deleteChatById(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const roomId = parseUuidParam(req.params.id, "Chat room");
		await this.chatService.deleteChatRoom(roomId, userId);
		res.status(204).end();
	}
}
