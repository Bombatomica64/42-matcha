/**
 * Quiet tea-house fortunes (omikuji) tucked behind the footer ensō mark.
 * Shown only when someone clicks the mark, never uninvited.
 */
export const FORTUNES: readonly string[] = [
	"Ichigo ichie — one time, one meeting.",
	"Good matcha and good conversation both reward patience.",
	"A shared obscure tag is worth ten polite hellos.",
	"The best first date leaves room for a second walk.",
	"Warm tea, unhurried questions, honest answers.",
	"Someone nearby is probably hoping you message first.",
	"Notice the small details in a bio — that's where the spark hides.",
	"Even an open circle feels complete when two paths cross.",
];

/** Picks the next fortune index, never repeating `current` back-to-back. */
export function nextFortuneIndex(current: number | null, total = FORTUNES.length): number {
	if (total <= 1) return 0;
	if (current === null) return Math.floor(Math.random() * total);
	return (current + 1) % total;
}
