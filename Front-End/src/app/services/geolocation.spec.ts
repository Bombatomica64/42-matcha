import { TestBed } from "@angular/core/testing";
import { Geolocation } from "./geolocation";

function stubGeolocation(value: unknown): void {
	Object.defineProperty(navigator, "geolocation", { value, configurable: true });
}

describe("Geolocation", () => {
	afterEach(() => {
		Reflect.deleteProperty(navigator, "geolocation");
	});

	it("resolves with the coordinates the browser reports", async () => {
		stubGeolocation({
			getCurrentPosition: (ok: (p: unknown) => void) =>
				ok({ coords: { latitude: 45.1, longitude: 9.2 } }),
		});
		expect(await TestBed.inject(Geolocation).current()).toEqual({ latitude: 45.1, longitude: 9.2 });
	});

	it("resolves null when the user refuses", async () => {
		stubGeolocation({
			getCurrentPosition: (_ok: unknown, err: (e: unknown) => void) => err({ code: 1 }),
		});
		expect(await TestBed.inject(Geolocation).current()).toBeNull();
	});

	it("resolves null when the browser has no geolocation", async () => {
		stubGeolocation(undefined);
		expect(await TestBed.inject(Geolocation).current()).toBeNull();
	});

	it("asks for a low-accuracy, cacheable fix with a timeout", async () => {
		let options: unknown;
		stubGeolocation({
			getCurrentPosition: (ok: (p: unknown) => void, _e: unknown, o: unknown) => {
				options = o;
				ok({ coords: { latitude: 0, longitude: 0 } });
			},
		});
		await TestBed.inject(Geolocation).current();
		expect(options).toEqual({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 });
	});
});
