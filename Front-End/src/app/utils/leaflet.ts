export type LeafletModule = typeof import("leaflet");

let loaded: Promise<LeafletModule> | null = null;

/**
 * Load Leaflet in the browser only (it touches `window` at import time, so it must never
 * load during SSR) and fix the default marker icon once.
 *
 * The default icon breaks under the Angular builder: Leaflet derives the image folder from
 * its CSS url(), which the builder rewrites to a hashed `media/` file. angular.json copies
 * `node_modules/leaflet/dist/images` to `/leaflet/`; setting `imagePath` stops the detection
 * (Leaflet prefixes it to the default `marker-icon.png`, `marker-icon-2x.png`, `marker-shadow.png`).
 */
export function loadLeaflet(): Promise<LeafletModule> {
	loaded ??= import("leaflet").then((mod) => {
		const L = (mod as LeafletModule & { default?: LeafletModule }).default ?? mod;
		L.Icon.Default.imagePath = "/leaflet/";
		return L;
	});
	return loaded;
}
