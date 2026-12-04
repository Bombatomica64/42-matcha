import type { Paginated } from "../../../types/matcha";
import { SwipeQueue } from "./swipe-queue";

interface Card {
	id: string;
}

const cards = (...ids: string[]): Card[] => ids.map((id) => ({ id }));

function page(data: Card[], hasNext: boolean): Paginated<Card> {
	return {
		data,
		meta: {
			total_items: data.length,
			total_pages: hasNext ? 2 : 1,
			current_page: 1,
			per_page: data.length,
			has_previous: false,
			has_next: hasNext,
		},
	};
}

const ids = (queue: SwipeQueue<Card>) => queue.cards().map((c) => c.id);

describe("SwipeQueue", () => {
	it("refills from page 1 and skips cards already shown", async () => {
		// The server drops liked/passed people, so page 1 keeps returning whoever is left.
		const responses = [page(cards("a", "b", "c"), true), page(cards("c", "d"), false)];
		const fetch = vi.fn(async () => responses.shift() ?? page([], false));
		const queue = new SwipeQueue<Card>(fetch, 1);

		await queue.reset();
		expect(ids(queue)).toEqual(["a", "b", "c"]);

		queue.take();
		queue.take(); // one left: at the low-water mark, a refill starts
		await vi.waitFor(() => expect(queue.loading()).toBe(false));

		expect(fetch).toHaveBeenLastCalledWith(1);
		expect(ids(queue)).toEqual(["c", "d"]);
	});

	it("walks forward while a page brings nobody new, then reports the deck exhausted", async () => {
		const fetch = vi.fn(async (n: number) => (n === 1 ? page(cards("a"), true) : page(cards("b"), false)));
		const queue = new SwipeQueue<Card>(fetch, 0);

		await queue.reset();
		expect(ids(queue)).toEqual(["a"]);

		await queue.refill(); // page 1 repeats "a": go on to page 2
		expect(fetch.mock.calls.map(([n]) => n)).toEqual([1, 1, 2]);
		expect(ids(queue)).toEqual(["a", "b"]);

		await queue.refill();
		expect(queue.exhausted()).toBe(true);
	});

	it("puts a card back on top when the action failed or was undone", async () => {
		const queue = new SwipeQueue<Card>(async () => page(cards("a", "b"), false), 0);
		await queue.reset();

		const top = queue.take();
		expect(ids(queue)).toEqual(["b"]);
		queue.putBack(top as Card);
		expect(ids(queue)).toEqual(["a", "b"]);
	});

	it("drops responses that arrive after a reset", async () => {
		let release: (value: Paginated<Card>) => void = () => {};
		const slow = new Promise<Paginated<Card>>((resolve) => (release = resolve));
		const fetch = vi.fn().mockReturnValueOnce(slow).mockResolvedValueOnce(page(cards("new"), false));
		const queue = new SwipeQueue<Card>(fetch, 0);

		const first = queue.reset();
		const second = queue.reset();
		release(page(cards("stale"), false));
		await Promise.all([first, second]);

		expect(ids(queue)).toEqual(["new"]);
	});
});
