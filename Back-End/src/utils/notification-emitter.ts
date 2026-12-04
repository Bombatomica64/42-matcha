/**
 * Fire-and-forget notifications for user actions. Each call queues a job; the worker stores the
 * row (unless the pair is blocked) and pushes it over Socket.IO. A queue failure is logged and
 * never fails the request that caused it.
 */
import { enqueueNotification } from "../queues/notification.queue";
import { logger } from "../server";
import type { NotificationType } from "../types/notification";

async function notify(
	userId: string,
	actorId: string,
	type: NotificationType,
	metadata: Record<string, unknown> | null = null,
): Promise<void> {
	if (userId === actorId) return;
	try {
		await enqueueNotification({ userId, actorId, type, metadata });
	} catch (err) {
		logger.error({ err, userId, type }, "[NotificationEmitter] Failed to queue notification");
	}
}

export const NotificationEmitter = {
	/** `actorId` liked `userId`. */
	like: (userId: string, actorId: string) => notify(userId, actorId, "LIKE"),
	/** `actorId` looked at `userId`'s profile. */
	profileView: (userId: string, actorId: string) => notify(userId, actorId, "PROFILE_VIEW"),
	/** `userId` and `actorId` are now connected; sent to each of them. */
	match: (userId: string, actorId: string, chatRoomId: string | null) =>
		notify(userId, actorId, "MATCH", { chat_room_id: chatRoomId }),
	/** `actorId`, who was connected to `userId`, took their like back. */
	unlike: (userId: string, actorId: string) => notify(userId, actorId, "UNLIKE"),
	/** `actorId` sent `userId` a chat message. */
	message: (userId: string, actorId: string, chatRoomId: string, messageId: string) =>
		notify(userId, actorId, "MESSAGE", { chat_room_id: chatRoomId, message_id: messageId }),
	/** Bonus: a date between `userId` and `actorId` was proposed, accepted, declined or cancelled. */
	date: (
		userId: string,
		actorId: string,
		type: Extract<NotificationType, `DATE_${string}`>,
		date: { date_id: string; starts_at: string; place: string },
	) => notify(userId, actorId, type, date),
};
