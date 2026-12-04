import { isPlatformBrowser } from "@angular/common";
import { computed, DestroyRef, Injectable, inject, PLATFORM_ID, signal } from "@angular/core";

export type ThemeMode = "light" | "dark";

/** Also read by the inline script in index.html, which applies it before first paint. */
const STORAGE_KEY = "matcha.theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Tea-house lighting: Shoji (day) and Koicha (night).
 * Follows the OS preference, live, until the user picks the other one. Picking the theme the
 * OS already asks for forgets the stored choice, so the page goes back to following the OS.
 */
@Injectable({ providedIn: "root" })
export class ThemeService {
	private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly osDark = signal(false);
	private readonly saved = signal<ThemeMode | null>(null);

	/** Active visual mode (`"light"` or `"dark"`). */
	readonly mode = computed<ThemeMode>(() => this.saved() ?? (this.osDark() ? "dark" : "light"));

	/** True while no choice is stored and the theme follows the OS. */
	readonly followsSystem = computed(() => this.saved() === null);

	constructor() {
		if (!this.browser) return;
		this.saved.set(this.readSaved());
		this.applyAttribute(this.saved());
		if (typeof matchMedia !== "function") return;
		const query = matchMedia(DARK_QUERY);
		this.osDark.set(query.matches);
		const onChange = (event: MediaQueryListEvent) => this.osDark.set(event.matches);
		query.addEventListener("change", onChange);
		inject(DestroyRef).onDestroy(() => query.removeEventListener("change", onChange));
	}

	toggle(): void {
		this.set(this.mode() === "dark" ? "light" : "dark");
	}

	set(mode: ThemeMode): void {
		const osMode: ThemeMode = this.osDark() ? "dark" : "light";
		const choice = mode === osMode ? null : mode;
		this.saved.set(choice);
		if (!this.browser) return;
		this.applyAttribute(choice);
		try {
			if (choice) localStorage.setItem(STORAGE_KEY, choice);
			else localStorage.removeItem(STORAGE_KEY);
		} catch {
			// Storage may be unavailable; the chosen theme still applies for this session.
		}
	}

	private readSaved(): ThemeMode | null {
		try {
			const v = localStorage.getItem(STORAGE_KEY);
			return v === "light" || v === "dark" ? v : null;
		} catch {
			return null;
		}
	}

	private applyAttribute(mode: ThemeMode | null): void {
		const root = document.documentElement;
		if (mode) root.dataset["theme"] = mode;
		else delete root.dataset["theme"];
	}
}
