import { ageOn, birthDateProblem, normaliseTag, passwordProblem, TAG_PATTERN, USERNAME_PATTERN, yearsAgo } from "./rules";

const today = new Date(2026, 5, 15); // 15 June 2026

describe("ageOn", () => {
	it("counts full years, the day before and on the birthday", () => {
		expect(ageOn("2008-06-16", today)).toBe(17);
		expect(ageOn("2008-06-15", today)).toBe(18);
	});

	it("rejects impossible dates", () => {
		expect(ageOn("2001-02-30", today)).toBeNull();
		expect(ageOn("15/06/2001", today)).toBeNull();
	});
});

describe("birthDateProblem", () => {
	it("accepts adults and refuses minors and future dates", () => {
		expect(birthDateProblem("2000-01-01", today)).toBeNull();
		expect(birthDateProblem("2008-06-16", today)).toContain("18");
		expect(birthDateProblem("2030-01-01", today)).toContain("future");
	});

	it("lets the required rule handle an empty value", () => {
		expect(birthDateProblem("", today)).toBeNull();
	});
});

describe("passwordProblem", () => {
	it("follows the API policy", () => {
		expect(passwordProblem("Short1")).toContain("8");
		expect(passwordProblem("ALLUPPER123")).toContain("lower-case");
		expect(passwordProblem("alllower123")).toContain("upper-case");
		expect(passwordProblem("NoDigitsHere")).toContain("digit");
		expect(passwordProblem("Tr0ub4dor&3")).toBeNull();
	});

	it("refuses a password that contains the username, in any case", () => {
		expect(passwordProblem("Xx_Lorenzo_99", "lorenzo")).toContain("username");
		expect(passwordProblem("Tr0ub4dor&3", "lorenzo")).toBeNull();
	});
});

describe("patterns", () => {
	it("validates usernames like the API", () => {
		expect(USERNAME_PATTERN.test("jane_doe42")).toBe(true);
		expect(USERNAME_PATTERN.test("jd")).toBe(false);
		expect(USERNAME_PATTERN.test("jane doe")).toBe(false);
	});

	it("normalises and validates tags", () => {
		expect(normaliseTag("  #Vegan ")).toBe("vegan");
		expect(TAG_PATTERN.test(normaliseTag("#geek_42"))).toBe(true);
		expect(TAG_PATTERN.test(normaliseTag("no spaces"))).toBe(false);
	});
});

describe("yearsAgo", () => {
	it("formats the date for a date input", () => {
		expect(yearsAgo(18, today)).toBe("2008-06-15");
	});
});
