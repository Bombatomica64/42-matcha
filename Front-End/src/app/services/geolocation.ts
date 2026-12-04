import { Injectable } from "@angular/core";
import type { GeoPoint } from "../../types/matcha";

/**
 * Browser GPS position. When the user refuses, nothing is sent: the server then places the
 * user approximately from their IP address at login.
 */
@Injectable({ providedIn: "root" })
export class Geolocation {
	current(): Promise<GeoPoint | null> {
		if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
		return new Promise((resolve) => {
			navigator.geolocation.getCurrentPosition(
				(pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
				() => resolve(null),
				{ enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
			);
		});
	}
}
