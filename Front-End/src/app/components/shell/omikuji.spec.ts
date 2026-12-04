import { describe, expect, it } from "vitest";
import { FORTUNES, nextFortuneIndex } from "./omikuji";

describe("omikuji", () => {
	it("cycles cleanly without repeating the current fortune", () => {
		expect(FORTUNES.length).toBeGreaterThanOrEqual(5);
		const first = nextFortuneIndex(null);
		expect(first).toBeGreaterThanOrEqual(0);
		expect(first).toBeLessThan(FORTUNES.length);
		expect(nextFortuneIndex(first)).not.toBe(first);
		expect(nextFortuneIndex(FORTUNES.length - 1)).toBe(0);
	});
});
