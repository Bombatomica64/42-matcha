import {
	Component,
	computed,
	DestroyRef,
	type ElementRef,
	effect,
	inject,
	input,
	output,
	signal,
	viewChild,
} from "@angular/core";
import {
	centeredAspectCrop,
	type FilterSettings,
	filterString,
	fitWithin,
	IDENTITY_ORIENTATION,
	moveCrop,
	NEUTRAL_FILTERS,
	type Orientation,
	orientationMatrix,
	orientedSize,
	type Rect,
	resizeCrop,
	rotateBy,
	type Size,
} from "./photo-geometry";

type ExportFormat = "image/jpeg" | "image/webp";

interface AspectPreset {
	label: string;
	value: number | null;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS = 5;
const MAX_EXPORT_SIDE = 2048;
const PREVIEW_BOX: Size = { width: 560, height: 420 };

/** Bad client-side input, shown next to the drop zone. Pure so it is easy to reuse/test. */
export function validatePhotoFile(file: File): string | null {
	if (!ACCEPTED_TYPES.includes(file.type)) return "Use a JPEG, PNG, WebP or GIF image.";
	if (file.size > MAX_FILE_BYTES) return "The image is larger than 5 MB.";
	if (file.size === 0) return "The file is empty.";
	return null;
}

/**
 * Drop zone + canvas editor (bonus): crop, rotate, flip and filters, then emits the edited image
 * as a JPEG/WebP `File`. The host (PhotoManager) uploads it and owns the gallery itself.
 */
@Component({
	selector: "app-photo-editor",
	templateUrl: "./photo-editor.html",
	styleUrl: "./photo-editor.css",
})
export class PhotoEditor {
	/** How many photos the user already has; adding is disabled at MAX_PHOTOS. */
	readonly photoCount = input.required<number>();
	/** True while the host is uploading the emitted file. */
	readonly busy = input(false);
	/** The edited image, ready for POST /photos. */
	readonly edited = output<File>();

	protected readonly maxPhotos = MAX_PHOTOS;
	protected readonly acceptAttr = ACCEPTED_TYPES.join(",");
	protected readonly aspectPresets: AspectPreset[] = [
		{ label: "Free", value: null },
		{ label: "1:1", value: 1 },
		{ label: "4:5", value: 4 / 5 },
		{ label: "3:4", value: 3 / 4 },
		{ label: "16:9", value: 16 / 9 },
	];
	protected readonly filterControls: { key: keyof FilterSettings; label: string; max: number }[] =
		[
			{ key: "brightness", label: "Brightness", max: 200 },
			{ key: "contrast", label: "Contrast", max: 200 },
			{ key: "saturate", label: "Saturation", max: 200 },
			{ key: "grayscale", label: "Grayscale", max: 100 },
			{ key: "sepia", label: "Sepia", max: 100 },
		];

	// Gallery
	protected readonly canAdd = computed(() => this.photoCount() < MAX_PHOTOS);

	// Editor input
	protected readonly dragOver = signal(false);
	protected readonly fileError = signal<string | null>(null);
	private readonly source = signal<{ image: CanvasImageSource; size: Size; close?: () => void } | null>(
		null,
	);
	protected readonly editing = computed(() => this.source() !== null);

	// Editor settings. TODO(signal-forms): move to a Signal Form once on Angular >= 21.
	protected readonly orientation = signal<Orientation>(IDENTITY_ORIENTATION);
	protected readonly aspect = signal<number | null>(null);
	protected readonly crop = signal<Rect>({ x: 0, y: 0, width: 0, height: 0 });
	protected readonly filters = signal<FilterSettings>(NEUTRAL_FILTERS);
	protected readonly format = signal<ExportFormat>("image/jpeg");
	protected readonly exportError = signal<string | null>(null);

	protected readonly cssFilter = computed(() => filterString(this.filters()));
	private readonly oriented = computed<Size>(() => {
		const src = this.source();
		return src ? orientedSize(src.size, this.orientation().rotation) : { width: 0, height: 0 };
	});
	/** Display pixels per oriented-image pixel. */
	private readonly scale = computed(() => {
		const o = this.oriented();
		if (!o.width || !o.height) return 1;
		return Math.min(PREVIEW_BOX.width / o.width, PREVIEW_BOX.height / o.height, 1);
	});
	protected readonly stageSize = computed<Size>(() => ({
		width: Math.round(this.oriented().width * this.scale()),
		height: Math.round(this.oriented().height * this.scale()),
	}));
	protected readonly cropBox = computed(() => {
		const c = this.crop();
		const k = this.scale();
		return { left: c.x * k, top: c.y * k, width: c.width * k, height: c.height * k };
	});
	protected readonly cropLabel = computed(() => {
		const c = this.crop();
		return `${Math.round(c.width)} × ${Math.round(c.height)}`;
	});

	private readonly previewCanvas = viewChild<ElementRef<HTMLCanvasElement>>("preview");
	private dragStart: { mode: "move" | "resize"; x: number; y: number; rect: Rect } | null = null;

	constructor() {
		// Redraw the oriented preview when the image or its orientation changes.
		effect(() => {
			const canvas = this.previewCanvas()?.nativeElement;
			const src = this.source();
			if (!canvas || !src) return;
			const stage = this.stageSize();
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			canvas.width = Math.round(stage.width * dpr);
			canvas.height = Math.round(stage.height * dpr);
			const ctx = canvas.getContext("2d");
			if (!ctx) return;
			const k = this.scale() * dpr;
			ctx.setTransform(k, 0, 0, k, 0, 0);
			ctx.transform(...orientationMatrix(src.size, this.orientation()));
			ctx.drawImage(src.image, 0, 0);
		});

		inject(DestroyRef).onDestroy(() => this.source()?.close?.());
	}

	// --- drop zone ---

	protected onDragOver(ev: DragEvent): void {
		ev.preventDefault();
		if (ev.dataTransfer) ev.dataTransfer.dropEffect = this.canAdd() ? "copy" : "none";
		this.dragOver.set(true);
	}

	protected onDragLeave(ev: DragEvent): void {
		const related = ev.relatedTarget as Node | null;
		if (!related || !(ev.currentTarget as HTMLElement).contains(related)) this.dragOver.set(false);
	}

	protected onDrop(ev: DragEvent): void {
		ev.preventDefault();
		this.dragOver.set(false);
		const file = ev.dataTransfer?.files?.[0];
		if (file) void this.openFile(file);
	}

	protected onPick(ev: Event): void {
		const input = ev.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = ""; // allow picking the same file again
		if (file) void this.openFile(file);
	}

	private async openFile(file: File): Promise<void> {
		this.fileError.set(null);
		this.exportError.set(null);
		if (!this.canAdd()) {
			this.fileError.set(`You already have ${MAX_PHOTOS} photos. Remove one first.`);
			return;
		}
		const problem = validatePhotoFile(file);
		if (problem) {
			this.fileError.set(problem);
			return;
		}
		try {
			const decoded = await this.decode(file);
			this.source()?.close?.();
			this.source.set(decoded);
			this.orientation.set(IDENTITY_ORIENTATION);
			this.filters.set(NEUTRAL_FILTERS);
			this.aspect.set(null);
			this.crop.set(centeredAspectCrop(decoded.size, null));
		} catch {
			this.fileError.set("This file could not be read as an image.");
		}
	}

	private async decode(
		file: File,
	): Promise<{ image: CanvasImageSource; size: Size; close?: () => void }> {
		if (typeof createImageBitmap === "function") {
			const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
			return {
				image: bitmap,
				size: { width: bitmap.width, height: bitmap.height },
				close: () => bitmap.close(),
			};
		}
		const url = URL.createObjectURL(file);
		try {
			const img = new Image();
			img.src = url;
			await img.decode();
			return { image: img, size: { width: img.naturalWidth, height: img.naturalHeight } };
		} finally {
			URL.revokeObjectURL(url);
		}
	}

	// --- editing ---

	protected rotate(delta: 90 | -90): void {
		this.orientation.update((o) => ({ ...o, rotation: rotateBy(o.rotation, delta) }));
		this.crop.set(centeredAspectCrop(this.oriented(), this.aspect()));
	}

	protected flip(axis: "h" | "v"): void {
		this.orientation.update((o) =>
			axis === "h" ? { ...o, flipH: !o.flipH } : { ...o, flipV: !o.flipV },
		);
	}

	protected setAspect(value: number | null): void {
		this.aspect.set(value);
		this.crop.set(centeredAspectCrop(this.oriented(), value));
	}

	protected setFilter(key: keyof FilterSettings, ev: Event): void {
		const raw = Number((ev.target as HTMLInputElement).value);
		const max = this.filterControls.find((c) => c.key === key)?.max ?? 100;
		if (!Number.isFinite(raw)) return;
		this.filters.update((f) => ({ ...f, [key]: Math.min(Math.max(Math.round(raw), 0), max) }));
	}

	protected setFormat(ev: Event): void {
		const value = (ev.target as HTMLSelectElement).value;
		if (value === "image/jpeg" || value === "image/webp") this.format.set(value);
	}

	protected resetEdits(): void {
		this.orientation.set(IDENTITY_ORIENTATION);
		this.filters.set(NEUTRAL_FILTERS);
		this.aspect.set(null);
		this.crop.set(centeredAspectCrop(this.oriented(), null));
	}

	protected cancel(): void {
		this.source()?.close?.();
		this.source.set(null);
		this.exportError.set(null);
	}

	protected onCropPointerDown(ev: PointerEvent, mode: "move" | "resize"): void {
		ev.preventDefault();
		ev.stopPropagation();
		(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
		this.dragStart = { mode, x: ev.clientX, y: ev.clientY, rect: this.crop() };
	}

	protected onCropPointerMove(ev: PointerEvent): void {
		const start = this.dragStart;
		if (!start) return;
		const k = this.scale();
		const dx = (ev.clientX - start.x) / k;
		const dy = (ev.clientY - start.y) / k;
		const bounds = this.oriented();
		this.crop.set(
			start.mode === "move"
				? moveCrop(start.rect, dx, dy, bounds)
				: resizeCrop(start.rect, dx, dy, bounds, this.aspect()),
		);
	}

	protected onCropPointerUp(): void {
		this.dragStart = null;
	}

	/** Arrow keys move the crop; Shift + arrows resize it. */
	protected onCropKey(ev: KeyboardEvent): void {
		const step = Math.max(1, Math.round(10 / this.scale()));
		const delta: Record<string, [number, number]> = {
			ArrowLeft: [-step, 0],
			ArrowRight: [step, 0],
			ArrowUp: [0, -step],
			ArrowDown: [0, step],
		};
		const d = delta[ev.key];
		if (!d) return;
		ev.preventDefault();
		const bounds = this.oriented();
		this.crop.update((c) =>
			ev.shiftKey
				? resizeCrop(c, d[0], d[1], bounds, this.aspect())
				: moveCrop(c, d[0], d[1], bounds),
		);
	}

	// --- export & upload ---

	private async exportBlob(): Promise<Blob> {
		const src = this.source();
		if (!src) throw new Error("No image");
		const crop = this.crop();
		const out = fitWithin({ width: crop.width, height: crop.height }, MAX_EXPORT_SIDE);
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, out.width);
		canvas.height = Math.max(1, out.height);
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas unavailable");
		const format = this.format();
		if (format === "image/jpeg") {
			// JPEG has no alpha: flatten transparent PNG/GIF areas onto white.
			ctx.fillStyle = "#fff";
			ctx.fillRect(0, 0, canvas.width, canvas.height);
		}
		ctx.filter = this.cssFilter();
		ctx.scale(canvas.width / crop.width, canvas.height / crop.height);
		ctx.translate(-crop.x, -crop.y);
		ctx.transform(...orientationMatrix(src.size, this.orientation()));
		ctx.drawImage(src.image, 0, 0);

		const toBlob = (type: ExportFormat) =>
			new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
		let blob = await toBlob(format);
		// Browsers without a WebP encoder silently return PNG: fall back to JPEG.
		if (!blob || blob.type !== format) blob = await toBlob("image/jpeg");
		if (!blob) throw new Error("Export failed");
		return blob;
	}

	/** Export the edited image and hand it to the host; the editor closes once it is sent. */
	protected async save(): Promise<void> {
		if (this.busy() || !this.canAdd()) return;
		this.exportError.set(null);
		try {
			const blob = await this.exportBlob();
			if (blob.size > MAX_FILE_BYTES) {
				this.exportError.set("The edited image is larger than 5 MB. Crop it or use WebP.");
				return;
			}
			const ext = blob.type === "image/webp" ? "webp" : "jpg";
			this.edited.emit(new File([blob], `photo.${ext}`, { type: blob.type }));
			this.cancel();
		} catch {
			this.exportError.set("The image could not be exported. Try another file.");
		}
	}
}
