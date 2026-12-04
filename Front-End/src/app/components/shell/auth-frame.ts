import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ENSO_PATH } from "../ui/brand";

/**
 * Frame for the signed-out pages (log in, sign up): the ensō, brushed once on arrival, beside the
 * projected form. On small screens the ensō shrinks above the form.
 */
@Component({
	selector: "app-auth-frame",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="intro">
			<svg class="enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
				<defs>
					<mask id="enso-brush" maskUnits="userSpaceOnUse">
						<!-- Traces the stroke the way the brush went: down from the top right, round, and out. -->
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
				<path [attr.d]="enso" mask="url(#enso-brush)" />
			</svg>
			<div class="words">
				<p class="name">Matcha</p>
				<p class="lede">Meet people nearby who share what you care about, and take it from a like to a first date.</p>
			</div>
		</div>
		<div class="form-side">
			<ng-content />
		</div>
	`,
	styles: `
		:host {
			display: grid;
			gap: var(--space-6);
			align-items: center;
			inline-size: min(100%, 64rem);
			margin-inline: auto;
			padding-block: var(--space-5);
		}
		.intro {
			display: grid;
			justify-items: start;
			gap: var(--space-4);
		}
		.enso {
			inline-size: clamp(6rem, 24vw, 16rem);
			aspect-ratio: 1;
			fill: var(--color-accent);
		}
		.brush {
			fill: none;
			stroke: #fff;
			stroke-width: 28;
			stroke-dasharray: 1 1;
			stroke-dashoffset: 1;
			animation: brush 1.6s cubic-bezier(0.55, 0.1, 0.35, 1) 0.15s forwards;
		}
		@keyframes brush {
			to {
				stroke-dashoffset: 0;
			}
		}
		.name {
			font-family: var(--font-display);
			font-weight: 500;
			font-size: var(--font-size-xxl);
			line-height: 1;
			letter-spacing: 0.01em;
		}
		.lede {
			max-inline-size: 26ch;
			margin-block-start: var(--space-3);
			color: var(--color-text-muted);
			font-size: var(--font-size-lg);
			line-height: 1.45;
		}
		.form-side {
			min-inline-size: 0;
		}

		@media (width >= 56rem) {
			:host {
				grid-template-columns: 1.1fr 1fr;
				gap: var(--space-7);
				padding-block: var(--space-7);
			}
		}
		@media (width < 56rem) {
			.intro {
				grid-template-columns: auto 1fr;
				align-items: center;
				gap: var(--space-4);
			}
			.enso {
				inline-size: 5rem;
			}
			.name {
				font-size: var(--font-size-xl);
			}
			.lede {
				margin-block-start: var(--space-1);
				font-size: var(--font-size-md);
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.brush {
				animation: none;
				stroke-dashoffset: 0;
			}
		}
	`,
})
export class AuthFrame {
	protected readonly enso = ENSO_PATH;
}
