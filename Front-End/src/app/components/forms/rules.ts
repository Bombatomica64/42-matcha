/**
 * Validation rules shared by the forms. They mirror the API's own checks so users see the
 * problem before submitting; the server stays the authority (e.g. "not a common word").
 */

export const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;
/** Same shape the API accepts: no consecutive or edge dots in the local part, a dotted domain. */
export const EMAIL_PATTERN =
	/^[a-zA-Z0-9]([a-zA-Z0-9._%+-]*[a-zA-Z0-9]|[a-zA-Z0-9])?@[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/;
export const TAG_PATTERN = /^[a-z0-9_]{1,30}$/;

export const NAME_MAX = 50;
export const BIO_MAX = 500;
export const PASSWORD_MIN = 8;
export const MIN_AGE = 18;
export const MAX_AGE = 120;

/** Full years between a YYYY-MM-DD birth date and today, or null if the date is invalid. */
export function ageOn(birthDate: string, today: Date = new Date()): number | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
	if (!match) return null;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(year, month - 1, day);
	if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
	let age = today.getFullYear() - year;
	const beforeBirthday =
		today.getMonth() < month - 1 || (today.getMonth() === month - 1 && today.getDate() < day);
	if (beforeBirthday) age--;
	return age;
}

/** Problem with a birth date, or null if it is fine. */
export function birthDateProblem(birthDate: string, today: Date = new Date()): string | null {
	if (!birthDate) return null;
	const age = ageOn(birthDate, today);
	if (age === null) return "Enter a valid date.";
	if (age < 0) return "The date cannot be in the future.";
	if (age < MIN_AGE) return `You must be at least ${MIN_AGE} years old.`;
	if (age > MAX_AGE) return "Enter a realistic birth date.";
	return null;
}

/** The first password rule that fails, or null. Mirrors the API policy except the word list. */
export function passwordProblem(password: string, username = ""): string | null {
	if (!password) return null;
	if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
	if (!/[a-z]/.test(password)) return "Add a lower-case letter.";
	if (!/[A-Z]/.test(password)) return "Add an upper-case letter.";
	if (!/\d/.test(password)) return "Add a digit.";
	const name = username.trim().toLowerCase();
	if (name.length >= 3 && password.toLowerCase().includes(name)) {
		return "The password must not contain your username.";
	}
	return null;
}

/** Normalises user input into a tag name: lower case, without a leading '#'. */
export function normaliseTag(raw: string): string {
	return raw.trim().replace(/^#+/, "").toLowerCase();
}

/** Today as YYYY-MM-DD minus a number of years, for the max attribute of a date input. */
export function yearsAgo(years: number, today: Date = new Date()): string {
	const d = new Date(today.getFullYear() - years, today.getMonth(), today.getDate());
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	return `${d.getFullYear()}-${mm}-${dd}`;
}
