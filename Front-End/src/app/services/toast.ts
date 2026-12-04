import { Injectable, signal } from "@angular/core";

export type ToastKind = "info" | "success" | "error" | "love";

export interface Toast {
	id: number;
	text: string;
	kind: ToastKind;
	link: string | null;
	/** True while the reader is pointing at or focused inside it; the countdown is held. */
	paused: boolean;
}

/** Why a toast's countdown is held. Both must be released before it runs again. */
export type ToastHold = "pointer" | "focus";

/** How long a toast stays up; the countdown bar in `Toasts` uses the same duration. */
export const TOAST_LIFETIME_MS = 5000;

interface Countdown {
	remaining: number;
	startedAt: number;
	timer: ReturnType<typeof setTimeout> | null;
	holds: Set<ToastHold>;
}

/** Short-lived messages shown in the corner of the page. */
@Injectable({ providedIn: "root" })
export class ToastService {
	private nextId = 1;
	private readonly items = signal<Toast[]>([]);
	private readonly countdowns = new Map<number, Countdown>();
	readonly toasts = this.items.asReadonly();

	show(text: string, link: string | null = null, kind: ToastKind = "info"): void {
		const toast: Toast = { id: this.nextId++, text, kind, link, paused: false };
		const list = this.items();
		for (const dropped of list.slice(0, Math.max(0, list.length - 3))) this.clear(dropped.id);
		this.items.set([...list.slice(-3), toast]);
		const countdown: Countdown = {
			remaining: TOAST_LIFETIME_MS,
			startedAt: 0,
			timer: null,
			holds: new Set(),
		};
		this.countdowns.set(toast.id, countdown);
		this.run(toast.id, countdown);
	}

	/** Holds the countdown of one toast; it keeps the time it had left. */
	hold(id: number, reason: ToastHold): void {
		const countdown = this.countdowns.get(id);
		if (!countdown) return;
		countdown.holds.add(reason);
		if (countdown.timer === null) return;
		clearTimeout(countdown.timer);
		countdown.timer = null;
		countdown.remaining = Math.max(0, countdown.remaining - (Date.now() - countdown.startedAt));
		this.setPaused(id, true);
	}

	/** Releases one hold; once none is left the countdown resumes with the time it had left. */
	release(id: number, reason: ToastHold): void {
		const countdown = this.countdowns.get(id);
		if (!countdown) return;
		countdown.holds.delete(reason);
		if (countdown.holds.size > 0 || countdown.timer !== null) return;
		this.setPaused(id, false);
		this.run(id, countdown);
	}

	success(text: string): void {
		this.show(text, null, "success");
	}

	love(text: string, link: string | null = null): void {
		this.show(text, link, "love");
	}

	error(text: string): void {
		this.show(text, null, "error");
	}

	dismiss(id: number): void {
		this.clear(id);
		this.items.update((list) => list.filter((t) => t.id !== id));
	}

	private run(id: number, countdown: Countdown): void {
		countdown.startedAt = Date.now();
		countdown.timer = setTimeout(() => this.dismiss(id), countdown.remaining);
	}

	private clear(id: number): void {
		const countdown = this.countdowns.get(id);
		if (countdown?.timer != null) clearTimeout(countdown.timer);
		this.countdowns.delete(id);
	}

	private setPaused(id: number, paused: boolean): void {
		this.items.update((list) => list.map((t) => (t.id === id ? { ...t, paused } : t)));
	}
}
