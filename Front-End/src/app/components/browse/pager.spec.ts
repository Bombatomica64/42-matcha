import { HttpErrorResponse } from "@angular/common/http";
import type { Paginated } from "../../../types/matcha";
import { Pager } from "./pager";

function page(data: string[], hasNext: boolean, total = data.length): Paginated<string> {
	return {
		data,
		meta: {
			total_items: total,
			total_pages: hasNext ? 2 : 1,
			current_page: 1,
			per_page: data.length,
			has_previous: false,
			has_next: hasNext,
		},
	};
}

function deferred<T>() {
	let resolve!: (v: T) => void;
	let reject!: (e: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe("Pager", () => {
	it("accumulates pages, asking for the next page number each time", async () => {
		const asked: number[] = [];
		const pager = new Pager<string>(async (p) => {
			asked.push(p);
			return p === 1 ? page(["a", "b"], true, 3) : page(["c"], false, 3);
		});
		await pager.reset();
		expect(pager.items()).toEqual(["a", "b"]);
		expect(pager.total()).toBe(3);
		expect(pager.hasMore()).toBe(true);
		await pager.next();
		expect(pager.items()).toEqual(["a", "b", "c"]);
		expect(pager.hasMore()).toBe(false);
		expect(asked).toEqual([1, 2]);
	});

	it("ignores next() while a page is loading", async () => {
		const d = deferred<Paginated<string>>();
		const fetch = vi.fn(() => d.promise);
		const pager = new Pager<string>(fetch);
		const first = pager.next();
		expect(pager.loading()).toBe(true);
		await pager.next();
		expect(fetch).toHaveBeenCalledTimes(1);
		d.resolve(page(["a"], false));
		await first;
		expect(pager.loading()).toBe(false);
	});

	it("starts over on reset", async () => {
		const pager = new Pager<string>(async (p) => page([`p${p}`], true));
		await pager.reset();
		await pager.next();
		expect(pager.items()).toEqual(["p1", "p2"]);
		await pager.reset();
		expect(pager.items()).toEqual(["p1"]);
	});

	it("drops the answer of a run that a reset has made stale", async () => {
		const stale = deferred<Paginated<string>>();
		let calls = 0;
		const pager = new Pager<string>((p) => {
			calls++;
			return calls === 1 ? stale.promise : Promise.resolve(page([`fresh${p}`], false));
		});
		const first = pager.reset();
		await pager.reset();
		stale.resolve(page(["stale"], true));
		await first;
		expect(pager.items()).toEqual(["fresh1"]);
		expect(pager.hasMore()).toBe(false);
		expect(pager.loading()).toBe(false);
	});

	it("shows the server's message when a page fails, and keeps what it has", async () => {
		let fail = false;
		const pager = new Pager<string>(async () => {
			if (fail) {
				throw new HttpErrorResponse({ status: 400, error: { error: "E", message: "Bad filter" } });
			}
			return page(["a"], true);
		});
		await pager.reset();
		fail = true;
		await pager.next();
		expect(pager.error()).toBe("Bad filter");
		expect(pager.items()).toEqual(["a"]);
		expect(pager.loading()).toBe(false);
		fail = false;
		await pager.next();
		expect(pager.error()).toBeNull();
	});

	it("does not retry the failed page number as if it had succeeded", async () => {
		const asked: number[] = [];
		let fail = true;
		const pager = new Pager<string>(async (p) => {
			asked.push(p);
			if (fail) throw new Error("x");
			return page(["a"], false);
		});
		await pager.next();
		fail = false;
		await pager.next();
		expect(asked).toEqual([1, 1]);
	});

	it("does not report an error from a stale run", async () => {
		const stale = deferred<Paginated<string>>();
		let calls = 0;
		const pager = new Pager<string>(() => (++calls === 1 ? stale.promise : Promise.resolve(page(["ok"], false))));
		const first = pager.reset();
		await pager.reset();
		stale.reject(new Error("late"));
		await first;
		expect(pager.error()).toBeNull();
	});
});
