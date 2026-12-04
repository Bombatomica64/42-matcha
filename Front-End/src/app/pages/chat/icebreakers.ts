import { dayKey } from "../../utils/relative-date";

/** Pure presentation helpers for chat conversation starters and message grouping. */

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
