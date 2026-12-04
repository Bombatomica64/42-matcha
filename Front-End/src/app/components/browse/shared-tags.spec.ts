import { describe, expect, it } from "vitest";
import { fameMarks, orderTagsByShared, userPhotos } from "./shared-tags";

describe("orderTagsByShared", () => {
	it("places shared interests first while keeping relative order", () => {
		expect(orderTagsByShared(["cinema", "matcha", "hiking", "jazz"], ["jazz", "matcha"])).toEqual([
			{ name: "matcha", shared: true },
			{ name: "jazz", shared: true },
			{ name: "cinema", shared: false },
			{ name: "hiking", shared: false },
		]);
	});

	it("matches tags case-insensitively and handles missing viewer tags", () => {
		expect(orderTagsByShared(["Tea", "Books"], ["tea"])).toEqual([
			{ name: "Tea", shared: true },
			{ name: "Books", shared: false },
		]);
		expect(orderTagsByShared(["tea"], undefined)).toEqual([{ name: "tea", shared: false }]);
		expect(orderTagsByShared([], ["tea"])).toEqual([]);
	});
});

describe("userPhotos", () => {
	const toUrl = (p: string | null | undefined) => (p ? `/media/${p}` : null);

	it("starts with the main photo, then follows display_order without duplicates", () => {
		const urls = userPhotos(
			{
				main_photo_url: "main.jpg",
				photos: [
					{ image_url: "second.jpg", is_main: false, display_order: 2 },
					{ image_url: "main.jpg", is_main: true, display_order: 1 },
					{ image_url: "first.jpg", is_main: false, display_order: 0 },
				],
			},
			toUrl,
		);
		expect(urls).toEqual(["/media/main.jpg", "/media/first.jpg", "/media/second.jpg"]);
	});

	it("falls back cleanly when only main_photo_url or neither is present", () => {
		expect(userPhotos({ main_photo_url: "only.jpg", photos: [] }, toUrl)).toEqual(["/media/only.jpg"]);
		expect(userPhotos({ main_photo_url: null, photos: [] }, toUrl)).toEqual([]);
	});
});

describe("fameMarks", () => {
	it("splits ratings into 5 full, half, or empty marks", () => {
		expect(fameMarks(0)).toEqual(["empty", "empty", "empty", "empty", "empty"]);
		expect(fameMarks(3.4)).toEqual(["full", "full", "full", "half", "empty"]);
		expect(fameMarks(4.8)).toEqual(["full", "full", "full", "full", "full"]);
		expect(fameMarks(-2)).toEqual(["empty", "empty", "empty", "empty", "empty"]);
		expect(fameMarks(9)).toEqual(["full", "full", "full", "full", "full"]);
	});
});
