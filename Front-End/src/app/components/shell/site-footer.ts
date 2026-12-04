import { ChangeDetectionStrategy, Component } from "@angular/core";

@Component({
	selector: "app-site-footer",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<p>Matcha &middot; a 42 school project &middot; {{ year }}</p>
		<p class="muted">Map data &copy; OpenStreetMap contributors</p>
	`,
	styles: `
		:host {
			display: flex;
			flex-wrap: wrap;
			justify-content: space-between;
			gap: var(--space-2);
			inline-size: min(100%, var(--content-width));
			margin-inline: auto;
			padding: var(--space-4);
			border-block-start: 1px solid var(--color-border);
			font-size: var(--font-size-sm);
		}
	`,
})
export class SiteFooter {
	protected readonly year = new Date().getFullYear();
}
