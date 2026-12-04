import { Injectable, signal } from "@angular/core";

export type ToastKind = "info" | "success" | "error" | "love";

export interface Toast {
	id: number;
	text: string;
	kind: ToastKind;
	link: string | null;
}

/** Short-lived messages shown in the corner of the page. */
@Injectable({ providedIn: "root" })
export class ToastService {
	private nextId = 1;
	private readonly items = signal<Toast[]>([]);
	readonly toasts = this.items.asReadonly();

	show(text: string, link: string | null = null, kind: ToastKind = "info"): void {
		const toast: Toast = { id: this.nextId++, text, kind, link };
		this.items.update((list) => [...list.slice(-3), toast]);
		setTimeout(() => this.dismiss(toast.id), 5000);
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
		this.items.update((list) => list.filter((t) => t.id !== id));
	}
}
