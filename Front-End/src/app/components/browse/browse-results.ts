import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import type { PublicUser } from "../../../types/matcha";
import { Brushing } from "../ui/brushing";
import { EmptyState } from "../ui/empty-state";
import { InView } from "./in-view";
import type { Pager } from "./pager";
import { UserCard } from "./user-card";

/** Grid of profile cards that loads the next page when the end comes into view. */
@Component({
	selector: "app-browse-results",
	imports: [EmptyState, UserCard, InView, Brushing],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (pager().total(); as total) {
			<p class="muted count">{{ total }} {{ total === 1 ? "profile" : "profiles" }}</p>
		}
		@if (pager().items().length) {
			<ul class="grid">
				@for (user of pager().items(); track user.id) {
					<li><app-user-card [user]="user" [eager]="$index < 8" [dealOrder]="$index % 12" /></li>
				}
			</ul>
		} @else if (!pager().loading() && !pager().error()) {
			<app-empty-state motif="enso" [title]="emptyText()" [detail]="emptyDetail()" />
		}
		@if (pager().error(); as error) {
			<p class="alert error" role="alert">
				{{ error }}
				<button type="button" class="btn small" (click)="pager().next()">Retry</button>
			</p>
		}
		@if (pager().loading()) {
			<app-brushing class="loading" />
		} @else if (pager().hasMore() && !pager().error()) {
			<div class="more" (appInView)="pager().next()">
				<button type="button" class="btn" (click)="pager().next()">Load more</button>
			</div>
		}
	`,
	styles: `
		:host {
			display: grid;
			gap: var(--space-4);
		}
		.grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr));
			/* Room between the prints so their angles never touch. */
			gap: var(--space-6) var(--space-5);
			padding-block: var(--space-2);
			margin: 0;
			padding-inline: 0;
			list-style: none;
		}
		@media (width < 30rem) {
			.grid {
				grid-template-columns: repeat(2, minmax(0, 1fr));
				gap: var(--space-5) var(--space-3);
			}
		}
		.more {
			display: flex;
			justify-content: center;
		}
	`,
})
export class BrowseResults {
	readonly pager = input.required<Pager<PublicUser>>();
	readonly emptyText = input("No profiles match these criteria.");
	readonly emptyDetail = input("Try loosening an age, distance, or interest filter to widen the circle.");
}
