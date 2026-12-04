import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeService } from "./theme";

/** A controllable `prefers-color-scheme: dark` query. */
function fakeOs(dark: boolean) {
	const listeners = new Set<(e: MediaQueryListEvent) => void>();
	const query = {
		matches: dark,
		addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.add(fn),
		removeEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) =>
			listeners.delete(fn),
	};
	vi.stubGlobal(
		"matchMedia",
		vi.fn(() => query),
	);
	return {
		listeners,
		set(next: boolean) {
			query.matches = next;
			for (const fn of listeners) fn({ matches: next } as MediaQueryListEvent);
		},
	};
}

describe("ThemeService", () => {
	beforeEach(() => {
		localStorage.removeItem("matcha.theme");
		delete document.documentElement.dataset["theme"];
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		localStorage.removeItem("matcha.theme");
		delete document.documentElement.dataset["theme"];
	});

	it("follows the OS with nothing stored, and tracks OS changes live", () => {
		const os = fakeOs(false);
		const theme = TestBed.inject(ThemeService);
		expect(theme.mode()).toBe("light");
		expect(theme.followsSystem()).toBe(true);
		os.set(true);
		expect(theme.mode()).toBe("dark");
		expect(document.documentElement.dataset["theme"]).toBeUndefined();
	});

	it("stores a choice that differs from the OS and applies data-theme", () => {
		fakeOs(false);
		const theme = TestBed.inject(ThemeService);
		theme.toggle();
		expect(theme.mode()).toBe("dark");
		expect(theme.followsSystem()).toBe(false);
		expect(document.documentElement.dataset["theme"]).toBe("dark");
		expect(localStorage.getItem("matcha.theme")).toBe("dark");
	});

	it("forgets the stored choice when toggling back to the OS theme", () => {
		const os = fakeOs(false);
		const theme = TestBed.inject(ThemeService);
		theme.toggle();
		theme.toggle();
		expect(theme.mode()).toBe("light");
		expect(theme.followsSystem()).toBe(true);
		expect(localStorage.getItem("matcha.theme")).toBeNull();
		expect(document.documentElement.dataset["theme"]).toBeUndefined();
		os.set(true);
		expect(theme.mode()).toBe("dark");
	});

	it("keeps a stored choice when the OS changes", () => {
		const os = fakeOs(false);
		localStorage.setItem("matcha.theme", "dark");
		const theme = TestBed.inject(ThemeService);
		expect(theme.mode()).toBe("dark");
		expect(document.documentElement.dataset["theme"]).toBe("dark");
		os.set(false);
		expect(theme.mode()).toBe("dark");
	});

	it("stops listening to the OS when destroyed", () => {
		const os = fakeOs(false);
		TestBed.inject(ThemeService);
		expect(os.listeners.size).toBe(1);
		TestBed.resetTestingModule();
		expect(os.listeners.size).toBe(0);
	});
});
