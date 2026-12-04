import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { ActivityRail } from "../../components/browse/activity-rail";
import { BrowseFilters } from "../../components/browse/browse-filters";
import { type BrowseCriteria, buildBrowseQuery, EMPTY_CRITERIA } from "../../components/browse/browse-query";
import { BrowseResults } from "../../components/browse/browse-results";
import { Pager } from "../../components/browse/pager";
import { SwipeDeck } from "../../components/browse/swipe-deck";
import { SwipeQueue } from "../../components/browse/swipe-queue";
import { ChatList } from "../../components/chat-list/chat-list";
import { Icon } from "../../components/ui/icon";
import { timeGreeting } from "../../services/greeting";
import { ProfileService } from "../../services/profile";
import { UsersService } from "../../services/users";

const PAGE_SIZE = 24;
const VIEW_KEY = "matcha.discover.view";

type DiscoverView = "swipe" | "grid";

function isFiltered(criteria: BrowseCriteria): boolean {
	return (Object.keys(criteria) as (keyof BrowseCriteria)[]).some(
		(key) => key !== "sort" && key !== "order" && criteria[key] !== EMPTY_CRITERIA[key],
	);
}

function savedView(): DiscoverView {
	try {
		return localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "swipe";
	} catch {
		return "swipe";
	}
}

/**
 * Suggested profiles, compatible both ways, nearest and most alike first. The page is the people
 * and nothing else: a swipe deck by default, or a grid. Sorting, filters (subject IV.3) and the
 * swipe/grid choice live behind one button, in a sheet; a dot on it says when filters apply.
 */
@Component({
	selector: "app-discover",
	imports: [ActivityRail, BrowseFilters, ChatList, BrowseResults, Icon, RouterLink, SwipeDeck],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="layout">
		<aside class="rail conversations" aria-label="Conversations">
			<app-chat-list />
		</aside>
		<section class="center">
			<header class="top">
				<h1 class="visually-hidden">Discover</h1>
				<p class="greeting">{{ greeting() }}</p>
				<button
					type="button"
					class="btn ghost icon-only tune"
					aria-haspopup="dialog"
					[attr.aria-label]="filtered() ? 'Sort and filter (filters on)' : 'Sort and filter'"
					title="Sort and filter"
					(click)="tuning.showModal()"
				>
					<app-icon name="filter" />
					@if (filtered()) {
						<span class="dot" aria-hidden="true"></span>
					}
				</button>
			</header>
			@if (profile.missing().length) {
				<p class="nudge">
					Your profile is almost ready — add {{ profile.missing().join(", ") }} on
					<a routerLink="/profile">your profile</a> for closer suggestions.
				</p>
			}
			@if (view() === "swipe") {
				<app-swipe-deck [queue]="queue" />
			} @else {
				<app-browse-results
					[pager]="pager"
					emptyText="No one matches these filters right now. Try loosening a range or checking back later."
				/>
			}
		</section>
		<aside class="rail activity" aria-label="Activity">
			<app-activity-rail />
		</aside>
		</div>

		<dialog #tuning class="tuning" aria-labelledby="tuning-title" (click)="closeOnBackdrop($event, tuning)">
			<div class="sheet">
				<header>
					<h2 id="tuning-title">Sort and filter</h2>
					<button type="button" class="btn ghost icon-only" aria-label="Close" (click)="tuning.close()">
						<app-icon name="x" />
					</button>
				</header>
				<div class="view-switch" role="group" aria-label="Show suggestions as">
					<button
						type="button"
						class="btn small"
						[class.primary]="view() === 'swipe'"
						[attr.aria-pressed]="view() === 'swipe'"
						(click)="show('swipe')"
					>
						<app-icon name="cards" [size]="16" /> Swipe
					</button>
					<button
						type="button"
						class="btn small"
						[class.primary]="view() === 'grid'"
						[attr.aria-pressed]="view() === 'grid'"
						(click)="show('grid')"
					>
						<app-icon name="grid" [size]="16" /> Grid
					</button>
				</div>
				<app-browse-filters [expanded]="true" (applied)="apply($event)" (confirmed)="tuning.close()" />
			</div>
		</dialog>
	`,
	styles: `
		/*
		 * The main page holds the whole app at once on a wide screen: conversations on the left,
		 * the people in the middle, what just happened on the right. Tablets keep the
		 * conversations; phones show the people only (the bottom bar reaches the rest).
		 */
		.layout {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-5);
			inline-size: min(100%, 84rem);
			margin-inline: auto;
		}
		.center {
			display: grid;
			align-content: start;
			gap: var(--space-4);
			min-inline-size: 0;
		}
		.rail {
			display: none;
			position: sticky;
			inset-block-start: var(--space-4);
			align-self: start;
			max-block-size: calc(100dvh - 7rem);
			overflow-y: auto;
			padding: var(--space-4);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface);
		}
		@media (width >= 56rem) {
			.layout {
				grid-template-columns: 17rem minmax(0, 1fr);
			}
			.conversations {
				display: block;
			}
		}
		@media (width >= 76rem) {
			.layout {
				grid-template-columns: 17rem minmax(0, 1fr) 18rem;
			}
			.activity {
				display: grid;
			}
		}
		.top {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-3);
		}
		.greeting {
			font-family: var(--font-display);
			font-size: var(--font-size-lg);
		}
		.tune {
			position: relative;
		}
		.dot {
			position: absolute;
			inset-block-start: 0.45rem;
			inset-inline-end: 0.45rem;
			inline-size: 0.5rem;
			block-size: 0.5rem;
			border-radius: 50%;
			background: var(--color-love);
			box-shadow: 0 0 0 2px var(--color-bg);
		}
		.nudge {
			padding: var(--space-3) var(--space-4);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm);
			background: var(--color-surface);
			font-size: var(--font-size-sm);
		}

		/* The sheet: centred over the page on wide screens, rising from the bottom on phones. */
		.tuning {
			inline-size: min(100% - 2rem, 44rem);
			max-block-size: min(90dvh, 52rem);
			padding: 0;
			animation: sheet-in 0.28s var(--ease-out);

			&::backdrop {
				animation: fade-in 0.28s ease-out;
			}
		}
		.sheet {
			display: grid;
			gap: var(--space-4);
			padding: var(--space-5);

			header {
				display: flex;
				align-items: center;
				justify-content: space-between;
			}
			h2 {
				font-size: var(--font-size-lg);
			}
		}
		.view-switch {
			display: flex;
			gap: var(--space-1);
		}
		@keyframes sheet-in {
			from {
				opacity: 0;
				translate: 0 0.75rem;
				scale: 0.98;
			}
		}
		@keyframes fade-in {
			from {
				opacity: 0;
			}
		}
		@media (width < 40rem) {
			.tuning {
				inline-size: 100%;
				max-inline-size: 100%;
				margin: auto 0 0;
				border-end-start-radius: 0;
				border-end-end-radius: 0;
				border-inline: 0;
				border-block-end: 0;
				animation-name: sheet-up;
			}
			@keyframes sheet-up {
				from {
					translate: 0 100%;
				}
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.tuning {
				animation-name: fade-in;
			}
		}
	`,
})
export class Discover {
	private readonly users = inject(UsersService);
	protected readonly profile = inject(ProfileService);
	private criteria: BrowseCriteria = { ...EMPTY_CRITERIA };
	/** True when any filter narrows the suggestions (sorting alone does not count). */
	protected readonly filtered = signal(false);

	protected readonly view = signal<DiscoverView>(savedView());
	protected readonly greeting = computed(() => timeGreeting(this.profile.profile()?.first_name));

	private readonly fetch = (page: number) =>
		this.users.discover(buildBrowseQuery(this.criteria, page, PAGE_SIZE));
	protected readonly pager = new Pager<PublicUser>(this.fetch);
	protected readonly queue = new SwipeQueue<PublicUser>(this.fetch);

	constructor() {
		void this.load();
	}

	protected show(view: DiscoverView): void {
		if (view === this.view()) return;
		this.view.set(view);
		try {
			localStorage.setItem(VIEW_KEY, view);
		} catch {
			// Not remembered; the choice still applies now.
		}
		// The other view may be stale: people were liked or passed meanwhile.
		void this.load();
	}

	protected apply(criteria: BrowseCriteria): void {
		this.criteria = criteria;
		this.filtered.set(isFiltered(criteria));
		void this.load();
	}

	/** A click on the backdrop lands on the dialog itself, outside the sheet: close. */
	protected closeOnBackdrop(event: MouseEvent, dialog: HTMLDialogElement): void {
		if (event.target === dialog) dialog.close();
	}

	private load(): Promise<void> {
		return this.view() === "swipe" ? this.queue.reset() : this.pager.reset();
	}
}
