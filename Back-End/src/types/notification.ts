export const NOTIFICATION_TYPES = [
	"LIKE",
	"PROFILE_VIEW",
	"MATCH",
	"UNLIKE",
	"MESSAGE",
	// Bonus: real-life dates
	"DATE_PROPOSED",
	"DATE_ACCEPTED",
	"DATE_DECLINED",
	"DATE_CANCELLED",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export type NotificationStatus = "pending" | "sent" | "failed";

/** Who caused the notification (null for system notifications or a deleted account). */
export interface NotificationActor {
	id: string;
	name: string;
	main_photo_url: string | null;
}

export interface NotificationDTO {
	id: string;
	user_id: string;
	actor_id: string | null;
	actor: NotificationActor | null;
	type: NotificationType;
	read_at: string | null;
	delivered_at: string | null;
	status: NotificationStatus;
	metadata: Record<string, unknown> | null;
	created_at: string;
}

export function isNotificationType(value: unknown): value is NotificationType {
	return NOTIFICATION_TYPES.some((type) => type === value);
}
