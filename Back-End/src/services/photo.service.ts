import type { Photo } from "@models/photo.entity";
import {
	MAX_PHOTOS_PER_USER,
	PhotoLimitError,
	PhotoRepository,
} from "@repositories/photo.repository";
import { HttpError } from "@utils/http";
import { detectImageType } from "@utils/image-type";
import { removeStoredFile, storeUserImage } from "@utils/upload-storage";
import { pool } from "../database";
import { logger } from "../server";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const photoLimitError = () =>
	new HttpError(
		400,
		"PHOTO_LIMIT_REACHED",
		`You already have the maximum of ${MAX_PHOTOS_PER_USER} photos`,
	);

export class PhotoService {
	private photoRepository: PhotoRepository;

	constructor() {
		this.photoRepository = new PhotoRepository(pool);
	}

	async getUserPhotos(userId: string): Promise<Photo[]> {
		return this.photoRepository.findByUserId(userId);
	}

	/**
	 * Store an uploaded image. The bytes are checked (size, then magic bytes); the file is written
	 * under a random name with the detected type's extension; if the database rejects the row,
	 * the file is removed again.
	 */
	async uploadPhoto(
		userId: string,
		file: { buffer: Buffer; size: number; originalname: string },
	): Promise<Photo> {
		if (file.size > MAX_PHOTO_BYTES) {
			throw new HttpError(400, "FILE_TOO_LARGE", "Photos must be 5 MB or smaller");
		}
		const detected = detectImageType(file.buffer);
		if (!detected) {
			throw new HttpError(400, "INVALID_IMAGE", "Only JPEG, PNG, GIF or WebP images are accepted");
		}
		if ((await this.photoRepository.countByUserId(userId)) >= MAX_PHOTOS_PER_USER) {
			throw photoLimitError();
		}

		const stored = await storeUserImage(userId, file.buffer, detected.extension);
		try {
			return await this.photoRepository.insertPhoto({
				userId,
				filename: stored.filename,
				originalFilename: file.originalname || null,
				filePath: stored.relativePath,
				fileSize: file.size,
				mimeType: detected.mime,
			});
		} catch (error) {
			await removeStoredFile(stored.relativePath);
			if (error instanceof PhotoLimitError) throw photoLimitError();
			throw error;
		}
	}

	async getPhotoById(photoId: string, userId: string): Promise<Photo | null> {
		return this.photoRepository.findByIdAndUser(photoId, userId);
	}

	async deletePhoto(photoId: string, userId: string): Promise<boolean> {
		const filePath = await this.photoRepository.deleteByIdAndUser(photoId, userId);
		if (filePath === null) return false;
		await removeStoredFile(filePath).catch((error: unknown) =>
			logger.warn(`Could not remove photo file ${filePath}: ${error}`),
		);
		return true;
	}

	async setMainPhoto(photoId: string, userId: string): Promise<boolean> {
		return this.photoRepository.setAsMain(photoId, userId);
	}

	async updateOrder(userId: string, photoIds: string[]): Promise<boolean> {
		if (photoIds.length === 0) return false;
		return this.photoRepository.updateDisplayOrder(userId, photoIds);
	}

	async userHasMainPhoto(userId: string): Promise<boolean> {
		return this.photoRepository.userHasMainPhoto(userId);
	}
}
