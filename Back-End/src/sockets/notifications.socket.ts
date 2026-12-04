import type { Socket } from "socket.io";
import { pool } from "../database";
import { NotificationRepository } from "../repositories/notification.repository";
import { logger } from "../server";
import type { NotificationDTO } from "../types/notification";
import { isUuid } from "../utils/http";
import { getIO } from "./init.socket";

/**
 * Emit a notification to a specific user via Socket.IO
 */
export function emitNotificationToUser(userId: string, notification: NotificationDTO): void {
	try {
		const userRoom = `user_${userId}`;

		logger.info(
			{ notificationId: notification.id, type: notification.type, userId, room: userRoom },
			`[NotificationSocket] Sending notification`,
		);

		// Emit to the user's personal room
		getIO().to(userRoom).emit("notification", notification);

		logger.debug(
			{ userId, notificationId: notification.id, type: notification.type },
			`[NotificationSocket] Notification emitted successfully`,
		);
	} catch (error) {
		logger.error({ err: error, userId }, `[NotificationSocket] Error emitting notification`);
	}
}

/**
 * Emit notification read event to a specific user
 */
export function emitNotificationRead(userId: string, notificationId: string): void {
	try {
		const userRoom = `user_${userId}`;

		logger.info({ userId, notificationId }, `[NotificationSocket] Sending read confirmation`);

		getIO().to(userRoom).emit("notification:read", { notificationId });
	} catch (error) {
		logger.error({ err: error, userId }, `[NotificationSocket] Error emitting read confirmation`);
	}
}

/**
 * Emit all notifications read event to a specific user
 */
export function emitAllNotificationsRead(userId: string): void {
	try {
		const userRoom = `user_${userId}`;

		logger.info(`[NotificationSocket] Sending all-read confirmation to user ${userId}`);

		getIO().to(userRoom).emit("notifications:allRead");
	} catch (error) {
		logger.error(
			{ err: error, userId },
			`[NotificationSocket] Error emitting all-read confirmation`,
		);
	}
}

/** The notification id in a `{ notificationId }` payload, when it is a UUID. */
function notificationIdFrom(payload: unknown): string | null {
	if (typeof payload !== "object" || payload === null) return null;
	const id = new Map(Object.entries(payload)).get("notificationId");
	return isUuid(id) ? id : null;
}

/** Socket events about the user's own notifications. */
export function setupNotificationHandlers(socket: Socket): void {
	const notificationRepository = new NotificationRepository(pool);

	// The client confirms delivery: the notification is marked as sent.
	socket.on("notification:ack", async (payload: unknown) => {
		const id = notificationIdFrom(payload);
		if (!id) return;
		try {
			await notificationRepository.markDelivered(socket.userId, id);
		} catch (error) {
			logger.error({ err: error }, "[NotificationSocket] Failed to mark notification delivered");
		}
	});

	socket.on("notification:markRead", async (payload: unknown) => {
		const id = notificationIdFrom(payload);
		if (!id) return;
		try {
			if (await notificationRepository.markRead(socket.userId, id)) {
				emitNotificationRead(socket.userId, id);
			}
		} catch (error) {
			logger.error({ err: error }, "[NotificationSocket] Failed to mark notification read");
		}
	});
}
