import { DatePipe } from "@angular/common";
import { Component, computed, inject, type OnInit, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { Api, apiErrorMessage } from "../../services/api";
import {
	type DateAction,
	type DateParticipant,
	type DateProposal,
	type DateScope,
	DatesApi,
} from "../../services/dates-api";
import { buildIcs, downloadIcs } from "../../utils/ics";

const DATE_DURATION_MINUTES = 120;

interface Tab {
	scope: DateScope;
	label: string;
	empty: string;
}

@Component({
	selector: "app-dates",
	imports: [DatePipe, RouterLink],
	templateUrl: "./dates.html",
	styleUrl: "./dates.scss",
})
export class Dates implements OnInit {
	private readonly api = inject(Api);
	private readonly dates = inject(DatesApi);

	readonly tabs: readonly Tab[] = [
		{ scope: "upcoming", label: "Upcoming", empty: "No confirmed dates yet." },
		{ scope: "pending", label: "Pending", empty: "No invitations waiting for an answer." },
		{ scope: "past", label: "Past", empty: "Nothing here yet." },
	];

	readonly active = signal<DateScope>("upcoming");
	readonly lists = signal<Record<DateScope, DateProposal[]>>({
		upcoming: [],
		pending: [],
		past: [],
	});
	readonly loading = signal(true);
	readonly error = signal<string | null>(null);
	/** Id of the date whose action is in flight. */
	readonly busyId = signal<string | null>(null);

	readonly activeTab = computed(
		() => this.tabs.find((t) => t.scope === this.active()) ?? this.tabs[0],
	);
	readonly items = computed(() => this.lists()[this.active()]);
	readonly incomingPending = computed(
		() => this.lists().pending.filter((d) => d.direction === "incoming").length,
	);

	ngOnInit(): void {
		void this.reload();
	}

	select(scope: DateScope): void {
		this.active.set(scope);
	}

	/** Arrow keys move between tabs, as in the WAI-ARIA tabs pattern. */
	onTabKeydown(event: KeyboardEvent, index: number): void {
		if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
		event.preventDefault();
		const next = (index + (event.key === "ArrowRight" ? 1 : -1) + this.tabs.length) % this.tabs.length;
		this.active.set(this.tabs[next].scope);
		const target = (event.currentTarget as HTMLElement).parentElement?.children[next];
		if (target instanceof HTMLElement) target.focus();
	}

	async reload(): Promise<void> {
		this.loading.set(true);
		this.error.set(null);
		try {
			const [upcoming, pending, past] = await Promise.all([
				this.dates.list("upcoming"),
				this.dates.list("pending"),
				this.dates.list("past"),
			]);
			this.lists.set({ upcoming, pending, past });
		} catch (error) {
			this.error.set(apiErrorMessage(error, "Could not load your dates."));
		} finally {
			this.loading.set(false);
		}
	}

	partner(date: DateProposal): DateParticipant {
		return date.direction === "outgoing" ? date.recipient : date.proposer;
	}

	photo(person: DateParticipant): string | null {
		return this.api.mediaUrl(person.main_photo_url);
	}

	canAnswer(date: DateProposal): boolean {
		return date.status === "pending" && date.direction === "incoming" && this.isFuture(date);
	}

	canCancel(date: DateProposal): boolean {
		if (!this.isFuture(date)) return false;
		return (
			date.status === "accepted" || (date.status === "pending" && date.direction === "outgoing")
		);
	}

	canExport(date: DateProposal): boolean {
		return date.status === "accepted" && this.isFuture(date);
	}

	async act(date: DateProposal, action: DateAction): Promise<void> {
		if (this.busyId()) return;
		this.busyId.set(date.id);
		this.error.set(null);
		try {
			await this.dates.act(date.id, action);
			this.busyId.set(null);
			await this.reload();
		} catch (error) {
			this.busyId.set(null);
			await this.reload();
			this.error.set(apiErrorMessage(error, "That did not work. Please try again."));
		}
	}

	addToCalendar(date: DateProposal): void {
		const partner = this.partner(date);
		const ics = buildIcs({
			uid: `${date.id}@matcha`,
			start: new Date(date.starts_at),
			durationMinutes: DATE_DURATION_MINUTES,
			summary: `Date with ${partner.name}`,
			location: date.place,
			description: date.note ?? undefined,
		});
		downloadIcs(`date-with-${partner.name}`, ics);
	}

	statusLabel(date: DateProposal): string {
		if (date.status === "pending") {
			if (!this.isFuture(date)) return "Expired";
			return date.direction === "incoming" ? "Waiting for you" : "Waiting for them";
		}
		return { accepted: "Confirmed", declined: "Declined", cancelled: "Cancelled" }[date.status];
	}

	private isFuture(date: DateProposal): boolean {
		return new Date(date.starts_at).getTime() > Date.now();
	}
}
