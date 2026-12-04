import { ChangeDetectionStrategy, Component } from "@angular/core";

/** Placeholder until advanced search lands in the next pull request. */
@Component({
	selector: "app-search",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page">
			<h1>Search</h1>
			<p class="muted">Advanced search is coming soon.</p>
		</section>
	`,
})
export class Search {}
