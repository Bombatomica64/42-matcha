import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { TOAST_LIFETIME_MS, ToastService } from "../../services/toast";
import { Icon } from "../ui/icon";

@Component({
	selector: "app-toasts",
	imports: [RouterLink, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { "[style.--toast-lifetime]": "lifetime" },
	template: `
		<ul aria-live="polite">
			@for (toast of toasts.toasts(); track toast.id) {
				<li
					[class]="toast.kind"
					[class.paused]="toast.paused"
					(pointerenter)="toasts.hold(toast.id, 'pointer')"
					(pointerleave)="toasts.release(toast.id, 'pointer')"
					(focusin)="toasts.hold(toast.id, 'focus')"
					(focusout)="focusLeft(toast.id, $event)"
				>
					<span class="kind-mark" aria-hidden="true">
						@switch (toast.kind) {
							@case ("love") {
								<app-icon name="heart" [size]="14" [filled]="true" />
							}
							@case ("success") {
								<app-icon name="check" [size]="14" />
							}
							@case ("error") {
								<app-icon name="x" [size]="14" />
							}
							@default {
								<span class="dot"></span>
							}
						}
					</span>
					@if (toast.link) {
						<a class="body" [routerLink]="toast.link" (click)="toasts.dismiss(toast.id)">{{ toast.text }}</a>
					} @else {
						<span class="body">{{ toast.text }}</span>
					}
					<button
						type="button"
						class="btn ghost icon-only small"
						aria-label="Dismiss"
						(click)="toasts.dismiss(toast.id)"
					>
						<app-icon name="x" [size]="16" />
					</button>
					<span class="timer" aria-hidden="true"></span>
				</li>
			}
		</ul>
	`,
	styles: `
		ul {
			position: fixed;
			inset-inline-end: var(--space-4);
			inset-block-end: calc(var(--space-4) + var(--toast-offset, 0px));
			z-index: 1100;
			display: grid;
			gap: var(--space-2);
			margin: 0;
			padding: 0;
			list-style: none;
			inline-size: min(22.5rem, calc(100vw - 2 * var(--space-4)));
		}
		li {
			position: relative;
			display: flex;
			align-items: center;
			gap: var(--space-2);
			overflow: hidden;
			padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
			border: 1px solid var(--color-border);
			border-inline-start: 4px solid var(--color-accent);
			border-radius: var(--radius-md);
			background: var(--color-surface);
			box-shadow: var(--shadow-md);
			animation: toast-in 260ms var(--ease-out) both;

			&.success {
				border-inline-start-color: var(--color-success);
			}
			&.love {
				border-inline-start-color: var(--color-love);
			}
			&.error {
				border-inline-start-color: var(--color-danger);
			}
			&.paused .timer {
				animation-play-state: paused;
			}
		}
		.kind-mark {
			display: inline-grid;
			place-items: center;
			inline-size: 1.5rem;
			block-size: 1.5rem;
			border-radius: 50%;
			background: var(--color-accent-soft);
			color: var(--color-accent);
			flex-shrink: 0;

			.dot {
				inline-size: 0.4rem;
				block-size: 0.4rem;
				border-radius: 50%;
				background: currentColor;
			}
		}
		li.love .kind-mark {
			background: var(--color-love-soft);
			color: var(--color-love);
		}
		li.success .kind-mark {
			background: var(--color-success-soft);
			color: var(--color-success);
		}
		li.error .kind-mark {
			background: var(--color-danger-soft);
			color: var(--color-danger);
		}
		.body {
			flex: 1;
			min-inline-size: 0;
			font-size: var(--font-size-sm);
			line-height: 1.4;
			color: inherit;
		}
		.timer {
			position: absolute;
			inset-inline: 0;
			inset-block-end: 0;
			block-size: 2px;
			background: color-mix(in srgb, var(--color-accent) 40%, transparent);
			transform-origin: left center;
			animation: toast-timer var(--toast-lifetime) linear forwards;
		}
		li.love .timer {
			background: color-mix(in srgb, var(--color-love) 45%, transparent);
		}
		li.error .timer {
			background: color-mix(in srgb, var(--color-danger) 45%, transparent);
		}
		@keyframes toast-in {
			from {
				opacity: 0;
				transform: translateY(0.6rem) scale(0.97);
			}
		}
		@keyframes toast-timer {
			from {
				transform: scaleX(1);
			}
			to {
				transform: scaleX(0);
			}
		}
		@media (width < 48rem) {
			ul {
				--toast-offset: var(--bottom-nav-height);
			}
		}
		@media (prefers-reduced-motion: reduce) {
			li {
				animation: toast-fade 160ms ease both;
			}
			.timer {
				display: none;
			}
			@keyframes toast-fade {
				from {
					opacity: 0;
				}
			}
		}
	`,
})
export class Toasts {
	protected readonly toasts = inject(ToastService);
	/** The bar runs for exactly the service's lifetime and pauses with it (`li.paused`). */
	protected readonly lifetime = `${TOAST_LIFETIME_MS}ms`;

	protected focusLeft(id: number, event: FocusEvent): void {
		const item = event.currentTarget as HTMLElement;
		if (item.contains(event.relatedTarget as Node | null)) return;
		this.toasts.release(id, "focus");
	}
}
