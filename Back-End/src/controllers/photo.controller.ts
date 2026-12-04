import type { components } from "@generated/typescript/api";
import type { PhotoService } from "@services/photo.service";
import {
	badRequest,
	bodyObject,
	isUuid,
	notFound,
	parseUuidParam,
	requireUserId,
} from "@utils/http";
import type { Request, Response } from "express";

type PhotoResponse = components["schemas"]["PhotoResponse"];
type PhotoListResponse = components["schemas"]["PhotoListResponse"];

export class PhotoController {
	constructor(private photoService: PhotoService) {}

	/** GET /photos */
	public async getUserPhotos(_req: Request, res: Response): Promise<void> {
		const photos = await this.photoService.getUserPhotos(requireUserId(res));
		const response: PhotoListResponse = { photos, total: photos.length };
		res.status(200).json(response);
	}

	/** POST /photos (multipart, field `photo`) */
	public async uploadPhoto(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		if (!req.file) throw badRequest("No photo file provided");
		const photo = await this.photoService.uploadPhoto(userId, req.file);
		const response: PhotoResponse = { message: "Photo uploaded successfully", photo };
		res.status(201).json(response);
	}

	/** GET /photos/:photoId */
	public async getPhotoById(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const photoId = parseUuidParam(req.params.photoId, "Photo");
		const photo = await this.photoService.getPhotoById(photoId, userId);
		if (!photo) throw notFound("Photo not found");
		res.status(200).json({ photo });
	}

	/** DELETE /photos/:photoId */
	public async deletePhoto(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const photoId = parseUuidParam(req.params.photoId, "Photo");
		if (!(await this.photoService.deletePhoto(photoId, userId))) {
			throw notFound("Photo not found");
		}
		res.status(200).json({ message: "Photo deleted successfully" });
	}

	/** POST /photos/:photoId/main */
	public async setMainPhoto(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const photoId = parseUuidParam(req.params.photoId, "Photo");
		if (!(await this.photoService.setMainPhoto(photoId, userId))) {
			throw notFound("Photo not found");
		}
		const photo = await this.photoService.getPhotoById(photoId, userId);
		if (!photo) throw notFound("Photo not found");
		const response: PhotoResponse = { message: "Main photo updated successfully", photo };
		res.status(200).json(response);
	}

	/** PUT /photos/order { photoIds: string[] } — the full list, in the new order. */
	public async updateOrder(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const { photoIds } = bodyObject(req.body);
		if (!Array.isArray(photoIds) || photoIds.length === 0 || !photoIds.every(isUuid)) {
			throw badRequest("photoIds must be a non-empty array of photo ids");
		}
		if (!(await this.photoService.updateOrder(userId, photoIds))) {
			throw badRequest("photoIds must only contain your own photos, each once");
		}
		res.status(204).send();
	}
}
