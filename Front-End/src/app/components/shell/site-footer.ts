import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ENSO_PATH } from "../ui/brand";

@Component({
	selector: "app-site-footer",
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { role: "contentinfo" },
	template: `
		<p class="signature">
			<svg class="enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
				<path [attr.d]="enso" />
			</svg>
			<span>Matcha — a 42 school project, {{ year }}</span>
		</p>
		<p class="muted">Map data &copy; OpenStreetMap contributors</p>
	`,
	styles: `
		:host {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-2);
			inline-size: min(100%, var(--content-width));
			margin-inline: auto;
			padding: var(--space-4);
			border-block-start: 1px solid var(--color-border);
			font-size: var(--font-size-sm);
		}
		.signature {
			display: inline-flex;
			align-items: center;
			gap: var(--space-2);
		}
		.enso {
			inline-size: 1.15em;
			block-size: 1.15em;
			fill: color-mix(in srgb, var(--color-accent) 70%, transparent);
			flex-shrink: 0;
		}
	`,
})
export class SiteFooter {
	protected readonly year = new Date().getFullYear();
	protected readonly enso = ENSO_PATH;
}
