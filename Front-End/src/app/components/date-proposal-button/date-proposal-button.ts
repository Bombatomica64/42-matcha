import {
	Component,
	computed,
	type ElementRef,
	inject,
	input,
	output,
	signal,
	viewChild,
} from "@angular/core";
import {
	apiErrorMessage,
	DatesApi,
	type DateProposal,
	type NewDateProposal,
} from "../../services/dates-api";

const MAX_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;

/** `YYYY-MM-DDTHH:mm` in local time, the format of <input type="datetime-local">. */
function toLocalInputValue(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
		date.getHours(),
	)}:${pad(date.getMinutes())}`;
}

export interface DateFormValue {
	startsAt: string;
	place: string;
	note: string;
}

export type DateFormErrors = Partial<Record<keyof DateFormValue, string>>;

/** Same rules as the server (POST /dates); the server stays the authority. */
export function validateDateForm(value: DateFormValue, now = Date.now()): DateFormErrors {
	const errors: DateFormErrors = {};
	const start = value.startsAt ? new Date(value.startsAt).getTime() : Number.NaN;
	if (!value.startsAt || Number.isNaN(start)) errors.startsAt = "Pick a day and a time.";
	else if (start <= now) errors.startsAt = "The date must be in the future.";
	else if (start > now + MAX_AHEAD_MS) errors.startsAt = "Pick a date within the next year.";
	const place = value.place.trim();
	if (!place) errors.place = "Where do you want to meet?";
	else if (place.length > 120) errors.place = "Keep the place under 120 characters.";
	if (value.note.trim().length > 500) errors.note = "Keep the note under 500 characters.";
	return errors;
}

/**
 * "Propose a date" button and dialog. Give it the other person's `userId`, or the
 * `chatRoomId` of a conversation with them (the server resolves the partner).
 */
@Component({
	selector: "app-date-proposal-button",
	templateUrl: "./date-proposal-button.html",
	styleUrl: "./date-proposal-button.scss",
})
export class DateProposalButton {
	private readonly api = inject(DatesApi);
	private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>("dialog");

	readonly userId = input<string | null>(null);
	readonly chatRoomId = input<string | null>(null);
	/** Shown in the dialog title when known. */
	readonly partnerName = input<string | null>(null);
	readonly proposed = output<DateProposal>();

	// TODO(signal-forms): replace these signals and validateDateForm() with an Angular Signal
	// Form (form(model, schema) + [field]) once the app is on Angular >= 21.
	readonly form = signal<DateFormValue>({ startsAt: "", place: "", note: "" });
	readonly submitted = signal(false);
	readonly errors = computed(() => validateDateForm(this.form()));
	readonly visibleErrors = computed<DateFormErrors>(() => (this.submitted() ? this.errors() : {}));
	readonly sending = signal(false);
	readonly serverError = signal<string | null>(null);
	readonly sent = signal(false);
	readonly minStart = signal(toLocalInputValue(new Date()));
	readonly maxStart = signal(toLocalInputValue(new Date(Date.now() + MAX_AHEAD_MS)));
	readonly noteLength = computed(() => this.form().note.length);

	readonly target = computed(() => this.userId() ?? this.chatRoomId());

	open(): void {
		const now = Date.now();
		this.minStart.set(toLocalInputValue(new Date(now)));
		this.maxStart.set(toLocalInputValue(new Date(now + MAX_AHEAD_MS)));
		this.form.set({ startsAt: "", place: "", note: "" });
		this.submitted.set(false);
		this.serverError.set(null);
		this.sent.set(false);
		this.dialog().nativeElement.showModal();
	}

	close(): void {
		this.dialog().nativeElement.close();
	}

	/** Close when the click lands on the backdrop, outside the dialog box. */
	onDialogClick(event: MouseEvent): void {
		if (event.target === this.dialog().nativeElement) this.close();
	}

	update(field: keyof DateFormValue, event: Event): void {
		const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
		this.form.update((current) => ({ ...current, [field]: value }));
	}

	submit(event: Event): void {
		event.preventDefault();
		this.submitted.set(true);
		this.serverError.set(null);
		if (Object.keys(this.errors()).length > 0 || this.sending()) return;

		const { startsAt, place, note } = this.form();
		const who = this.userId()
			? { userId: this.userId() as string }
			: this.chatRoomId()
				? { chatRoomId: this.chatRoomId() as string }
				: null;
		if (!who) {
			this.serverError.set("No one to invite.");
			return;
		}
		const payload: NewDateProposal = {
			...who,
			startsAt: new Date(startsAt).toISOString(),
			place: place.trim(),
			...(note.trim() ? { note: note.trim() } : {}),
		};
		this.sending.set(true);
		this.api.propose(payload).subscribe({
			next: (date) => {
				this.sending.set(false);
				this.sent.set(true);
				this.proposed.emit(date);
			},
			error: (error: unknown) => {
				this.sending.set(false);
				this.serverError.set(apiErrorMessage(error, "Could not send the invitation."));
			},
		});
	}
}
