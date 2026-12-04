import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";

/** Everything under here is served at /uploads. */
export const UPLOAD_ROOT = path.join(process.cwd(), "uploads");

/**
 * Write an image under an unguessable name. The extension comes from the detected type, never
 * from the client. Returns the path relative to the working directory ("uploads/users/<id>/<name>"),
 * which is what user_photos.file_path stores.
 */
export async function storeUserImage(
	userId: string,
	data: Buffer,
	extension: string,
): Promise<{ filename: string; relativePath: string }> {
	const filename = `${crypto.randomBytes(16).toString("hex")}.${extension}`;
	const directory = path.join(UPLOAD_ROOT, "users", userId);
	await fs.mkdir(directory, { recursive: true });
	await fs.writeFile(path.join(directory, filename), data, { flag: "wx" });
	return { filename, relativePath: path.posix.join("uploads", "users", userId, filename) };
}

/** Delete a stored file by its relative path; refuses anything outside UPLOAD_ROOT. */
export async function removeStoredFile(relativePath: string): Promise<void> {
	const absolute = path.resolve(process.cwd(), relativePath.replace(/^\/+/, ""));
	if (!absolute.startsWith(`${UPLOAD_ROOT}${path.sep}`)) return;
	await fs.unlink(absolute).catch(() => undefined);
}
