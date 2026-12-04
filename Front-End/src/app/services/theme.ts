import { isPlatformBrowser } from "@angular/common";
import { Injectable, inject, PLATFORM_ID, signal } from "@angular/core";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "matcha.theme";

/**
 * Tea-house lighting: Shoji (day) and Koicha (night).
 * Follows the OS preference until the user switches it, then remembers their choice in this browser.
 */
@Injectable({ providedIn: "root" })
export class ThemeService {
	private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly current = signal<ThemeMode>(this.initialMode());

	/** Active visual mode (`"light"` or `"dark"`). */
	readonly mode = this.current.asReadonly();

	constructor() {
		if (!this.browser) return;
		const saved = this.readSaved();
		if (saved) this.applyAttribute(saved);
	}

	toggle(): void {
		const next: ThemeMode = this.current() === "dark" ? "light" : "dark";
		this.set(next);
	}

	set(mode: ThemeMode): void {
		this.current.set(mode);
		if (!this.browser) return;
		this.applyAttribute(mode);
		try {
			localStorage.setItem(STORAGE_KEY, mode);
		} catch {
			// Storage may be unavailable; the chosen theme still applies for this session.
		}
	}

	private initialMode(): ThemeMode {
		if (!this.browser) return "light";
		const saved = this.readSaved();
		if (saved) return saved;
		return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches
			? "dark"
			: "light";
	}

	private readSaved(): ThemeMode | null {
		try {
			const v = localStorage.getItem(STORAGE_KEY);
			return v === "light" || v === "dark" ? v : null;
		} catch {
			return null;
		}
	}

	private applyAttribute(mode: ThemeMode): void {
		document.documentElement.dataset["theme"] = mode;
	}
}
