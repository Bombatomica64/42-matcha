import { signal } from "@angular/core";
import type { Paginated } from "../../../types/matcha";
import { apiErrorMessage } from "../../services/api";

/**
 * Accumulates the pages of a paginated endpoint for "load more" and infinite scroll.
 * `reset` starts over (new filters); stale responses from an older run are dropped.
 */
export class Pager<T> {
	readonly items = signal<T[]>([]);
	readonly total = signal<number | null>(null);
	readonly loading = signal(false);
	readonly hasMore = signal(false);
	readonly error = signal<string | null>(null);

	private page = 0;
	private run = 0;

	constructor(private readonly fetchPage: (page: number) => Promise<Paginated<T>>) {}

	reset(): Promise<void> {
		this.run++;
		this.page = 0;
		this.items.set([]);
		this.total.set(null);
		this.hasMore.set(false);
		this.loading.set(false);
		return this.next();
	}

	async next(): Promise<void> {
		if (this.loading()) return;
		const run = this.run;
		this.loading.set(true);
		this.error.set(null);
		try {
			const res = await this.fetchPage(this.page + 1);
			if (run !== this.run) return;
			this.page++;
			this.items.update((list) => [...list, ...res.data]);
			this.total.set(res.meta.total_items);
			this.hasMore.set(res.meta.has_next);
		} catch (err) {
			if (run === this.run) this.error.set(apiErrorMessage(err));
		} finally {
			if (run === this.run) this.loading.set(false);
		}
	}
}
