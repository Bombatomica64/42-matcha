/**
 * Minimal RFC 5545 calendar file for one event, built in the browser.
 */
export interface IcsEvent {
	uid: string;
	start: Date;
	durationMinutes: number;
	summary: string;
	location?: string;
	description?: string;
}

/** Escape a TEXT value: backslash, semicolon, comma and newlines (RFC 5545 3.3.11). */
export function escapeIcsText(value: string): string {
	return (
		value
			// biome-ignore lint/suspicious/noControlCharactersInRegex: strip control characters
			.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
			.replace(/\\/g, "\\\\")
			.replace(/;/g, "\\;")
			.replace(/,/g, "\\,")
			.replace(/\r\n|\r|\n/g, "\\n")
	);
}

/** UTC date-time in the basic format, e.g. 20260501T173000Z. */
export function formatIcsDate(date: Date): string {
	return date
		.toISOString()
		.replace(/[-:]/g, "")
		.replace(/\.\d{3}/, "");
}

/** Fold a content line to at most 75 octets per physical line (RFC 5545 3.1). */
export function foldIcsLine(line: string): string {
	const encoder = new TextEncoder();
	const parts: string[] = [];
	let current = "";
	let currentBytes = 0;
	for (const char of line) {
		const bytes = encoder.encode(char).length;
		// Continuation lines start with a space, which counts towards their 75 octets.
		const limit = parts.length === 0 ? 75 : 74;
		if (currentBytes + bytes > limit) {
			parts.push(current);
			current = "";
			currentBytes = 0;
		}
		current += char;
		currentBytes += bytes;
	}
	parts.push(current);
	return parts.join("\r\n ");
}

export function buildIcs(event: IcsEvent, now = new Date()): string {
	const end = new Date(event.start.getTime() + event.durationMinutes * 60_000);
	const lines = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Matcha//Dates//EN",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		"BEGIN:VEVENT",
		`UID:${escapeIcsText(event.uid)}`,
		`DTSTAMP:${formatIcsDate(now)}`,
		`DTSTART:${formatIcsDate(event.start)}`,
		`DTEND:${formatIcsDate(end)}`,
		`SUMMARY:${escapeIcsText(event.summary)}`,
		...(event.location ? [`LOCATION:${escapeIcsText(event.location)}`] : []),
		...(event.description ? [`DESCRIPTION:${escapeIcsText(event.description)}`] : []),
		"END:VEVENT",
		"END:VCALENDAR",
	];
	return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

/** Offer the calendar file as a download. Browser only. */
export function downloadIcs(filename: string, content: string): void {
	const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = `${filename.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "date"}.ics`;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 0);
}
