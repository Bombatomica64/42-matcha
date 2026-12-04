import { PhotoController } from "@controllers/photo.controller";
import { MAX_PHOTO_BYTES, PhotoService } from "@services/photo.service";
import { Router } from "express";
import multer from "multer";

/**
 * Uploads stay in memory (max 5 MB, one file): nothing touches the disk until the bytes have been
 * identified as an image, so a rejected upload leaves no temp file behind.
 */
const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 5 },
});

const photoRoutes = (): Router => {
	const router = Router();
	const photoController = new PhotoController(new PhotoService());

	router.get("/", photoController.getUserPhotos.bind(photoController));
	router.post("/", upload.single("photo"), photoController.uploadPhoto.bind(photoController));
	router.put("/order", photoController.updateOrder.bind(photoController));
	router.get("/:photoId", photoController.getPhotoById.bind(photoController));
	router.delete("/:photoId", photoController.deletePhoto.bind(photoController));
	router.post("/:photoId/main", photoController.setMainPhoto.bind(photoController));

	return router;
};

export default photoRoutes;
