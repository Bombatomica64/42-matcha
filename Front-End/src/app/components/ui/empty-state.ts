import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ENSO_PATH } from "./brand";

export type EmptyMotif = "enso" | "pair" | "cup";

/**
 * Quiet tea-house empty state: a brushed ensō-family inline mark, a Mincho title, an optional
 * plain-language note, and an optional projected next step (button or link).
 */
@Component({
	selector: "app-empty-state",
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { "[class.compact]": "compact()" },
	template: `
		<div class="mark" aria-hidden="true">
			@switch (motif()) {
				@case ("pair") {
					<svg viewBox="0 0 144 100" focusable="false">
						<g class="enso-primary">
							<path [attr.d]="enso" />
						</g>
						<g class="enso-love" transform="translate(46 4) scale(0.92)">
							<path [attr.d]="enso" />
						</g>
					</svg>
				}
				@case ("cup") {
					<svg viewBox="0 0 100 100" focusable="false">
						<path
							class="stroke-muted"
							d="M39 24c0-5 4-7 4-12M55 26c0-5 4-7 4-12"
							fill="none"
							stroke-width="2.4"
							stroke-linecap="round"
						/>
						<path
							class="stroke-primary"
							d="M22 40h56c-1 22-11 35-28 35S23 62 22 40Z"
							fill="none"
							stroke-width="3"
							stroke-linejoin="round"
						/>
						<path
							class="stroke-primary"
							d="M36 76h28M16 83h68"
							fill="none"
							stroke-width="2.6"
							stroke-linecap="round"
						/>
					</svg>
				}
				@default {
					<svg viewBox="0 0 100 100" focusable="false">
						<path class="enso-primary" [attr.d]="enso" />
					</svg>
				}
			}
		</div>
		<p class="title">{{ title() }}</p>
		@if (detail()) {
			<p class="detail">{{ detail() }}</p>
		}
		<div class="action">
			<ng-content />
		</div>
	`,
	styles: `
		:host {
			display: grid;
			justify-items: center;
			gap: var(--space-2);
			padding: var(--space-6) var(--space-4);
			text-align: center;
		}
		:host(.compact) {
			padding: var(--space-5) var(--space-4);
			gap: var(--space-2);
		}
		.mark {
			display: grid;
			place-items: center;
			margin-block-end: var(--space-1);

			svg {
				block-size: 3.5rem;
				inline-size: auto;
			}
		}
		:host(.compact) .mark svg {
			block-size: 2.5rem;
		}
		.enso-primary {
			fill: color-mix(in srgb, var(--color-accent) 42%, transparent);
		}
		.enso-love {
			fill: color-mix(in srgb, var(--color-love) 38%, transparent);
		}
		.stroke-primary {
			stroke: color-mix(in srgb, var(--color-accent) 55%, transparent);
		}
		.stroke-muted {
			stroke: color-mix(in srgb, var(--color-text-muted) 45%, transparent);
		}
		.title {
			font-family: var(--font-display);
			font-weight: 500;
			font-size: var(--font-size-lg);
			line-height: 1.25;
			color: var(--color-text);
			text-wrap: balance;
		}
		:host(.compact) .title {
			font-size: var(--font-size-md);
		}
		.detail {
			max-inline-size: 38ch;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm);
			line-height: 1.55;
		}
		.action {
			display: flex;
			flex-wrap: wrap;
			justify-content: center;
			gap: var(--space-2);
			margin-block-start: var(--space-2);

			&:empty {
				display: none;
			}
		}
	`,
})
export class EmptyState {
	readonly title = input.required<string>();
	readonly detail = input<string | null>(null);
	readonly motif = input<EmptyMotif>("enso");
	readonly compact = input(false);
	protected readonly enso = ENSO_PATH;
}
