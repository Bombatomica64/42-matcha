import { describe, expect, it } from "vitest";
import { dayKey } from "../../utils/relative-date";
import { ICEBREAKERS, isGroupedWith, pickIcebreakers } from "./icebreakers";

describe("pickIcebreakers", () => {
	it("returns distinct prompts and wraps smoothly past the end of the deck", () => {
		const first = pickIcebreakers(0, 3);
		expect(first).toHaveLength(3);
		expect(new Set(first).size).toBe(3);

		const wrapped = pickIcebreakers(ICEBREAKERS.length - 1, 3);
		expect(wrapped).toEqual([ICEBREAKERS[ICEBREAKERS.length - 1], ICEBREAKERS[0], ICEBREAKERS[1]]);
	});
});

describe("isGroupedWith", () => {
	it("groups consecutive messages from the same sender within 5 minutes on the same day", () => {
		const a = { sender_id: "u1", created_at: new Date(2026, 11, 4, 10, 0).toISOString() };
		const b = { sender_id: "u1", created_at: new Date(2026, 11, 4, 10, 4).toISOString() };
		const c = { sender_id: "u1", created_at: new Date(2026, 11, 4, 10, 10).toISOString() };
		const d = { sender_id: "u2", created_at: new Date(2026, 11, 4, 10, 1).toISOString() };

		expect(dayKey(a.created_at)).toBe(dayKey(b.created_at));
		expect(isGroupedWith(a, b)).toBe(true);
		expect(isGroupedWith(a, c)).toBe(false);
		expect(isGroupedWith(a, d)).toBe(false);
		expect(isGroupedWith(undefined, a)).toBe(false);
	});
});
