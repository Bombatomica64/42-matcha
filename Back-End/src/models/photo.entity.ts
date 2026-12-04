export type PhotoMimeType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

/** A photo in API shape (`user_photos.file_path` is exposed as `image_url`, `is_primary` as `is_main`). */
export interface Photo {
	id: string;
	user_id: string;
	filename: string;
	image_url: string;
	file_size?: number;
	mime_type: PhotoMimeType;
	is_main: boolean;
	display_order: number;
	uploaded_at: string;
}
