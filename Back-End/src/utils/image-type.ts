import type { PhotoMimeType } from "@models/photo.entity";

export interface DetectedImage {
	mime: PhotoMimeType;
	extension: "jpg" | "png" | "gif" | "webp";
}

const startsWith = (buffer: Buffer, bytes: readonly number[], offset = 0): boolean =>
	buffer.length >= offset + bytes.length && bytes.every((byte, i) => buffer[offset + i] === byte);

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0));

/**
 * The real image type from the file's magic bytes, whatever its name or declared Content-Type.
 * Only JPEG, PNG, GIF and WebP are accepted (the same list as the user_photos.mime_type CHECK).
 */
export function detectImageType(buffer: Buffer): DetectedImage | null {
	if (startsWith(buffer, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", extension: "jpg" };
	if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
		return { mime: "image/png", extension: "png" };
	}
	if (startsWith(buffer, ascii("GIF87a")) || startsWith(buffer, ascii("GIF89a"))) {
		return { mime: "image/gif", extension: "gif" };
	}
	if (startsWith(buffer, ascii("RIFF")) && startsWith(buffer, ascii("WEBP"), 8)) {
		return { mime: "image/webp", extension: "webp" };
	}
	return null;
}
