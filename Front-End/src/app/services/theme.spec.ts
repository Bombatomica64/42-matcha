import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ThemeService } from "./theme";

describe("ThemeService", () => {
	beforeEach(() => {
		localStorage.removeItem("matcha.theme");
		delete document.documentElement.dataset["theme"];
	});

	afterEach(() => {
		localStorage.removeItem("matcha.theme");
		delete document.documentElement.dataset["theme"];
	});

	it("toggles between light and dark, updates data-theme, and persists the choice", () => {
		const theme = TestBed.inject(ThemeService);
		const first = theme.mode();
		theme.toggle();
		const second = first === "dark" ? "light" : "dark";
		expect(theme.mode()).toBe(second);
		expect(document.documentElement.dataset["theme"]).toBe(second);
		expect(localStorage.getItem("matcha.theme")).toBe(second);
	});

	it("restores a previously saved preference on startup", () => {
		localStorage.setItem("matcha.theme", "dark");
		const theme = TestBed.inject(ThemeService);
		expect(theme.mode()).toBe("dark");
		expect(document.documentElement.dataset["theme"]).toBe("dark");
	});
});
