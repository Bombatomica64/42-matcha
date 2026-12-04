import type { Photo, PhotoMimeType } from "@models/photo.entity";
import { BaseRepository } from "@orm/base-repository";
import type { Pool } from "pg";

interface PhotoRecord {
	id: string;
	user_id: string;
	filename: string;
	original_filename: string | null;
	file_path: string;
	file_size: number | null;
	mime_type: PhotoMimeType;
	is_primary: boolean;
	display_order: number;
	created_at: Date;
}

/** user_photos row -> API Photo. */
const PHOTO_COLUMNS = `
	id, user_id, filename,
	'/' || ltrim(file_path, '/') AS image_url,
	file_size, mime_type,
	is_primary AS is_main,
	display_order,
	to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS uploaded_at`;

export const MAX_PHOTOS_PER_USER = 5;

export class PhotoLimitError extends Error {
	constructor() {
		super(`A user can have at most ${MAX_PHOTOS_PER_USER} photos`);
		this.name = "PhotoLimitError";
	}
}

export class PhotoRepository extends BaseRepository<PhotoRecord> {
	constructor(pool: Pool) {
		super(pool, {
			tableName: "user_photos",
			primaryKey: "id",
			columns: [
				"user_id",
				"filename",
				"original_filename",
				"file_path",
				"file_size",
				"mime_type",
				"is_primary",
				"display_order",
				"created_at",
			],
			sortableColumns: ["display_order", "created_at"],
			defaultOrderBy: "display_order",
			defaultOrderDirection: "ASC",
		});
	}

	async findByUserId(userId: string): Promise<Photo[]> {
		const result = await this.pool.query<Photo>(
			`SELECT ${PHOTO_COLUMNS} FROM user_photos WHERE user_id = $1
			 ORDER BY display_order ASC, created_at ASC`,
			[userId],
		);
		return result.rows;
	}

	async findByIdAndUser(photoId: string, userId: string): Promise<Photo | null> {
		const result = await this.pool.query<Photo>(
			`SELECT ${PHOTO_COLUMNS} FROM user_photos WHERE id = $1 AND user_id = $2`,
			[photoId, userId],
		);
		return result.rows[0] ?? null;
	}

	async countByUserId(userId: string): Promise<number> {
		const result = await this.pool.query<{ count: number }>(
			"SELECT COUNT(*)::int AS count FROM user_photos WHERE user_id = $1",
			[userId],
		);
		return result.rows[0].count;
	}

	async userHasMainPhoto(userId: string): Promise<boolean> {
		const result = await this.pool.query(
			"SELECT 1 FROM user_photos WHERE user_id = $1 AND is_primary = true LIMIT 1",
			[userId],
		);
		return (result.rowCount ?? 0) > 0;
	}

	/**
	 * Insert a photo row for an already stored file. Serialised per user (row lock on the user),
	 * so the 5-photo limit holds under concurrent uploads. The first photo becomes the main one.
	 */
	async insertPhoto(data: {
		userId: string;
		filename: string;
		originalFilename: string | null;
		filePath: string;
		fileSize: number;
		mimeType: PhotoMimeType;
	}): Promise<Photo> {
		const client = await this.pool.connect();
		try {
			await client.query("BEGIN");
			await client.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [data.userId]);
			const { rows } = await client.query<{ count: number; next_order: number }>(
				`SELECT COUNT(*)::int AS count, COALESCE(MAX(display_order) + 1, 0)::int AS next_order
				 FROM user_photos WHERE user_id = $1`,
				[data.userId],
			);
			if (rows[0].count >= MAX_PHOTOS_PER_USER) throw new PhotoLimitError();

			const inserted = await client.query<Photo>(
				`INSERT INTO user_photos
					(user_id, filename, original_filename, file_path, file_size, mime_type, display_order, is_primary)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
				 RETURNING ${PHOTO_COLUMNS}`,
				[
					data.userId,
					data.filename,
					data.originalFilename?.slice(0, 255) ?? null,
					data.filePath,
					data.fileSize,
					data.mimeType,
					rows[0].next_order,
					rows[0].count === 0,
				],
			);
			await client.query("COMMIT");
			return inserted.rows[0];
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		} finally {
			client.release();
		}
	}

	/**
	 * Delete a photo; returns its stored path so the caller can remove the file. If it was the
	 * main photo, the next one in display order becomes main.
	 */
	async deleteByIdAndUser(photoId: string, userId: string): Promise<string | null> {
		const client = await this.pool.connect();
		try {
			await client.query("BEGIN");
			const deleted = await client.query<{ file_path: string; is_primary: boolean }>(
				"DELETE FROM user_photos WHERE id = $1 AND user_id = $2 RETURNING file_path, is_primary",
				[photoId, userId],
			);
			const row = deleted.rows[0];
			if (row?.is_primary) {
				await client.query(
					`UPDATE user_photos SET is_primary = true WHERE id = (
						SELECT id FROM user_photos WHERE user_id = $1
						ORDER BY display_order, created_at LIMIT 1)`,
					[userId],
				);
			}
			await client.query("COMMIT");
			return row?.file_path ?? null;
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		} finally {
			client.release();
		}
	}

	async setAsMain(photoId: string, userId: string): Promise<boolean> {
		const client = await this.pool.connect();
		try {
			await client.query("BEGIN");
			const owned = await client.query("SELECT 1 FROM user_photos WHERE id = $1 AND user_id = $2", [
				photoId,
				userId,
			]);
			if ((owned.rowCount ?? 0) === 0) {
				await client.query("ROLLBACK");
				return false;
			}
			await client.query(
				"UPDATE user_photos SET is_primary = false WHERE user_id = $1 AND is_primary = true",
				[userId],
			);
			await client.query("UPDATE user_photos SET is_primary = true WHERE id = $1", [photoId]);
			await client.query("COMMIT");
			return true;
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		} finally {
			client.release();
		}
	}

	/**
	 * Set display_order from the given list (index = new order). The list must contain exactly
	 * the user's photos.
	 */
	async updateDisplayOrder(userId: string, photoIds: string[]): Promise<boolean> {
		const client = await this.pool.connect();
		try {
			await client.query("BEGIN");
			const { rows } = await client.query<{ id: string }>(
				"SELECT id FROM user_photos WHERE user_id = $1",
				[userId],
			);
			const owned = new Set(rows.map((r) => r.id));
			const unique = new Set(photoIds);
			if (unique.size !== photoIds.length || photoIds.some((id) => !owned.has(id))) {
				await client.query("ROLLBACK");
				return false;
			}
			for (const [index, id] of photoIds.entries()) {
				await client.query(
					"UPDATE user_photos SET display_order = $1 WHERE id = $2 AND user_id = $3",
					[index, id, userId],
				);
			}
			await client.query("COMMIT");
			return true;
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		} finally {
			client.release();
		}
	}
}
