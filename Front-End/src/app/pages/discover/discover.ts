import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { BrowseFilters } from "../../components/browse/browse-filters";
import { type BrowseCriteria, buildBrowseQuery, EMPTY_CRITERIA } from "../../components/browse/browse-query";
import { BrowseResults } from "../../components/browse/browse-results";
import { Pager } from "../../components/browse/pager";
import { SwipeDeck } from "../../components/browse/swipe-deck";
import { SwipeQueue } from "../../components/browse/swipe-queue";
import { Icon } from "../../components/ui/icon";
import { timeGreeting } from "../../services/greeting";
import { ProfileService } from "../../services/profile";
import { UsersService } from "../../services/users";

const PAGE_SIZE = 24;
const VIEW_KEY = "matcha.discover.view";

type DiscoverView = "swipe" | "grid";

function savedView(): DiscoverView {
	try {
		return localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "swipe";
	} catch {
		return "swipe";
	}
}

/**
 * Suggested profiles, compatible both ways, nearest and most alike first. Shown as a swipe deck
 * by default, or as a grid; the choice is remembered in this browser.
 */
@Component({
	selector: "app-discover",
	imports: [BrowseFilters, BrowseResults, Icon, RouterLink, SwipeDeck],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page">
			<header class="page-header">
				<div class="heading">
					<p class="greeting muted">{{ greeting() }}</p>
					<h1>Discover</h1>
				</div>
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
			</header>
			@if (profile.missing().length) {
				<p class="nudge">
					Your profile is almost ready — add {{ profile.missing().join(", ") }} on
					<a routerLink="/profile">your profile</a> for closer suggestions.
				</p>
			}
			<app-browse-filters (applied)="apply($event)" />
			@if (view() === "swipe") {
				<app-swipe-deck [queue]="queue" />
			} @else {
				<app-browse-results
					[pager]="pager"
					emptyText="No one matches these filters right now. Try loosening a range or checking back later."
				/>
			}
		</section>
	`,
	styles: `
		.heading {
			display: grid;
			gap: var(--space-1);
		}
		.greeting {
			font-size: var(--font-size-sm);
		}
		.nudge {
			padding: var(--space-3) var(--space-4);
			border: 1px solid var(--color-border);
			border-inline-start: 4px solid var(--color-accent);
			border-radius: var(--radius-sm);
			background: var(--color-surface);
			font-size: var(--font-size-sm);
		}
		.view-switch {
			display: flex;
			gap: var(--space-1);
		}
	`,
})
export class Discover {
	private readonly users = inject(UsersService);
	protected readonly profile = inject(ProfileService);
	private criteria: BrowseCriteria = { ...EMPTY_CRITERIA };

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
		void this.load();
	}

	private load(): Promise<void> {
		return this.view() === "swipe" ? this.queue.reset() : this.pager.reset();
	}
}
