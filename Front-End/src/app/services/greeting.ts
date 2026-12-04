/**
 * Short, plain-language greeting for the local time of day, optionally personalised with the
 * caller's first name.
 */
export function timeGreeting(firstName?: string | null, date = new Date()): string {
	const name = firstName?.trim();
	const hour = date.getHours();

	if (hour >= 5 && hour < 12) return name ? `Good morning, ${name}` : "Good morning";
	if (hour >= 12 && hour < 18) return name ? `Good afternoon, ${name}` : "Good afternoon";
	if (hour >= 18 && hour < 22) return name ? `Good evening, ${name}` : "Good evening";
	return name ? `Up late, ${name}?` : "Up late?";
}
