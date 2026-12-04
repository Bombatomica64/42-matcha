import { signal } from "@angular/core";
import type { Paginated } from "../../../types/matcha";
import { apiErrorMessage } from "../../services/api";

/**
 * The cards waiting in the swipe deck. Discover drops people as soon as they are liked or passed,
 * so page offsets shift under us: a refill always starts again from page 1 and skips anyone
 * already shown, walking forward only while a page brings nobody new.
 */
export class SwipeQueue<T extends { id: string }> {
	readonly cards = signal<T[]>([]);
	readonly loading = signal(false);
	readonly error = signal<string | null>(null);
	/** No unseen profile is left for these filters. */
	readonly exhausted = signal(false);

	private readonly seen = new Set<string>();
	private run = 0;

	constructor(
		private readonly fetchPage: (page: number) => Promise<Paginated<T>>,
		private readonly lowWater = 3,
		private readonly maxPages = 5,
	) {}

	/** Start over, e.g. with new filters. */
	reset(): Promise<void> {
		this.run++;
		this.seen.clear();
		this.cards.set([]);
		this.exhausted.set(false);
		this.loading.set(false);
		return this.refill();
	}

	async refill(): Promise<void> {
		if (this.loading()) return;
		const run = this.run;
		this.loading.set(true);
		this.error.set(null);
		try {
			let added = 0;
			for (let page = 1; page <= this.maxPages; page++) {
				const res = await this.fetchPage(page);
				if (run !== this.run) return;
				const fresh = res.data.filter((card) => !this.seen.has(card.id));
				for (const card of fresh) this.seen.add(card.id);
				added += fresh.length;
				this.cards.update((cards) => [...cards, ...fresh]);
				if (added > 0 || !res.meta.has_next) break;
			}
			if (added === 0) this.exhausted.set(true);
		} catch (err) {
			if (run === this.run) this.error.set(apiErrorMessage(err));
		} finally {
			if (run === this.run) this.loading.set(false);
		}
	}

	/** Remove and return the top card, refilling in the background when few are left. */
	take(): T | undefined {
		const [top, ...rest] = this.cards();
		if (!top) return undefined;
		this.cards.set(rest);
		if (rest.length <= this.lowWater && !this.exhausted()) void this.refill();
		return top;
	}

	/** Put a card back on top (the action failed, or a pass was undone). */
	putBack(card: T): void {
		this.cards.update((cards) => [card, ...cards.filter((c) => c.id !== card.id)]);
		this.exhausted.set(false);
	}
}
