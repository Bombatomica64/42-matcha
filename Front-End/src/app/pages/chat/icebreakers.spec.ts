import { describe, expect, it } from "vitest";
import {
	dayDividerLabel,
	dayKey,
	ICEBREAKERS,
	isGroupedWith,
	pickIcebreakers,
	relativeDateHint,
} from "./icebreakers";

describe("pickIcebreakers", () => {
	it("returns distinct prompts and wraps smoothly past the end of the deck", () => {
		const first = pickIcebreakers(0, 3);
		expect(first).toHaveLength(3);
		expect(new Set(first).size).toBe(3);

		const wrapped = pickIcebreakers(ICEBREAKERS.length - 1, 3);
		expect(wrapped).toEqual([ICEBREAKERS[ICEBREAKERS.length - 1], ICEBREAKERS[0], ICEBREAKERS[1]]);
	});
});

describe("dayDividerLabel", () => {
	const now = new Date(2026, 11, 4, 18, 30); // 4 Dec 2026 local

	it("formats Today, Yesterday, same-year, and earlier-year dates", () => {
		expect(dayDividerLabel(new Date(2026, 11, 4, 9, 0).toISOString(), now)).toBe("Today");
		expect(dayDividerLabel(new Date(2026, 11, 3, 22, 0).toISOString(), now)).toBe("Yesterday");
		const olderSameYear = dayDividerLabel(new Date(2026, 9, 15, 12, 0).toISOString(), now);
		expect(olderSameYear).not.toContain("2026");
		const priorYear = dayDividerLabel(new Date(2025, 4, 10, 12, 0).toISOString(), now);
		expect(priorYear).toContain("2025");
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

describe("relativeDateHint", () => {
	const now = new Date(2026, 11, 4, 14, 0);

	it("returns friendly countdowns for upcoming dates and null for past ones", () => {
		expect(relativeDateHint(new Date(2026, 11, 4, 12, 0).toISOString(), now)).toBeNull();
		expect(relativeDateHint(new Date(2026, 11, 4, 19, 0).toISOString(), now)).toBe("Today");
		expect(relativeDateHint(new Date(2026, 11, 5, 19, 0).toISOString(), now)).toBe("Tomorrow");
		expect(relativeDateHint(new Date(2026, 11, 7, 19, 0).toISOString(), now)).toBe("In 3 days");
		expect(relativeDateHint(new Date(2026, 11, 25, 19, 0).toISOString(), now)).toBe("In 3 weeks");
	});
});
