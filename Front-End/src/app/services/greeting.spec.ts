import { timeGreeting } from "./greeting";

const atHour = (hour: number) => new Date(2026, 4, 15, hour, 30, 0);

describe("timeGreeting", () => {
	it.each([
		[5, "Good morning"],
		[11, "Good morning"],
		[12, "Good afternoon"],
		[17, "Good afternoon"],
		[18, "Good evening"],
		[21, "Good evening"],
		[22, "Up late?"],
		[0, "Up late?"],
		[4, "Up late?"],
	])("greets appropriately at hour %i without a name", (hour, expected) => {
		expect(timeGreeting(null, atHour(hour))).toBe(expected);
	});

	it.each([
		[8, "Ada", "Good morning, Ada"],
		[14, "  Ada  ", "Good afternoon, Ada"],
		[19, "Ada", "Good evening, Ada"],
		[23, "Ada", "Up late, Ada?"],
	])("includes a trimmed first name at hour %i", (hour, name, expected) => {
		expect(timeGreeting(name, atHour(hour))).toBe(expected);
	});

	it("ignores blank names and accepts the default clock", () => {
		expect(timeGreeting("   ", atHour(9))).toBe("Good morning");
		expect(timeGreeting()).toMatch(/^(Good (morning|afternoon|evening)|Up late\?)$/);
	});
});
