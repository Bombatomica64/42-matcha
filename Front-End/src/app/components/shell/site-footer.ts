import { ChangeDetectionStrategy, Component, computed, signal } from "@angular/core";
import { ENSO_PATH } from "../ui/brand";
import { FORTUNES, nextFortuneIndex } from "./omikuji";

@Component({
	selector: "app-site-footer",
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { role: "contentinfo" },
	template: `
		<div class="signature-wrap">
			<p class="signature">
				<button
					type="button"
					class="enso-btn"
					[class.whisking]="whisking()"
					aria-label="Draw a tea-house fortune"
					title="Draw a tea-house fortune"
					(click)="drawFortune()"
					(animationend)="whisking.set(false)"
				>
					<svg class="enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
						<path [attr.d]="enso" />
					</svg>
				</button>
				<span>Matcha — a 42 school project, {{ year }}</span>
			</p>
			<!-- The live region is always present so the first fortune is announced too. -->
			<p class="fortune-region" role="status" aria-live="polite">
				@if (fortune(); as slip) {
					<span class="fortune">
						<span class="fortune-mark" aria-hidden="true">籤</span>
						<span>{{ slip }}</span>
					</span>
				}
			</p>
		</div>
		<p class="muted">Map data &copy; OpenStreetMap contributors</p>
	`,
	styles: `
		:host {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-2) var(--space-4);
			inline-size: min(100%, var(--content-width));
			margin-inline: auto;
			padding: var(--space-4);
			border-block-start: 1px solid var(--color-border);
			font-size: var(--font-size-sm);
		}
		.signature-wrap {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-2) var(--space-3);
		}
		.signature {
			display: inline-flex;
			align-items: center;
			gap: var(--space-2);
		}
		.enso-btn {
			display: inline-grid;
			place-items: center;
			padding: 0.15rem;
			border: 0;
			border-radius: 50%;
			background: transparent;
			cursor: pointer;
			transition: transform 0.25s var(--ease-out);

			&:hover {
				transform: rotate(-16deg) scale(1.08);
			}
			&.whisking {
				animation: enso-whisk 420ms var(--ease-out);
			}
		}
		@keyframes enso-whisk {
			from {
				transform: rotate(0deg);
			}
			to {
				transform: rotate(-360deg);
			}
		}
		.enso {
			inline-size: 1.25em;
			block-size: 1.25em;
			fill: color-mix(in srgb, var(--color-accent) 76%, transparent);
			flex-shrink: 0;
		}
		.fortune-region {
			margin: 0;
		}
		/* Empty, it stays in the accessibility tree but takes no slot (or gap) in the flex row. */
		.fortune-region:empty {
			position: absolute;
		}
		.fortune {
			display: inline-flex;
			align-items: center;
			gap: var(--space-2);
			padding: var(--space-1) var(--space-3);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface);
			color: var(--color-text-muted);
			font-style: italic;
			animation: slip-in 260ms var(--ease-out) both;
		}
		.fortune-mark {
			display: inline-grid;
			place-items: center;
			inline-size: 1.2rem;
			block-size: 1.2rem;
			border: 1px solid var(--color-love);
			border-radius: 2px;
			color: var(--color-love);
			font-family: var(--font-display);
			font-size: 0.7rem;
			font-style: normal;
			font-weight: 700;
			flex-shrink: 0;
		}
		@keyframes slip-in {
			from {
				opacity: 0;
				transform: translateY(0.25rem);
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.enso-btn,
			.enso-btn:hover {
				transition: none;
				transform: none;
			}
			.enso-btn.whisking,
			.fortune {
				animation: none;
			}
		}
	`,
})
export class SiteFooter {
	protected readonly year = new Date().getFullYear();
	protected readonly enso = ENSO_PATH;
	private readonly fortuneIndex = signal<number | null>(null);
	protected readonly whisking = signal(false);
	protected readonly fortune = computed(() => {
		const i = this.fortuneIndex();
		return i === null ? null : FORTUNES[i];
	});

	protected drawFortune(): void {
		this.fortuneIndex.update((i) => nextFortuneIndex(i));
		this.whisking.set(false);
		queueMicrotask(() => this.whisking.set(true));
	}
}
