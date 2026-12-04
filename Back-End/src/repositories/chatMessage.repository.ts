import type { components, PaginatedResponse } from "@generated/typescript/api";
import { BaseRepository } from "@orm/base-repository";
import type { Pool } from "pg";

type ChatMessage = components["schemas"]["ChatMessage"];
type PaginationRequest = components["schemas"]["PaginationQuery"];

export class ChatMessageRepository extends BaseRepository<ChatMessage> {
	constructor(pool: Pool) {
		super(pool, {
			tableName: "chat_messages",
			primaryKey: "id",
			columns: [
				"chat_room_id",
				"sender_id",
				"message_type",
				"content",
				"media_filename",
				"media_file_path",
				"media_file_size",
				"media_mime_type",
				"media_duration",
				"thumbnail_path",
				"read_at",
				"created_at",
			],
			sortableColumns: ["created_at"],
			autoManagedColumns: ["created_at", "id"],
			defaultOrderBy: "created_at",
			defaultOrderDirection: "DESC",
		});
	}

	async getByChatId(
		chatRoomId: string,
		pagination: PaginationRequest,
		baseUrl: string,
	): Promise<PaginatedResponse<ChatMessage>> {
		return this.searchPaginated(
			{ chat_room_id: chatRoomId } as Partial<ChatMessage>,
			pagination,
			baseUrl,
		);
	}

	async markMessagesAsRead(messageIds: string[]): Promise<boolean> {
		const query = `
			UPDATE chat_messages
			SET read_at = CURRENT_TIMESTAMP
			WHERE id = ANY($1)
		`;

		const result = await this.pool.query(query, [messageIds]);

		return (result.rowCount ?? 0) > 0;
	}
}
