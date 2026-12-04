/**
 * Pure presentation helpers for chat conversation starters, message grouping,
 * day dividers, and relative date countdowns.
 */

export const ICEBREAKERS: readonly string[] = [
	"Matcha, coffee, or a walk for a first meet?",
	"What's a small thing that made your week better?",
	"Best café or hidden spot you've stumbled onto lately?",
	"Tell me a tiny hill you're happily willing to die on.",
	"Slow Sunday morning person or late-night owl?",
	"What song or album has been on repeat for you lately?",
	"If we had an unplanned afternoon in town, where are we going first?",
	"What's something you could talk about for an hour without noticing?",
	"Sweet pastry or savoury snack alongside a hot cup?",
	"What's the last book, film, or show that stayed with you?",
	"Window seat for the view or aisle seat for the freedom?",
	"What's a local place you think almost everyone overlooks?",
];

/** Returns `count` icebreakers starting at `offset`, wrapping around cleanly. */
export function pickIcebreakers(offset: number, count = 3): readonly string[] {
	const total = ICEBREAKERS.length;
	const n = Math.max(0, Math.min(count, total));
	const start = ((offset % total) + total) % total;
	return Array.from({ length: n }, (_, i) => ICEBREAKERS[(start + i) % total]);
}

/** Local calendar day key (`YYYY-M-D`) for comparing whether two timestamps share a day. */
export function dayKey(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Human-readable chat day divider label: Today, Yesterday, or formatted calendar date. */
export function dayDividerLabel(iso: string, now = new Date()): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const diffDays = Math.round((today - target) / 86_400_000);
	if (diffDays === 0) return "Today";
	if (diffDays === 1) return "Yesterday";
	const sameYear = d.getFullYear() === now.getFullYear();
	return new Intl.DateTimeFormat(undefined, {
		day: "numeric",
		month: "long",
		...(sameYear ? {} : { year: "numeric" }),
	}).format(d);
}

const GROUP_WINDOW_MS = 5 * 60 * 1000;

/** True when `cur` follows `prev` from the same sender on the same day within 5 minutes. */
export function isGroupedWith(
	prev: { sender_id: string; created_at: string } | undefined,
	cur: { sender_id: string; created_at: string },
): boolean {
	if (!prev || prev.sender_id !== cur.sender_id) return false;
	if (dayKey(prev.created_at) !== dayKey(cur.created_at)) return false;
	const dt = new Date(cur.created_at).getTime() - new Date(prev.created_at).getTime();
	return dt >= 0 && dt <= GROUP_WINDOW_MS;
}

/** Short countdown hint for an upcoming date (`Today`, `Tomorrow`, `In 3 days`), or null if past. */
export function relativeDateHint(iso: string, now = new Date()): string | null {
	const target = new Date(iso);
	if (Number.isNaN(target.getTime()) || target.getTime() <= now.getTime()) return null;
	const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
	const days = Math.round((startOfTarget - startOfToday) / 86_400_000);
	if (days <= 0) return "Today";
	if (days === 1) return "Tomorrow";
	if (days < 14) return `In ${days} days`;
	const weeks = Math.round(days / 7);
	return `In ${weeks} weeks`;
}
