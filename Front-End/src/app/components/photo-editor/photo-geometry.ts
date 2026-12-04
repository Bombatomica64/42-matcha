/**
 * Pure geometry for the photo editor: orientation (rotate 90° steps + flips) and the crop
 * rectangle. Crop rectangles live in the pixel space of the *oriented* image.
 */

export type Rotation = 0 | 90 | 180 | 270;

export interface Size {
	width: number;
	height: number;
}

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Orientation {
	rotation: Rotation;
	flipH: boolean;
	flipV: boolean;
}

/** Canvas 2D transform: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export const IDENTITY_ORIENTATION: Orientation = { rotation: 0, flipH: false, flipV: false };

export function rotateBy(rotation: Rotation, delta: 90 | -90): Rotation {
	return ((((rotation + delta) % 360) + 360) % 360) as Rotation;
}

/** Size of the image once rotated: 90° and 270° swap width and height. */
export function orientedSize(source: Size, rotation: Rotation): Size {
	return rotation === 90 || rotation === 270
		? { width: source.height, height: source.width }
		: { width: source.width, height: source.height };
}

/**
 * Transform that draws the source image onto a canvas of `orientedSize`, rotated clockwise by
 * `rotation` and then flipped in screen space (so "flip horizontal" always mirrors left/right
 * as the user sees it).
 */
export function orientationMatrix(source: Size, o: Orientation): Matrix {
	const out = orientedSize(source, o.rotation);
	const rad = (o.rotation * Math.PI) / 180;
	// Exact values for right angles (avoid 6.1e-17 from Math.cos).
	const cos = Math.round(Math.cos(rad));
	const sin = Math.round(Math.sin(rad));
	const fx = o.flipH ? -1 : 1;
	const fy = o.flipV ? -1 : 1;
	const a = fx * cos;
	const c = -fx * sin;
	const b = fy * sin;
	const d = fy * cos;
	const e = out.width / 2 - (a * source.width) / 2 - (c * source.height) / 2;
	const f = out.height / 2 - (b * source.width) / 2 - (d * source.height) / 2;
	// "+ 0" turns -0 into 0 so results compare cleanly.
	return [a + 0, b + 0, c + 0, d + 0, e + 0, f + 0];
}

export function applyMatrix(m: Matrix, x: number, y: number): { x: number; y: number } {
	const [a, b, c, d, e, f] = m;
	return { x: a * x + c * y + e, y: b * x + d * y + f };
}

/** Largest rect of the given aspect (width / height) centred in `bounds`; null = whole image. */
export function centeredAspectCrop(bounds: Size, aspect: number | null): Rect {
	if (!aspect || aspect <= 0) return { x: 0, y: 0, width: bounds.width, height: bounds.height };
	let width = bounds.width;
	let height = width / aspect;
	if (height > bounds.height) {
		height = bounds.height;
		width = height * aspect;
	}
	return {
		x: (bounds.width - width) / 2,
		y: (bounds.height - height) / 2,
		width,
		height,
	};
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/** Move the crop by (dx, dy), keeping it inside the image. */
export function moveCrop(rect: Rect, dx: number, dy: number, bounds: Size): Rect {
	return {
		...rect,
		x: clamp(rect.x + dx, 0, bounds.width - rect.width),
		y: clamp(rect.y + dy, 0, bounds.height - rect.height),
	};
}

/**
 * Resize from the bottom-right corner by (dw, dh), keeping the top-left corner fixed, the rect
 * inside the image, at least `minSize` wide and tall, and at `aspect` when one is set.
 */
export function resizeCrop(
	rect: Rect,
	dw: number,
	dh: number,
	bounds: Size,
	aspect: number | null,
	minSize = 32,
): Rect {
	const maxW = bounds.width - rect.x;
	const maxH = bounds.height - rect.y;
	let width = clamp(rect.width + dw, minSize, maxW);
	let height = clamp(rect.height + dh, minSize, maxH);
	if (aspect && aspect > 0) {
		// Follow the axis the pointer moved most along, then fit inside the bounds.
		if (Math.abs(dw) >= Math.abs(dh)) height = width / aspect;
		else width = height * aspect;
		if (height > maxH) {
			height = maxH;
			width = height * aspect;
		}
		if (width > maxW) {
			width = maxW;
			height = width / aspect;
		}
	}
	return { x: rect.x, y: rect.y, width, height };
}

/** Scale `size` down (never up) so its longest side is at most `maxSide`. */
export function fitWithin(size: Size, maxSide: number): Size {
	const longest = Math.max(size.width, size.height);
	if (longest <= maxSide) return { width: Math.round(size.width), height: Math.round(size.height) };
	const k = maxSide / longest;
	return { width: Math.round(size.width * k), height: Math.round(size.height * k) };
}

export interface FilterSettings {
	brightness: number; // percent, 100 = unchanged
	contrast: number; // percent, 100 = unchanged
	saturate: number; // percent, 100 = unchanged
	grayscale: number; // percent, 0 = unchanged
	sepia: number; // percent, 0 = unchanged
}

export const NEUTRAL_FILTERS: FilterSettings = {
	brightness: 100,
	contrast: 100,
	saturate: 100,
	grayscale: 0,
	sepia: 0,
};

/** CSS / canvas `filter` string; "none" when every setting is neutral. */
export function filterString(f: FilterSettings): string {
	const parts: string[] = [];
	if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`);
	if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`);
	if (f.saturate !== 100) parts.push(`saturate(${f.saturate}%)`);
	if (f.grayscale !== 0) parts.push(`grayscale(${f.grayscale}%)`);
	if (f.sepia !== 0) parts.push(`sepia(${f.sepia}%)`);
	return parts.length ? parts.join(" ") : "none";
}
