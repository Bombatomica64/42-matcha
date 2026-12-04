/**
 * Portraits for the seeded profiles: generated faces of people who do not exist (StyleGAN),
 * adults only, named `<gender>-<band>-<n>.jpg`. Gender is `w`, `m` or `x` (androgynous); age band
 * is `y` (18-29), `m` (30-44) or `o` (45+).
 *
 * They are not in the repository. The seeder reads them from src/assets/seed-faces when a copy is
 * there (git-ignored, handy offline), else downloads the archive published as a release of this
 * repository (SEED_FACES_URL). With neither, the seeder draws avatars instead.
 */
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { env } from "@config/env";
import { detectImageType } from "@utils/image-type";

export interface SeedFace {
	file: string;
	gender: "w" | "m" | "x";
	band: "y" | "m" | "o";
	bytes: Buffer;
}

const FACES_DIR = "seed-faces";
const FACE_NAME = /^([wmx])-([ymo])-\d+\.jpg$/;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const gunzip = promisify(zlib.gunzip);

/** A face from a file name and its bytes; null unless the name fits and the bytes are a JPEG. */
function toFace(file: string, bytes: Buffer): SeedFace | null {
	const match = FACE_NAME.exec(file);
	if (!match || detectImageType(bytes)?.mime !== "image/jpeg") return null;
	return {
		file,
		gender: match[1] as SeedFace["gender"],
		band: match[2] as SeedFace["band"],
		bytes,
	};
}

function sorted(faces: (SeedFace | null)[]): SeedFace[] {
	return faces
		.filter((f): f is SeedFace => f !== null)
		.sort((a, b) => a.file.localeCompare(b.file));
}

/** The local copy if there is one, else the published archive; throws if the download fails. */
export async function loadFaces(url = env.SEED_FACES_URL): Promise<SeedFace[]> {
	const dir = [
		path.join(process.cwd(), "src", "assets", FACES_DIR),
		path.join(process.cwd(), "dist", "assets", FACES_DIR),
	].find((candidate) => existsSync(candidate));
	if (dir) {
		const files = await fs.readdir(dir);
		return sorted(
			await Promise.all(
				files.map(async (file) =>
					FACE_NAME.test(file) ? toFace(file, await fs.readFile(path.join(dir, file))) : null,
				),
			),
		);
	}
	return url ? downloadFaces(url) : [];
}

/** Fetches a .tar.gz of faces and keeps the entries that are well-named JPEGs. */
export async function downloadFaces(url: string): Promise<SeedFace[]> {
	const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
	if (!res.ok) throw new Error(`seed faces: HTTP ${res.status} from ${url}`);
	const archive = await gunzip(Buffer.from(await res.arrayBuffer()));
	return sorted(untar(archive).map(([name, bytes]) => toFace(path.posix.basename(name), bytes)));
}

function field(header: Buffer, start: number, end: number): string {
	const text = header.toString("utf8", start, end);
	const nul = text.indexOf("\0");
	return nul === -1 ? text : text.slice(0, nul);
}

/** The regular files of a ustar archive, as [path, contents]. */
export function untar(archive: Buffer): [string, Buffer][] {
	const files: [string, Buffer][] = [];
	let offset = 0;
	while (offset + 512 <= archive.length) {
		const header = archive.subarray(offset, offset + 512);
		if (header.every((byte) => byte === 0)) break;
		const name = field(header, 0, 100);
		const prefix = field(header, 345, 500);
		const size = Number.parseInt(field(header, 124, 136).trim() || "0", 8);
		const type = header[156];
		const start = offset + 512;
		if (!Number.isFinite(size) || start + size > archive.length) break;
		// "0" or NUL: a regular file. Directories, links and extended headers are skipped.
		if (type === 0x30 || type === 0) {
			files.push([prefix ? `${prefix}/${name}` : name, archive.subarray(start, start + size)]);
		}
		offset = start + Math.ceil(size / 512) * 512;
	}
	return files;
}
