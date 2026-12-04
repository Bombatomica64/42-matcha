import {
	afterNextRender,
	Component,
	DestroyRef,
	type ElementRef,
	inject,
	signal,
	ViewEncapsulation,
	viewChild,
} from "@angular/core";
import { Router } from "@angular/router";
import type * as Leaflet from "leaflet";
import { Api, apiErrorMessage } from "../../services/api";
import {
	type LatLngLiteral,
	type MapBox,
	type UserMapPoint,
	UsersMapApi,
} from "../../services/users-map-api";
import { type LeafletModule, loadLeaflet } from "../../utils/leaflet";

/** Fallback view when the caller has no position at all (Paris, country zoom). */
const FALLBACK_CENTER: Leaflet.LatLngTuple = [48.8566, 2.3522];
const FETCH_DEBOUNCE_MS = 350;
const MAX_MARKERS = 1000;
/** Markers closer than this many screen pixels merge into one cluster. */
const CLUSTER_CELL_PX = 56;

interface Cluster {
	points: UserMapPoint[];
	latitude: number;
	longitude: number;
}

/**
 * Group points that fall in the same screen-space grid cell at the current zoom.
 * Cheap, dependency-free clustering: good enough for the 1000 markers the page shows.
 */
export function clusterPoints(
	points: readonly UserMapPoint[],
	project: (p: UserMapPoint) => { x: number; y: number },
	cellPx: number,
): Cluster[] {
	const cells = new Map<string, UserMapPoint[]>();
	for (const point of points) {
		const { x, y } = project(point);
		const key = `${Math.floor(x / cellPx)}:${Math.floor(y / cellPx)}`;
		const bucket = cells.get(key);
		if (bucket) bucket.push(point);
		else cells.set(key, [point]);
	}
	return [...cells.values()].map((group) => ({
		points: group,
		latitude: group.reduce((s, p) => s + p.latitude, 0) / group.length,
		longitude: group.reduce((s, p) => s + p.longitude, 0) / group.length,
	}));
}

/** Leaflet bounds -> one or two valid boxes (a view across the antimeridian is split). */
export function boundsToBoxes(
	south: number,
	west: number,
	north: number,
	east: number,
): MapBox[] {
	const s = Math.max(-90, south);
	const n = Math.min(90, north);
	if (n <= s) return [];
	if (east - west >= 360) return [{ south: s, north: n, west: -180, east: 180 }];
	const wrap = (lng: number): number => ((((lng + 180) % 360) + 360) % 360) - 180;
	const w = wrap(west);
	const e = wrap(east);
	if (w < e) return [{ south: s, north: n, west: w, east: e }];
	return [
		{ south: s, north: n, west: w, east: 180 },
		{ south: s, north: n, west: -180, east: e },
	].filter((b) => b.west < b.east);
}

@Component({
	selector: "app-users-map",
	templateUrl: "./users-map.html",
	styleUrl: "./users-map.scss",
	// Leaflet builds the markers and popups outside Angular's view; the SCSS scopes itself
	// under the app-users-map element instead.
	encapsulation: ViewEncapsulation.None,
})
export class UsersMap {
	private readonly api = inject(Api);
	private readonly usersMap = inject(UsersMapApi);
	private readonly router = inject(Router);
	private readonly destroyRef = inject(DestroyRef);
	private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>("mapEl");

	readonly loading = signal(false);
	readonly visibleCount = signal(0);
	readonly truncated = signal(false);
	readonly status = signal<string | null>(null);
	readonly locating = signal(false);
	/** When on, a "Locate me" fix is also saved as the profile location. */
	readonly saveLocation = signal(false);

	private L: LeafletModule | null = null;
	private map: Leaflet.Map | null = null;
	private markersLayer: Leaflet.LayerGroup | null = null;
	private selfMarker: Leaflet.Marker | null = null;
	private accuracyCircle: Leaflet.Circle | null = null;
	private points: UserMapPoint[] = [];
	private debounceTimer: ReturnType<typeof setTimeout> | null = null;
	/** Bumped on every fetch so a slower, older response cannot overwrite a newer one. */
	private fetchSeq = 0;

	constructor() {
		// Leaflet needs a real DOM: initialise after the first browser render only.
		afterNextRender(() => {
			void this.init();
		});
		this.destroyRef.onDestroy(() => this.teardown());
	}

	toggleSaveLocation(event: Event): void {
		this.saveLocation.set((event.target as HTMLInputElement).checked);
	}

	/** Precise position from the browser (GPS where available), on demand. */
	locateMe(): void {
		if (typeof navigator === "undefined" || !navigator.geolocation) {
			this.status.set("Your browser does not support geolocation.");
			return;
		}
		this.locating.set(true);
		this.status.set("Locating…");
		navigator.geolocation.getCurrentPosition(
			(position) => {
				this.locating.set(false);
				const here = {
					latitude: position.coords.latitude,
					longitude: position.coords.longitude,
				};
				this.showSelf(here, position.coords.accuracy);
				this.map?.setView([here.latitude, here.longitude], Math.max(this.map.getZoom(), 14));
				if (this.saveLocation()) void this.persistLocation(here);
				else this.status.set(`Located within about ${Math.round(position.coords.accuracy)} m.`);
			},
			(error) => {
				this.locating.set(false);
				this.status.set(
					error.code === error.PERMISSION_DENIED
						? "Location permission denied. The map uses your profile location."
						: "Could not get your position. Try again outdoors or check your device settings.",
				);
			},
			{ enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
		);
	}

	private async persistLocation(location: LatLngLiteral): Promise<void> {
		this.status.set("Saving your location…");
		try {
			await this.usersMap.saveOwnLocation(location);
			this.status.set("Your profile location was updated.");
		} catch (error) {
			this.status.set(apiErrorMessage(error, "Could not save your location. Please try again."));
		}
	}

	private async init(): Promise<void> {
		const L = await loadLeaflet();
		if (this.map) return;
		this.L = L;
		this.map = L.map(this.mapEl().nativeElement, {
			center: FALLBACK_CENTER,
			zoom: 5,
			worldCopyJump: true,
			zoomControl: true,
		});
		L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
			maxZoom: 19,
			attribution: "&copy; OpenStreetMap contributors",
		}).addTo(this.map);
		this.markersLayer = L.layerGroup().addTo(this.map);
		this.map.on("moveend", () => this.scheduleFetch());
		this.map.on("zoomend", () => this.renderMarkers());
		// The container may still be settling its height on first paint.
		setTimeout(() => this.map?.invalidateSize(), 0);

		let location: LatLngLiteral | null;
		try {
			location = await this.usersMap.ownLocation();
		} catch (error) {
			this.status.set(apiErrorMessage(error, "Could not load your profile location."));
			this.scheduleFetch();
			return;
		}
		if (location) {
			this.showSelf(location, null);
			this.map?.setView([location.latitude, location.longitude], 13);
		} else {
			this.scheduleFetch();
		}
		void this.useGrantedGeolocation();
	}

	/** Centre on the live position only when the user already allowed it: never prompt on load. */
	private async useGrantedGeolocation(): Promise<void> {
		if (typeof navigator === "undefined" || !navigator.permissions || !navigator.geolocation) {
			return;
		}
		try {
			const permission = await navigator.permissions.query({ name: "geolocation" });
			if (permission.state !== "granted") return;
		} catch {
			return;
		}
		navigator.geolocation.getCurrentPosition(
			(position) => {
				const here = {
					latitude: position.coords.latitude,
					longitude: position.coords.longitude,
				};
				this.showSelf(here, position.coords.accuracy);
				this.map?.setView([here.latitude, here.longitude], this.map.getZoom());
			},
			() => undefined,
			{ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
		);
	}

	private showSelf(location: LatLngLiteral, accuracy: number | null): void {
		const L = this.L;
		const map = this.map;
		if (!L || !map) return;
		const latLng: Leaflet.LatLngTuple = [location.latitude, location.longitude];
		if (!this.selfMarker) {
			const dot = document.createElement("span");
			dot.className = "map-self";
			dot.setAttribute("aria-label", "Your position");
			this.selfMarker = L.marker(latLng, {
				icon: L.divIcon({ html: dot, className: "map-divicon", iconSize: [22, 22] }),
				zIndexOffset: 1000,
				keyboard: false,
				title: "You",
			}).addTo(map);
		} else {
			this.selfMarker.setLatLng(latLng);
		}
		this.accuracyCircle?.remove();
		this.accuracyCircle =
			accuracy && accuracy > 0
				? L.circle(latLng, {
						radius: accuracy,
						weight: 1,
						className: "map-accuracy",
						interactive: false,
					}).addTo(map)
				: null;
	}

	private scheduleFetch(): void {
		if (this.debounceTimer) clearTimeout(this.debounceTimer);
		this.debounceTimer = setTimeout(() => void this.fetchVisible(), FETCH_DEBOUNCE_MS);
	}

	private async fetchVisible(): Promise<void> {
		const map = this.map;
		if (!map) return;
		const b = map.getBounds();
		const boxes = boundsToBoxes(b.getSouth(), b.getWest(), b.getNorth(), b.getEast());
		if (boxes.length === 0) return;
		const seq = ++this.fetchSeq;
		this.loading.set(true);
		try {
			const response = await this.usersMap.usersInBoxes(boxes, MAX_MARKERS);
			if (seq !== this.fetchSeq) return;
			this.points = response.data;
			this.truncated.set(response.truncated);
			this.visibleCount.set(response.data.length);
			this.renderMarkers();
		} catch (error) {
			if (seq !== this.fetchSeq) return;
			this.status.set(apiErrorMessage(error, "Could not load people for this area."));
		} finally {
			if (seq === this.fetchSeq) this.loading.set(false);
		}
	}

	private renderMarkers(): void {
		const L = this.L;
		const map = this.map;
		const layer = this.markersLayer;
		if (!L || !map || !layer) return;
		layer.clearLayers();
		const clusters = clusterPoints(
			this.points,
			(p) => map.latLngToLayerPoint([p.latitude, p.longitude]),
			CLUSTER_CELL_PX,
		);
		for (const cluster of clusters) {
			const latLng: Leaflet.LatLngTuple = [cluster.latitude, cluster.longitude];
			if (cluster.points.length === 1) {
				const [user] = cluster.points;
				L.marker(latLng, {
					icon: L.divIcon({
						html: this.avatarElement(user),
						className: "map-divicon",
						iconSize: [44, 44],
						iconAnchor: [22, 22],
						popupAnchor: [0, -22],
					}),
					title: user.name,
					alt: user.name,
				})
					.bindPopup(() => this.popupElement(user), { minWidth: 180, maxWidth: 240 })
					.addTo(layer);
			} else {
				const bubble = document.createElement("span");
				bubble.className = "map-cluster";
				bubble.textContent = String(cluster.points.length);
				const size = cluster.points.length >= 100 ? 52 : cluster.points.length >= 10 ? 44 : 38;
				const bounds = L.latLngBounds(cluster.points.map((p) => [p.latitude, p.longitude]));
				L.marker(latLng, {
					icon: L.divIcon({ html: bubble, className: "map-divicon", iconSize: [size, size] }),
					title: `${cluster.points.length} people`,
					alt: `${cluster.points.length} people`,
				})
					.on("click", () => {
						if (map.getZoom() >= map.getMaxZoom()) {
							map.setView(latLng, map.getMaxZoom());
						} else {
							map.fitBounds(bounds.pad(0.3), { maxZoom: map.getZoom() + 3 });
						}
					})
					.addTo(layer);
			}
		}
	}

	/** Marker DOM built with properties, never innerHTML: names and URLs are user data. */
	private avatarElement(user: UserMapPoint): HTMLElement {
		const wrap = document.createElement("span");
		wrap.className = user.online_status ? "map-avatar is-online" : "map-avatar";
		const photo = this.api.mediaUrl(user.main_photo_url);
		if (photo) {
			const img = document.createElement("img");
			img.src = photo;
			img.alt = "";
			img.loading = "lazy";
			img.decoding = "async";
			wrap.append(img);
		} else {
			wrap.textContent = user.name.slice(0, 1).toUpperCase();
		}
		return wrap;
	}

	private popupElement(user: UserMapPoint): HTMLElement {
		const card = document.createElement("a");
		card.className = "map-popup";
		card.href = `/users/${encodeURIComponent(user.id)}`;
		card.addEventListener("click", (event) => {
			event.preventDefault();
			void this.router.navigate(["/users", user.id]);
		});

		const photo = this.api.mediaUrl(user.main_photo_url);
		if (photo) {
			const img = document.createElement("img");
			img.className = "map-popup__photo";
			img.src = photo;
			img.alt = `Photo of ${user.name}`;
			card.append(img);
		}
		const title = document.createElement("strong");
		title.className = "map-popup__name";
		title.textContent = user.age !== null ? `${user.name}, ${user.age}` : user.name;
		const meta = document.createElement("span");
		meta.className = "map-popup__meta";
		meta.textContent = `★ ${user.fame_rating.toFixed(1)} · ${user.online_status ? "online" : "offline"}`;
		const cta = document.createElement("span");
		cta.className = "map-popup__cta";
		cta.textContent = "View profile →";
		card.append(title, meta, cta);
		return card;
	}

	private teardown(): void {
		if (this.debounceTimer) clearTimeout(this.debounceTimer);
		this.fetchSeq++;
		this.map?.off();
		this.map?.remove();
		this.map = null;
		this.markersLayer = null;
		this.selfMarker = null;
		this.accuracyCircle = null;
	}
}
