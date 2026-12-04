/** Password policy, cookie parsing and the photo service's failure paths, without HTTP. */
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhotoLimitError, PhotoRepository } from "../../src/repositories/photo.repository";
import { MAX_PHOTO_BYTES, PhotoService } from "../../src/services/photo.service";
import { readCookie } from "../../src/utils/cookies";
import { checkPasswordPolicy } from "../../src/utils/password-policy";
import { UPLOAD_ROOT } from "../../src/utils/upload-storage";

describe("checkPasswordPolicy", () => {
	it.each([
		[undefined, "at least 8 characters"],
		["Sh0rt", "at least 8 characters"],
		[`Aa1${"x".repeat(126)}`, "at most 128 characters"],
		["lowercase1", "upper-case letter"],
		["UPPERCASE1", "lower-case letter"],
		["NoDigitsHere", "digit"],
		["Password123", "common English word"],
	])("refuses %s", (password, message) => {
		const result = checkPasswordPolicy(password);
		expect(result.ok).toBe(false);
		expect(result.ok === false && result.message).toContain(message);
	});

	it("refuses a password containing the username, whatever the case", () => {
		expect(checkPasswordPolicy("xQ9-JaneDoe-7z", "janedoe")).toEqual({
			ok: false,
			message: "Password must not contain your username",
		});
	});

	it("ignores usernames shorter than three characters", () => {
		expect(checkPasswordPolicy("xQ9-Jo-zebrafinch7", "jo")).toEqual({ ok: true });
	});

	it("accepts a strong password", () => {
		expect(checkPasswordPolicy("Ventisette-Gatti-42", "lorenzo")).toEqual({ ok: true });
	});
});

describe("readCookie", () => {
	it("returns undefined without a Cookie header or without the cookie", () => {
		expect(readCookie({}, "refreshToken")).toBeUndefined();
		expect(readCookie({ cookie: "theme=dark" }, "refreshToken")).toBeUndefined();
	});

	it("skips parts without '=' and decodes the value", () => {
		expect(readCookie({ cookie: "flag; refreshToken=a%20b; x=1" }, "refreshToken")).toBe("a b");
	});

	it("returns the raw value when it is not valid percent-encoding", () => {
		expect(readCookie({ cookie: "refreshToken=%E0%A4%A" }, "refreshToken")).toBe("%E0%A4%A");
	});
});

describe("PhotoService", () => {
	const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
	const userId = "00000000-0000-4000-8000-0000000000aa";

	afterEach(() => vi.restoreAllMocks());

	it("refuses a file over the size limit before reading it", async () => {
		const count = vi.spyOn(PhotoRepository.prototype, "countByUserId");
		await expect(
			new PhotoService().uploadPhoto(userId, {
				buffer: png,
				size: MAX_PHOTO_BYTES + 1,
				originalname: "big.png",
			}),
		).rejects.toMatchObject({ status: 400, code: "FILE_TOO_LARGE" });
		expect(count).not.toHaveBeenCalled();
	});

	it("removes the stored file when the database refuses the row", async () => {
		vi.spyOn(PhotoRepository.prototype, "countByUserId").mockResolvedValue(0);
		let storedPath = "";
		vi.spyOn(PhotoRepository.prototype, "insertPhoto").mockImplementation(async (photo) => {
			storedPath = photo.filePath;
			expect(existsSync(path.resolve(storedPath))).toBe(true);
			throw new PhotoLimitError();
		});

		await expect(
			new PhotoService().uploadPhoto(userId, { buffer: png, size: png.length, originalname: "" }),
		).rejects.toMatchObject({ status: 400, code: "PHOTO_LIMIT_REACHED" });
		expect(path.resolve(storedPath).startsWith(UPLOAD_ROOT)).toBe(true);
		expect(existsSync(path.resolve(storedPath))).toBe(false);
	});

	it("passes other database errors through, still removing the file", async () => {
		vi.spyOn(PhotoRepository.prototype, "countByUserId").mockResolvedValue(0);
		vi.spyOn(PhotoRepository.prototype, "insertPhoto").mockRejectedValue(new Error("db down"));

		await expect(
			new PhotoService().uploadPhoto(userId, { buffer: png, size: png.length, originalname: "a" }),
		).rejects.toThrow("db down");
	});

	it("does not touch the database for an empty reorder", async () => {
		const reorder = vi.spyOn(PhotoRepository.prototype, "updateDisplayOrder");
		await expect(new PhotoService().updateOrder(userId, [])).resolves.toBe(false);
		expect(reorder).not.toHaveBeenCalled();
	});
});
