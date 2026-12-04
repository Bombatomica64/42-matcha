import { TestBed } from "@angular/core/testing";
import { ToastService } from "./toast";

describe("ToastService", () => {
	let toasts: ToastService;

	beforeEach(() => {
		vi.useFakeTimers();
		toasts = TestBed.inject(ToastService);
	});

	afterEach(() => vi.useRealTimers());

	it("shows a toast with a unique id, defaulting to info without a link", () => {
		toasts.show("one");
		toasts.show("two", "/x");
		const [a, b] = toasts.toasts();
		expect(a).toMatchObject({ text: "one", kind: "info", link: null });
		expect(b).toMatchObject({ text: "two", link: "/x" });
		expect(a.id).not.toBe(b.id);
	});

	it("marks success, love and error toasts", () => {
		toasts.success("saved");
		toasts.love("matched", "/chat/1");
		toasts.error("broke");
		expect(toasts.toasts().map((t) => t.kind)).toEqual(["success", "love", "error"]);
		expect(toasts.toasts()[1].link).toBe("/chat/1");
	});

	it("keeps at most four, dropping the oldest", () => {
		for (const n of [1, 2, 3, 4, 5, 6]) toasts.show(`t${n}`);
		expect(toasts.toasts().map((t) => t.text)).toEqual(["t3", "t4", "t5", "t6"]);
	});

	it("dismisses one toast by id", () => {
		toasts.show("a");
		toasts.show("b");
		toasts.dismiss(toasts.toasts()[0].id);
		expect(toasts.toasts().map((t) => t.text)).toEqual(["b"]);
	});

	it("dismisses itself after five seconds", () => {
		toasts.show("a");
		vi.advanceTimersByTime(4999);
		expect(toasts.toasts()).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(toasts.toasts()).toHaveLength(0);
	});

	it("holds the countdown while pointed at, then resumes with the time it had left", () => {
		toasts.show("a");
		const id = toasts.toasts()[0].id;
		vi.advanceTimersByTime(3000);
		toasts.hold(id, "pointer");
		expect(toasts.toasts()[0].paused).toBe(true);
		vi.advanceTimersByTime(60_000);
		expect(toasts.toasts()).toHaveLength(1);
		toasts.release(id, "pointer");
		expect(toasts.toasts()[0].paused).toBe(false);
		vi.advanceTimersByTime(1999);
		expect(toasts.toasts()).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(toasts.toasts()).toHaveLength(0);
	});

	it("stays held until both pointer and focus have left", () => {
		toasts.show("a");
		const id = toasts.toasts()[0].id;
		toasts.hold(id, "pointer");
		toasts.hold(id, "focus");
		toasts.release(id, "pointer");
		vi.advanceTimersByTime(10_000);
		expect(toasts.toasts()[0].paused).toBe(true);
		toasts.release(id, "focus");
		vi.advanceTimersByTime(5000);
		expect(toasts.toasts()).toHaveLength(0);
	});

	it("ignores holds on toasts that are already gone", () => {
		toasts.show("a");
		const id = toasts.toasts()[0].id;
		toasts.dismiss(id);
		toasts.hold(id, "pointer");
		toasts.release(id, "pointer");
		expect(toasts.toasts()).toHaveLength(0);
	});
});
