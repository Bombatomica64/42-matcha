import { ChangeDetectionStrategy, Component, type ElementRef, viewChild } from "@angular/core";
import { ENSO_PATH } from "../ui/brand";

/**
 * Frame for the signed-out pages (log in, sign up): the ensō, brushed once on arrival and
 * signed with a vermilion/ume hanko chop (縁, fated bond), beside the projected form.
 * Hovering or clicking the calligraphy mark redraws the stroke.
 */
@Component({
	selector: "app-auth-frame",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="intro">
			<div class="calligraphy" (mouseenter)="rebrush()" (click)="rebrush()">
				<svg class="enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
					<defs>
						<mask id="enso-brush" maskUnits="userSpaceOnUse">
							<!-- Traces the stroke the way the brush went: down from the top right, round, and out. -->
							<circle
								#brush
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
				<span #seal class="hanko" aria-hidden="true" title="En — fated connection">縁</span>
			</div>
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
		.calligraphy {
			position: relative;
			display: inline-grid;
			place-items: center;
			cursor: pointer;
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
			animation: brush 1.6s var(--ease-brush) 0.15s forwards;
		}
		@keyframes brush {
			to {
				stroke-dashoffset: 0;
			}
		}
		/* Carved ume hanko chop (縁 — bond/fate), pressed onto the paper as the brush lifts. */
		.hanko {
			position: absolute;
			inset-block-end: 6%;
			inset-inline-end: -2%;
			display: grid;
			place-items: center;
			inline-size: clamp(1.5rem, 4.5vw, 2.35rem);
			block-size: clamp(1.5rem, 4.5vw, 2.35rem);
			border: 2px solid var(--color-love);
			outline: 1px solid var(--color-love);
			outline-offset: 2px;
			border-radius: 3px;
			background: color-mix(in srgb, var(--color-surface) 92%, transparent);
			color: var(--color-love);
			font-family: var(--font-display);
			font-size: clamp(0.85rem, 2.4vw, 1.25rem);
			font-weight: 700;
			line-height: 1;
			rotate: -5deg;
			opacity: 0;
			animation: seal-stamp 240ms var(--ease-out) 1.45s forwards;
			user-select: none;
		}
		@keyframes seal-stamp {
			from {
				opacity: 0;
				scale: 1.28;
			}
			to {
				opacity: 1;
				scale: 1;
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
			.hanko {
				inline-size: 1.4rem;
				block-size: 1.4rem;
				font-size: 0.8rem;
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
			.hanko {
				animation: none;
				opacity: 1;
			}
		}
	`,
})
export class AuthFrame {
	protected readonly enso = ENSO_PATH;
	private readonly brush = viewChild.required<ElementRef<SVGCircleElement>>("brush");
	private readonly seal = viewChild.required<ElementRef<HTMLElement>>("seal");
	private stroke: Animation | null = null;
	private chop: Animation | null = null;

	/** Redraw the ensō and re-press the hanko seal, unless already drawing or reduced motion is on. */
	protected rebrush(): void {
		const circle = this.brush().nativeElement;
		const hanko = this.seal().nativeElement;
		if (typeof circle.animate !== "function" || typeof hanko.animate !== "function") return;
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		if (circle.getAnimations().some((a) => a.playState === "running")) return;
		this.stroke?.cancel();
		this.chop?.cancel();
		this.stroke = circle.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
			duration: 1100,
			easing: "cubic-bezier(0.55, 0.1, 0.35, 1)",
			fill: "forwards",
		});
		this.chop = hanko.animate(
			[
				{ opacity: 0, scale: "1.28" },
				{ opacity: 1, scale: "1" },
			],
			{
				duration: 240,
				delay: 950,
				easing: "cubic-bezier(0.16, 1, 0.3, 1)",
				fill: "both",
			},
		);
	}
}
