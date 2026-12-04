import { DatePipe } from "@angular/common";
import { Component, computed, inject, type OnInit, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { Brushing } from "../../components/ui/brushing";
import { EmptyState, type EmptyMotif } from "../../components/ui/empty-state";
import { Api, apiErrorMessage } from "../../services/api";
import {
	type DateAction,
	type DateParticipant,
	type DateProposal,
	type DateScope,
	DatesApi,
} from "../../services/dates-api";
import { buildIcs, downloadIcs } from "../../utils/ics";
import { relativeDateHint } from "../../utils/relative-date";

const DATE_DURATION_MINUTES = 120;

interface Tab {
	scope: DateScope;
	label: string;
	emptyTitle: string;
	emptyDetail: string;
	emptyAction?: { label: string; link: string };
	motif: EmptyMotif;
}

@Component({
	selector: "app-dates",
	imports: [Brushing, DatePipe, EmptyState, RouterLink],
	templateUrl: "./dates.html",
	styleUrl: "./dates.scss",
})
export class Dates implements OnInit {
	private readonly api = inject(Api);
	private readonly dates = inject(DatesApi);

	readonly tabs: readonly Tab[] = [
		{
			scope: "upcoming",
			label: "Upcoming",
			emptyTitle: "No upcoming dates yet",
			emptyDetail: "Once you and a match agree on a time and place, your date appears here.",
			emptyAction: { label: "Open chat", link: "/chat" },
			motif: "cup",
		},
		{
			scope: "pending",
			label: "Pending",
			emptyTitle: "No invitations waiting",
			emptyDetail: "You can propose a date from any conversation once you're connected.",
			emptyAction: { label: "Open chat", link: "/chat" },
			motif: "pair",
		},
		{
			scope: "past",
			label: "Past",
			emptyTitle: "No past dates yet",
			emptyDetail: "Earlier, declined, and cancelled invitations are kept here for reference.",
			motif: "enso",
		},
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
			this.error.set(apiErrorMessage(error, "We couldn't load your dates. Refresh or try again in a moment."));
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
			this.error.set(apiErrorMessage(error, "That didn't go through. Check your connection and try again."));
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

	countdown(date: DateProposal): string | null {
		if (date.status === "declined" || date.status === "cancelled") return null;
		return relativeDateHint(date.starts_at);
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
