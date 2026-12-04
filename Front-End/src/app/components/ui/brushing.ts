import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ENSO_PATH } from "./brand";

let nextMaskId = 0;

/**
 * Loading indicator: a small ensō brushed over and over while the wait lasts, beside the label.
 * With reduced motion the ensō stays drawn and only breathes.
 */
@Component({
	selector: "app-brushing",
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { role: "status" },
	template: `
		<svg class="enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
			<defs>
				<mask [attr.id]="maskId" maskUnits="userSpaceOnUse">
					<circle
						class="brush"
						cx="50"
						cy="50"
						r="37"
						pathLength="1"
						transform="rotate(-72 50 50) scale(1 -1) translate(0 -100)"
					/>
				</mask>
			</defs>
			<path [attr.d]="enso" [attr.mask]="'url(#' + maskId + ')'" />
		</svg>
		<span>{{ label() }}</span>
	`,
	styles: `
		:host {
			display: inline-flex;
			align-items: center;
			gap: var(--space-2);
			color: var(--color-text-muted);
		}
		.enso {
			inline-size: 1.5em;
			block-size: 1.5em;
			fill: var(--color-accent);
		}
		.brush {
			fill: none;
			stroke: #fff;
			stroke-width: 28;
			stroke-dasharray: 1 1;
			animation: brushing 1.8s var(--ease-brush) infinite;
		}
		/* Draw, rest a moment on the finished circle, then lift it off and start again. */
		@keyframes brushing {
			0% {
				stroke-dashoffset: 1;
				opacity: 1;
			}
			60% {
				stroke-dashoffset: 0;
				opacity: 1;
			}
			85% {
				stroke-dashoffset: 0;
				opacity: 1;
			}
			100% {
				stroke-dashoffset: 0;
				opacity: 0;
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.brush {
				animation: none;
				stroke-dashoffset: 0;
			}
			.enso {
				animation: breathe 2.4s ease-in-out infinite;
			}
			@keyframes breathe {
				50% {
					opacity: 0.45;
				}
			}
		}
	`,
})
export class Brushing {
	readonly label = input("Loading…");
	protected readonly enso = ENSO_PATH;
	protected readonly maskId = `brushing-${nextMaskId++}`;
}
