import { describe, expect, it } from "vitest";
import { dayDividerLabel, dayKey, msUntilNextMidnight, relativeDateHint } from "./relative-date";

describe("dayKey", () => {
	it("matches timestamps on the same local day and rejects invalid input", () => {
		expect(dayKey(new Date(2026, 11, 4, 0, 1).toISOString())).toBe(
			dayKey(new Date(2026, 11, 4, 23, 59).toISOString()),
		);
		expect(dayKey("not a date")).toBe("");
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

	it("relabels a message once the day rolls over", () => {
		const iso = new Date(2026, 11, 4, 9, 0).toISOString();
		expect(dayDividerLabel(iso, new Date(2026, 11, 5, 0, 0, 1))).toBe("Yesterday");
	});
});

describe("msUntilNextMidnight", () => {
	it("counts down to the next local midnight", () => {
		expect(msUntilNextMidnight(new Date(2026, 11, 4, 23, 59, 0))).toBe(60_000);
	});
});

describe("relativeDateHint", () => {
	const now = new Date(2026, 11, 4, 14, 0);
	const at = (day: number) => new Date(2026, 11, day, 19, 0).toISOString();

	it("returns friendly countdowns for upcoming dates and null for past ones", () => {
		expect(relativeDateHint(new Date(2026, 11, 4, 12, 0).toISOString(), now)).toBeNull();
		expect(relativeDateHint(at(4), now)).toBe("Today");
		expect(relativeDateHint(at(5), now)).toBe("Tomorrow");
		expect(relativeDateHint(at(7), now)).toBe("In 3 days");
	});

	it("counts days up to 13 and whole weeks after, never rounding up", () => {
		expect(relativeDateHint(at(17), now)).toBe("In 13 days");
		expect(relativeDateHint(at(18), now)).toBe("In 2 weeks");
		expect(relativeDateHint(at(22), now)).toBe("In 2 weeks");
		expect(relativeDateHint(at(25), now)).toBe("In 3 weeks");
	});
});
