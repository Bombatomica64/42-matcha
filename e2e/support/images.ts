/** Small images generated on the fly, so the repo carries no binary fixtures. */
import { deflateSync } from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(buf: Buffer): number {
	let c = 0xffffffff;
	for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
	const len = Buffer.alloc(4);
	len.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([len, body, crc]);
}

/** A width x height RGB PNG: a solid colour with a darker left half, so orientation shows. */
export function png(
	width: number,
	height: number,
	rgb: [number, number, number] = [220, 80, 120],
): Buffer {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8; // bit depth
	header[9] = 2; // colour type: RGB
	const row = 1 + width * 3;
	const raw = Buffer.alloc(row * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const dim = x < width / 2 ? 0.6 : 1;
			const at = y * row + 1 + x * 3;
			raw[at] = Math.round(rgb[0] * dim);
			raw[at + 1] = Math.round(rgb[1] * dim);
			raw[at + 2] = Math.round(rgb[2] * dim);
		}
	}
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

export interface FilePayload {
	name: string;
	mimeType: string;
	buffer: Buffer;
}

export const photoFile = (width = 120, height = 80): FilePayload => ({
	name: "photo.png",
	mimeType: "image/png",
	buffer: png(width, height),
});
