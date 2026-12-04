import {
	ChangeDetectionStrategy,
	Component,
	computed,
	type ElementRef,
	inject,
	input,
	output,
	signal,
	viewChild,
} from "@angular/core";
import { type FieldTree, form, FormField, FormRoot, maxLength, required, validate } from "@angular/forms/signals";
import { apiErrorMessage } from "../../services/api";
import { type DateProposal, DatesApi, type NewDateProposal } from "../../services/dates-api";
import { FieldErrors } from "../forms/field-errors";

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

const PLACE_MAX = 120;
const NOTE_MAX = 500;
const PLACE_IDEAS: readonly string[] = ["Tea house", "Park walk", "Art museum", "Local café"];

/** Problem with the chosen start, or null. Same rule as the server (POST /dates). */
function startsAtProblem(startsAt: string, now = Date.now()): string | null {
	if (!startsAt) return null; // The required rule speaks for an empty value.
	const start = new Date(startsAt).getTime();
	if (Number.isNaN(start)) return "Pick a day and a time.";
	if (start <= now) return "The date must be in the future.";
	if (start > now + MAX_AHEAD_MS) return "Pick a date within the next year.";
	return null;
}

const EMPTY: DateFormValue = { startsAt: "", place: "", note: "" };

/** The field a server message is about, so it shows next to it; null for a general error. */
function serverField(f: FieldTree<DateFormValue>, message: string): FieldTree<string> | null {
	// Validation messages of POST /dates start with the name of the field.
	if (message.startsWith("startsAt ")) return f.startsAt;
	if (message.startsWith("place ")) return f.place;
	if (message.startsWith("note ")) return f.note;
	return null;
}

/**
 * "Propose a date" button and dialog. Give it the other person's `userId`, or the
 * `chatRoomId` of a conversation with them (the server resolves the partner).
 */
@Component({
	selector: "app-date-proposal-button",
	imports: [FormField, FormRoot, FieldErrors],
	changeDetection: ChangeDetectionStrategy.OnPush,
	templateUrl: "./date-proposal-button.html",
	styleUrl: "./date-proposal-button.scss",
})
export class DateProposalButton {
	private readonly dates = inject(DatesApi);
	private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>("dialog");

	readonly userId = input<string | null>(null);
	readonly chatRoomId = input<string | null>(null);
	/** Shown in the dialog title when known. */
	readonly partnerName = input<string | null>(null);
	readonly proposed = output<DateProposal>();

	protected readonly noteMax = NOTE_MAX;
	protected readonly placeIdeas = PLACE_IDEAS;
	protected readonly serverError = signal<string | null>(null);
	protected readonly sent = signal(false);
	protected readonly minStart = signal(toLocalInputValue(new Date()));
	protected readonly maxStart = signal(toLocalInputValue(new Date(Date.now() + MAX_AHEAD_MS)));

	readonly target = computed(() => this.userId() ?? this.chatRoomId());

	private readonly model = signal<DateFormValue>({ ...EMPTY });

	protected readonly dateForm = form(
		this.model,
		(p) => {
			required(p.startsAt, { message: "Pick a day and a time." });
			validate(p.startsAt, ({ value }) => {
				const problem = startsAtProblem(value());
				return problem ? { kind: "startsAt", message: problem } : undefined;
			});
			required(p.place, { message: "Where do you want to meet?" });
			validate(p.place, ({ value }) =>
				value().trim() ? undefined : { kind: "blank", message: "Where do you want to meet?" },
			);
			maxLength(p.place, PLACE_MAX, { message: `Keep the place under ${PLACE_MAX} characters.` });
			maxLength(p.note, NOTE_MAX, { message: `Keep the note under ${NOTE_MAX} characters.` });
		},
		{
			submission: {
				action: async (f) => {
					this.serverError.set(null);
					const who = this.who();
					if (!who) {
						this.serverError.set("No one to invite.");
						return undefined;
					}
					const { startsAt, place, note } = f().value();
					const payload: NewDateProposal = {
						...who,
						startsAt: new Date(startsAt).toISOString(),
						place: place.trim(),
						...(note.trim() ? { note: note.trim() } : {}),
					};
					try {
						const date = await this.dates.propose(payload);
						this.sent.set(true);
						this.proposed.emit(date);
						return undefined;
					} catch (err) {
						const message = apiErrorMessage(err, "Could not send the invitation.");
						const field = serverField(f, message);
						if (field) return { kind: "server", message, fieldTree: field };
						this.serverError.set(message);
						return undefined;
					}
				},
			},
		},
	);

	open(): void {
		const now = Date.now();
		this.minStart.set(toLocalInputValue(new Date(now)));
		this.maxStart.set(toLocalInputValue(new Date(now + MAX_AHEAD_MS)));
		this.dateForm().reset({ ...EMPTY });
		this.serverError.set(null);
		this.sent.set(false);
		this.dialog().nativeElement.showModal();
	}

	close(): void {
		this.dialog().nativeElement.close();
	}

	protected pickPlace(idea: string): void {
		this.dateForm.place().value.set(idea);
	}

	/** Close when the click lands on the backdrop, outside the dialog box. */
	onDialogClick(event: MouseEvent): void {
		if (event.target === this.dialog().nativeElement) this.close();
	}

	private who(): { userId: string } | { chatRoomId: string } | null {
		const userId = this.userId();
		if (userId) return { userId };
		const chatRoomId = this.chatRoomId();
		return chatRoomId ? { chatRoomId } : null;
	}
}
