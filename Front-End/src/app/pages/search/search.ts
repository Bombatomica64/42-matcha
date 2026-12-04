import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import type { PublicUser } from "../../../types/matcha";
import { BrowseFilters } from "../../components/browse/browse-filters";
import { type BrowseCriteria, buildBrowseQuery } from "../../components/browse/browse-query";
import { BrowseResults } from "../../components/browse/browse-results";
import { Pager } from "../../components/browse/pager";
import { EmptyState } from "../../components/ui/empty-state";
import { UsersService } from "../../services/users";

const PAGE_SIZE = 24;

/** Advanced search: age and fame ranges, a place and radius, interest tags. */
@Component({
	selector: "app-search",
	imports: [BrowseFilters, BrowseResults, EmptyState],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page">
			<header class="page-header">
				<h1>Search</h1>
			</header>
			<app-browse-filters [withLocation]="true" (applied)="apply($event)" />
			@if (searched()) {
				<app-browse-results [pager]="pager" />
			} @else {
				<app-empty-state
					motif="enso"
					title="Search by what matters to you"
					detail="Choose one or more criteria, then search."
				/>
			}
		</section>
	`,
})
export class Search {
	private readonly users = inject(UsersService);
	private criteria: BrowseCriteria | null = null;
	protected readonly searched = signal(false);

	protected readonly pager = new Pager<PublicUser>((page) => {
		const criteria = this.criteria;
		if (!criteria) return Promise.reject(new Error("No criteria"));
		return this.users.search(buildBrowseQuery(criteria, page, PAGE_SIZE));
	});

	protected apply(criteria: BrowseCriteria): void {
		this.criteria = criteria;
		this.searched.set(true);
		void this.pager.reset();
	}
}
