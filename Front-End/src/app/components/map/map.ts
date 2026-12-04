import { isPlatformBrowser } from "@angular/common";
import {
	ChangeDetectionStrategy,
	Component,
	type ElementRef,
	effect,
	inject,
	input,
	type OnDestroy,
	output,
	PLATFORM_ID,
	viewChild,
} from "@angular/core";
import type * as Leaflet from "leaflet";
import type { GeoPoint } from "../../../types/matcha";

const FALLBACK: GeoPoint = { latitude: 45.4642, longitude: 9.19 };

/**
 * OpenStreetMap with one marker. Click or drag to pick a point; an optional circle shows a
 * search radius. Leaflet loads lazily and only in the browser.
 */
@Component({
	selector: "app-map",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `<div #container class="map" [style.block-size]="height()"></div>`,
	styles: `
		:host {
			display: block;
		}
		.map {
			inline-size: 100%;
			border-radius: var(--radius-md);
			border: 1px solid var(--color-border);
			overflow: hidden;
			isolation: isolate;
		}
	`,
})
export class MapComponent implements OnDestroy {
	readonly point = input<GeoPoint | null>(null);
	readonly radiusKm = input<number | null>(null);
	readonly height = input("18rem");
	readonly editable = input(true);
	readonly pointChange = output<GeoPoint>();

	private readonly container = viewChild.required<ElementRef<HTMLDivElement>>("container");
	private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
	private leaflet: typeof Leaflet | null = null;
	private map: Leaflet.Map | null = null;
	private marker: Leaflet.Marker | null = null;
	private circle: Leaflet.Circle | null = null;
	private destroyed = false;
	private resizeTimer: ReturnType<typeof setTimeout> | undefined;

	constructor() {
		effect(() => {
			const point = this.point();
			const radius = this.radiusKm();
			if (!this.browser) return;
			if (!this.map) {
				void this.init(point ?? FALLBACK);
				return;
			}
			this.render(point, radius);
		});
	}

	ngOnDestroy(): void {
		this.destroyed = true;
		clearTimeout(this.resizeTimer);
		this.map?.remove();
		this.map = null;
	}

	private async init(start: GeoPoint): Promise<void> {
		if (this.leaflet) return;
		const L = await import("leaflet");
		if (this.destroyed || this.map) return;
		this.leaflet = L;
		L.Icon.Default.mergeOptions({
			// Leaflet prefixes these with a path guessed from its stylesheet; pin it instead.
			imagePath: "media/leaflet/",
			iconRetinaUrl: "marker-icon-2x.png",
			iconUrl: "marker-icon.png",
			shadowUrl: "marker-shadow.png",
		});
		const map = L.map(this.container().nativeElement).setView([start.latitude, start.longitude], 12);
		L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
			attribution: "&copy; OpenStreetMap contributors",
			maxZoom: 19,
		}).addTo(map);
		if (this.editable()) {
			map.on("click", (e: Leaflet.LeafletMouseEvent) => this.pick(e.latlng.lat, e.latlng.lng));
		}
		this.map = map;
		this.render(this.point(), this.radiusKm());
		// The container may have been laid out after creation (dialogs, tabs).
		this.resizeTimer = setTimeout(() => map.invalidateSize(), 150);
	}

	private render(point: GeoPoint | null, radiusKm: number | null): void {
		const L = this.leaflet;
		const map = this.map;
		if (!L || !map) return;
		if (!point) {
			this.marker?.remove();
			this.marker = null;
			this.circle?.remove();
			this.circle = null;
			return;
		}
		const latLng = L.latLng(point.latitude, point.longitude);
		if (!this.marker) {
			this.marker = L.marker(latLng, { draggable: this.editable(), keyboard: false }).addTo(map);
			this.marker.on("dragend", () => {
				const p = this.marker?.getLatLng();
				if (p) this.pick(p.lat, p.lng);
			});
			map.setView(latLng, map.getZoom());
		} else {
			this.marker.setLatLng(latLng);
		}
		if (radiusKm && radiusKm > 0) {
			if (!this.circle) this.circle = L.circle(latLng, { radius: radiusKm * 1000, weight: 1 }).addTo(map);
			this.circle.setLatLng(latLng).setRadius(radiusKm * 1000);
		} else {
			this.circle?.remove();
			this.circle = null;
		}
	}

	private pick(lat: number, lng: number): void {
		const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
		this.pointChange.emit({
			latitude: Math.round(lat * 1e6) / 1e6,
			longitude: Math.round(wrapped * 1e6) / 1e6,
		});
	}
}
