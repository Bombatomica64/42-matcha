import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { BrowseFilters } from "../../components/browse/browse-filters";
import { type BrowseCriteria, buildBrowseQuery, EMPTY_CRITERIA } from "../../components/browse/browse-query";
import { BrowseResults } from "../../components/browse/browse-results";
import { Pager } from "../../components/browse/pager";
import { ProfileService } from "../../services/profile";
import { UsersService } from "../../services/users";

const PAGE_SIZE = 24;

/** Suggested profiles, compatible both ways, nearest and most alike first. */
@Component({
	selector: "app-discover",
	imports: [BrowseFilters, BrowseResults, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page">
			<header class="page-header">
				<h1>Discover</h1>
			</header>
			@if (profile.missing().length) {
				<p class="alert info">
					Complete <a routerLink="/profile">your profile</a> to get better suggestions: add
					{{ profile.missing().join(", ") }}.
				</p>
			}
			<app-browse-filters (applied)="apply($event)" />
			<app-browse-results
				[pager]="pager"
				emptyText="No suggestions with these filters. Try widening them."
			/>
		</section>
	`,
})
export class Discover {
	private readonly users = inject(UsersService);
	protected readonly profile = inject(ProfileService);
	private criteria: BrowseCriteria = { ...EMPTY_CRITERIA };

	protected readonly pager = new Pager<PublicUser>((page) =>
		this.users.discover(buildBrowseQuery(this.criteria, page, PAGE_SIZE)),
	);

	constructor() {
		void this.pager.reset();
	}

	protected apply(criteria: BrowseCriteria): void {
		this.criteria = criteria;
		void this.pager.reset();
	}
}
