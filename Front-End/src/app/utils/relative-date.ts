/** Pure calendar-day helpers for chat day dividers and date countdowns. */

const DAY_MS = 86_400_000;

function startOfDay(d: Date): number {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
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
	const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
	if (diffDays === 0) return "Today";
	if (diffDays === 1) return "Yesterday";
	const sameYear = d.getFullYear() === now.getFullYear();
	return new Intl.DateTimeFormat(undefined, {
		day: "numeric",
		month: "long",
		...(sameYear ? {} : { year: "numeric" }),
	}).format(d);
}

/** Milliseconds from `now` until the next local midnight. */
export function msUntilNextMidnight(now = new Date()): number {
	const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
	return next.getTime() - now.getTime();
}

/** Short countdown hint for an upcoming date (`Today`, `Tomorrow`, `In 3 days`), or null if past. */
export function relativeDateHint(iso: string, now = new Date()): string | null {
	const target = new Date(iso);
	if (Number.isNaN(target.getTime()) || target.getTime() <= now.getTime()) return null;
	const days = Math.round((startOfDay(target) - startOfDay(now)) / DAY_MS);
	if (days <= 0) return "Today";
	if (days === 1) return "Tomorrow";
	if (days < 14) return `In ${days} days`;
	return `In ${Math.floor(days / 7)} weeks`;
}
