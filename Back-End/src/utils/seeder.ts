/**
 * Seeds an empty database with believable profiles (500 by default, see server.ts):
 * - unique usernames and emails, adults of every gender and orientation;
 * - positions spread around the fallback city (FALLBACK_LOCATION_*, 42 Firenze by default), with
 *   a few in other Italian cities so distance sorting has something to sort;
 * - 3 to 7 tags each from a shared list;
 * - one portrait per user, written under uploads/ so it really displays: a generated face of
 *   someone who does not exist (src/assets/seed-faces), matching the profile's gender and age,
 *   or a generated PNG avatar when no face fits;
 * - likes, the matches and chat rooms that mutual likes imply, and profile views. Counters and
 *   fame ratings come from the database triggers, never from here.
 * Every seeded account uses the password `Password123!` (documented in the README).
 */
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { env } from "@config/env";
import bcrypt from "bcrypt";
import type { PoolClient } from "pg";
import { pool } from "../database";
import { logger } from "../server";
import { UPLOAD_ROOT } from "./upload-storage";

/** Seeded PRNG (mulberry32), so a seeded database is the same on every machine. */
class Random {
	constructor(private state: number) {}

	next(): number {
		this.state = (this.state + 0x6d2b79f5) | 0;
		let t = this.state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	int(min: number, max: number): number {
		return min + Math.floor(this.next() * (max - min + 1));
	}

	pick<T>(items: readonly T[]): T {
		return items[Math.floor(this.next() * items.length)];
	}

	weighted<T>(options: ReadonlyArray<readonly [number, T]>): T {
		const total = options.reduce((sum, [weight]) => sum + weight, 0);
		let roll = this.next() * total;
		for (const [weight, value] of options) {
			roll -= weight;
			if (roll < 0) return value;
		}
		return options[options.length - 1][1];
	}

	/** `count` distinct items (fewer when the list is shorter). */
	sample<T>(items: readonly T[], count: number): T[] {
		const copy = [...items];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(this.next() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy.slice(0, count);
	}

	uuid(): string {
		const hex = Array.from({ length: 32 }, () => this.int(0, 15).toString(16));
		hex[12] = "4";
		hex[16] = ((this.int(0, 15) & 0x3) | 0x8).toString(16);
		const h = hex.join("");
		return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
	}

	hex(length: number): string {
		return Array.from({ length }, () => this.int(0, 15).toString(16)).join("");
	}
}

const FIRST_NAMES = {
	male: [
		"Luca",
		"Marco",
		"Giulio",
		"Matteo",
		"Andrea",
		"Davide",
		"Simone",
		"Paolo",
		"Nico",
		"Tommaso",
		"Leo",
		"Samuel",
		"Omar",
		"Hugo",
		"Elias",
		"Noah",
		"Adam",
		"Victor",
		"Karim",
		"Pietro",
	],
	female: [
		"Giulia",
		"Sara",
		"Chiara",
		"Elena",
		"Marta",
		"Alice",
		"Sofia",
		"Anna",
		"Irene",
		"Laura",
		"Nora",
		"Lea",
		"Maya",
		"Ines",
		"Zoe",
		"Emma",
		"Clara",
		"Aisha",
		"Noemi",
		"Bianca",
	],
	other: ["Alex", "Sam", "Robin", "Andrea", "Kim", "Jules", "Sasha", "Noa", "Eden", "Ariel"],
} as const;

const LAST_NAMES = [
	"Rossi",
	"Russo",
	"Ferrari",
	"Esposito",
	"Bianchi",
	"Romano",
	"Colombo",
	"Ricci",
	"Marino",
	"Greco",
	"Bruno",
	"Gallo",
	"Conti",
	"De Luca",
	"Costa",
	"Giordano",
	"Mancini",
	"Rizzo",
	"Lombardi",
	"Moretti",
	"Martin",
	"Dubois",
	"Garcia",
	"Silva",
	"Novak",
	"Schmidt",
	"Kaya",
	"Haddad",
	"Okafor",
	"Nguyen",
];

const BIO_PARTS = [
	"Weekend hiker and amateur cook.",
	"Looking for someone to share pizza and bad movies with.",
	"Coffee first, then conversation.",
	"I can talk about books for hours.",
	"Probably at a concert right now.",
	"Learning the guitar, slowly.",
	"Dog person, cat tolerant.",
	"Always planning the next trip.",
	"Board games and long walks.",
	"Museum on Sunday, football on Monday.",
	"Trying every gelato in town.",
	"Developer by day, climber by night.",
];

export const SEED_PASSWORD = "Password123!";

const TAGS = [
	"travel",
	"photography",
	"fitness",
	"music",
	"movies",
	"reading",
	"cooking",
	"hiking",
	"yoga",
	"dancing",
	"art",
	"technology",
	"gaming",
	"sports",
	"fashion",
	"nature",
	"coffee",
	"wine",
	"food",
	"beach",
	"mountains",
	"running",
	"cycling",
	"swimming",
	"meditation",
	"concerts",
	"books",
	"writing",
	"painting",
	"guitar",
	"piano",
	"theater",
	"museums",
	"history",
	"science",
	"languages",
	"volunteering",
	"dogs",
	"cats",
	"gardening",
	"vegan",
	"geek",
	"piercing",
	"climbing",
];

const OTHER_CITIES = [
	{ lat: 41.9028, lng: 12.4964 }, // Rome
	{ lat: 45.4642, lng: 9.19 }, // Milan
	{ lat: 44.4949, lng: 11.3426 }, // Bologna
	{ lat: 40.8518, lng: 14.2681 }, // Naples
	{ lat: 45.0703, lng: 7.6869 }, // Turin
];

type Gender = "male" | "female" | "other";
type Orientation = "heterosexual" | "homosexual" | "bisexual";

interface SeedUser {
	id: string;
	username: string;
	email: string;
	firstName: string;
	lastName: string;
	birthDate: string;
	gender: Gender;
	orientation: Orientation;
	bio: string;
	lat: number;
	lng: number;
	onlineStatus: boolean;
	lastSeen: Date;
}

// --- PNG avatars ---------------------------------------------------------------------------

function pngChunk(type: string, data: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(zlib.crc32(body));
	return Buffer.concat([length, body, crc]);
}

/**
 * A 256x256 avatar: a two-colour background split diagonally with a centred disc, from a
 * per-user hue. Real PNG bytes, so the upload checks and browsers accept it.
 */
export function avatarPng(seed: number): Buffer {
	const size = 256;
	const hue = seed % 360;
	const hsl = (h: number, s: number, l: number): [number, number, number] => {
		const a = s * Math.min(l, 1 - l);
		const f = (n: number) => {
			const k = (n + h / 30) % 12;
			return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
		};
		return [f(0), f(8), f(4)];
	};
	const bg1 = hsl(hue, 0.55, 0.55);
	const bg2 = hsl((hue + 40) % 360, 0.55, 0.45);
	const disc = hsl((hue + 180) % 360, 0.4, 0.85);
	const raw = Buffer.alloc((size * 3 + 1) * size);
	for (let y = 0; y < size; y++) {
		const row = y * (size * 3 + 1);
		raw[row] = 0; // filter: none
		for (let x = 0; x < size; x++) {
			const dx = x - size / 2;
			const dy = y - size / 2.2;
			const colour = dx * dx + dy * dy < 60 * 60 ? disc : x + y < size ? bg1 : bg2;
			raw.set(colour, row + 1 + x * 3);
		}
	}
	const header = Buffer.alloc(13);
	header.writeUInt32BE(size, 0);
	header.writeUInt32BE(size, 4);
	header[8] = 8; // bit depth
	header[9] = 2; // truecolour RGB
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		pngChunk("IHDR", header),
		pngChunk("IDAT", zlib.deflateSync(raw)),
		pngChunk("IEND", Buffer.alloc(0)),
	]);
}

// --- portraits ------------------------------------------------------------------------------

/**
 * A bundled portrait. Files are named `<gender>-<band>-<n>.jpg`: gender `w`, `m`, or `x`
 * (androgynous), and age band `y` (18-29), `m` (30-44) or `o` (45+). All are generated faces of
 * people who do not exist, adults only.
 */
export interface SeedFace {
	file: string;
	gender: "w" | "m" | "x";
	band: "y" | "m" | "o";
}

const FACES_DIR = "seed-faces";
const FACE_NAME = /^([wmx])-([ymo])-\d+\.jpg$/;

/** The bundled faces, from src/assets (dev, tests) or dist/assets (built image); none if absent. */
async function loadFaces(): Promise<{ dir: string; faces: SeedFace[] }> {
	const dir = [
		path.join(process.cwd(), "src", "assets", FACES_DIR),
		path.join(process.cwd(), "dist", "assets", FACES_DIR),
	].find((candidate) => existsSync(candidate));
	if (!dir) return { dir: "", faces: [] };
	const faces: SeedFace[] = [];
	for (const file of (await fs.readdir(dir)).sort()) {
		const match = FACE_NAME.exec(file);
		if (match)
			faces.push({
				file,
				gender: match[1] as SeedFace["gender"],
				band: match[2] as SeedFace["band"],
			});
	}
	return { dir, faces };
}

/**
 * The face for the `index`-th user: same gender (any face for "other", androgynous ones first)
 * and age band when there is one, else the same gender in any band. Consecutive users of one
 * kind take consecutive faces, so neighbours in a list rarely share a face.
 */
export function pickFace(
	faces: readonly SeedFace[],
	gender: Gender,
	age: number,
	index: number,
): SeedFace | null {
	const band: SeedFace["band"] = age < 30 ? "y" : age < 45 ? "m" : "o";
	const kinds: SeedFace["gender"][] =
		gender === "male" ? ["m"] : gender === "female" ? ["w"] : ["x", "w", "m"];
	const ofGender = faces.filter((f) => kinds.includes(f.gender));
	const ofBand = ofGender.filter((f) => f.band === band);
	const pool = ofBand.length ? ofBand : ofGender;
	return pool.length ? pool[index % pool.length] : null;
}

function ageOn(birthDate: string, today: Date): number {
	const birth = new Date(`${birthDate}T00:00:00Z`);
	let age = today.getUTCFullYear() - birth.getUTCFullYear();
	const beforeBirthday =
		today.getUTCMonth() < birth.getUTCMonth() ||
		(today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate());
	if (beforeBirthday) age--;
	return age;
}

// --- data generation -----------------------------------------------------------------------

/** A point about `maxKm` around (lat, lng). */
function around(
	rng: Random,
	lat: number,
	lng: number,
	maxKm: number,
): { lat: number; lng: number } {
	const distance = maxKm * Math.sqrt(rng.next());
	const bearing = rng.next() * 2 * Math.PI;
	const dLat = (distance / 111.32) * Math.cos(bearing);
	const dLng = (distance / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.sin(bearing);
	return { lat: lat + dLat, lng: lng + dLng };
}

function makeUser(rng: Random, index: number): SeedUser {
	const gender = rng.weighted<Gender>([
		[46, "male"],
		[46, "female"],
		[8, "other"],
	]);
	const orientation = rng.weighted<Orientation>([
		[65, "heterosexual"],
		[15, "homosexual"],
		[20, "bisexual"],
	]);
	const firstName = rng.pick(FIRST_NAMES[gender]);
	const lastName = rng.pick(LAST_NAMES);
	const base = `${firstName}.${lastName}`.toLowerCase().replace(/[^a-z0-9_.]/g, "");
	const username = `${base.slice(0, 40)}${index}`;
	const city =
		index % 7 === 0
			? rng.pick(OTHER_CITIES)
			: { lat: env.FALLBACK_LOCATION_LAT, lng: env.FALLBACK_LOCATION_LNG };
	const position = around(rng, city.lat, city.lng, index % 7 === 0 ? 15 : 40);
	const online = rng.next() < 0.2;
	const age = rng.int(18, 60);
	const birth = new Date(
		Date.UTC(new Date().getUTCFullYear() - age - 1, rng.int(0, 11), rng.int(1, 28)),
	);
	return {
		id: rng.uuid(),
		username,
		email: `${username}@matcha.example`,
		firstName,
		lastName,
		birthDate: birth.toISOString().slice(0, 10),
		gender,
		orientation,
		bio: rng.sample(BIO_PARTS, rng.int(1, 3)).join(" "),
		lat: position.lat,
		lng: position.lng,
		onlineStatus: online,
		lastSeen: online ? new Date() : new Date(Date.now() - rng.int(1, 30 * 24 * 60) * 60_000),
	};
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** INSERT ... VALUES in chunks that stay under Postgres' parameter limit. */
async function insertRows(
	client: PoolClient,
	sql: (placeholders: string) => string,
	rows: unknown[][],
	chunkSize = 1000,
): Promise<void> {
	for (let start = 0; start < rows.length; start += chunkSize) {
		const chunk = rows.slice(start, start + chunkSize);
		const params: unknown[] = [];
		const placeholders = chunk
			.map((row) => {
				const cells = row.map((value) => {
					params.push(value);
					return `$${params.length}`;
				});
				return `(${cells.join(", ")})`;
			})
			.join(", ");
		await client.query(sql(placeholders), params);
	}
}

export async function seedUsers(
	count = 500,
): Promise<{ usersCreated: number; hashtagsCreated: number }> {
	const rng = new Random(42);
	const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
	const users = Array.from({ length: count }, (_, i) => makeUser(rng, i + 1));

	const client = await pool.connect();
	try {
		await client.query("BEGIN");

		await insertRows(
			client,
			(values) => `
				INSERT INTO users (id, username, email, first_name, last_name, password, birth_date,
					gender, sexual_orientation, bio, location, activated, profile_complete,
					email_verified_at, online_status, last_seen)
				SELECT v.id::uuid, v.username, v.email, v.first_name, v.last_name, v.password,
					v.birth_date::date, v.gender, v.orientation, v.bio,
					ST_SetSRID(ST_MakePoint(v.lng::float8, v.lat::float8), 4326)::geography,
					true, true, NOW(), v.online::boolean, v.last_seen::timestamp
				FROM (VALUES ${values}) AS v(id, username, email, first_name, last_name, password,
					birth_date, gender, orientation, bio, lat, lng, online, last_seen)`,
			users.map((u) => [
				u.id,
				u.username,
				u.email,
				u.firstName,
				u.lastName,
				passwordHash,
				u.birthDate,
				u.gender,
				u.orientation,
				u.bio,
				u.lat,
				u.lng,
				u.onlineStatus,
				u.lastSeen.toISOString(),
			]),
			500,
		);

		const tagIds = new Map<string, number>();
		for (const name of TAGS) {
			const result = await client.query<{ id: number }>(
				`INSERT INTO hashtags (name) VALUES ($1)
				 ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
				[name],
			);
			tagIds.set(name, result.rows[0].id);
		}
		const userTags = users.flatMap((u) =>
			rng.sample(TAGS, rng.int(3, 7)).map((tag) => [u.id, tagIds.get(tag)]),
		);
		await insertRows(
			client,
			(values) =>
				`INSERT INTO user_hashtags (user_id, hashtag_id)
				 SELECT v.u::uuid, v.h::int FROM (VALUES ${values}) AS v(u, h) ON CONFLICT DO NOTHING`,
			userTags,
		);

		// One real picture per user, registered as the profile picture: a portrait that fits the
		// profile when one is bundled, else a generated avatar.
		const { dir: facesDir, faces } = await loadFaces();
		const faceBytes = new Map<string, Buffer>();
		const today = new Date();
		const seen = new Map<string, number>();
		const photos: unknown[][] = [];
		for (const [index, u] of users.entries()) {
			const age = ageOn(u.birthDate, today);
			// Count profiles per gender and band, so each kind walks through its own faces.
			const kind = `${u.gender}-${age < 30 ? "y" : age < 45 ? "m" : "o"}`;
			const nth = seen.get(kind) ?? 0;
			seen.set(kind, nth + 1);
			const face = pickFace(faces, u.gender, age, nth);
			let bytes: Buffer;
			let extension: string;
			let mime: string;
			if (face) {
				bytes = faceBytes.get(face.file) ?? (await fs.readFile(path.join(facesDir, face.file)));
				faceBytes.set(face.file, bytes);
				[extension, mime] = ["jpg", "image/jpeg"];
			} else {
				bytes = avatarPng(index * 37 + 11);
				[extension, mime] = ["png", "image/png"];
			}
			const filename = `${rng.hex(32)}.${extension}`;
			const directory = path.join(UPLOAD_ROOT, "users", u.id);
			await fs.mkdir(directory, { recursive: true });
			await fs.writeFile(path.join(directory, filename), bytes);
			photos.push([
				u.id,
				filename,
				`portrait.${extension}`,
				path.posix.join("uploads", "users", u.id, filename),
				bytes.length,
				mime,
			]);
		}
		await insertRows(
			client,
			(values) =>
				`INSERT INTO user_photos (user_id, filename, original_filename, file_path, file_size,
					mime_type, is_primary, display_order)
				 SELECT v.u::uuid, v.f, v.o, v.p, v.s::int, v.m, true, 0
				 FROM (VALUES ${values}) AS v(u, f, o, p, s, m)`,
			photos,
		);

		// Likes: about 8 per user. Mutual likes become matches with a chat room.
		const likes = new Set<string>();
		const likeRows: unknown[][] = [];
		for (const u of users) {
			for (const other of rng.sample(users, 8)) {
				const key = `${u.id}>${other.id}`;
				if (other.id === u.id || likes.has(key)) continue;
				likes.add(key);
				likeRows.push([u.id, other.id]);
			}
		}
		await insertRows(
			client,
			(values) =>
				`INSERT INTO user_likes (liker_id, liked_id, is_like)
				 SELECT v.a::uuid, v.b::uuid, true FROM (VALUES ${values}) AS v(a, b)`,
			likeRows,
		);
		const pairs = new Map<string, [string, string]>();
		for (const [a, b] of likeRows) {
			if (typeof a !== "string" || typeof b !== "string") continue;
			if (likes.has(`${b}>${a}`)) pairs.set(pairKey(a, b), a < b ? [a, b] : [b, a]);
		}
		const pairRows = [...pairs.values()];
		await insertRows(
			client,
			(values) =>
				`INSERT INTO matches (user1_id, user2_id)
				 SELECT v.a::uuid, v.b::uuid FROM (VALUES ${values}) AS v(a, b)`,
			pairRows,
		);
		await insertRows(
			client,
			(values) =>
				`INSERT INTO chat_rooms (user1_id, user2_id)
				 SELECT v.a::uuid, v.b::uuid FROM (VALUES ${values}) AS v(a, b)`,
			pairRows,
		);

		// Profile views: about 12 per user.
		const views = users.flatMap((u) =>
			rng
				.sample(users, 12)
				.filter((viewer) => viewer.id !== u.id)
				.map((viewer) => [
					viewer.id,
					u.id,
					new Date(Date.now() - rng.int(1, 14 * 24 * 60) * 60_000).toISOString(),
				]),
		);
		await insertRows(
			client,
			(values) =>
				`INSERT INTO profile_views (viewer_id, viewed_id, created_at)
				 SELECT v.a::uuid, v.b::uuid, v.t::timestamp FROM (VALUES ${values}) AS v(a, b, t)`,
			views,
		);

		await client.query("COMMIT");
		logger.info(
			{
				users: users.length,
				likes: likeRows.length,
				matches: pairRows.length,
				views: views.length,
			},
			"Seeding completed",
		);
		return { usersCreated: users.length, hashtagsCreated: tagIds.size };
	} catch (error) {
		await client.query("ROLLBACK");
		logger.error({ err: error }, "Seeding failed");
		throw error;
	} finally {
		client.release();
	}
}
