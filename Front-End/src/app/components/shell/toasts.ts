import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { ToastService } from "../../services/toast";
import { Icon } from "../ui/icon";

@Component({
	selector: "app-toasts",
	imports: [RouterLink, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<ul aria-live="polite">
			@for (toast of toasts.toasts(); track toast.id) {
				<li [class]="toast.kind">
					@if (toast.link) {
						<a [routerLink]="toast.link" (click)="toasts.dismiss(toast.id)">{{ toast.text }}</a>
					} @else {
						<span>{{ toast.text }}</span>
					}
					<button type="button" class="btn ghost icon-only small" aria-label="Dismiss" (click)="toasts.dismiss(toast.id)">
						<app-icon name="x" [size]="16" />
					</button>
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
			inline-size: min(22rem, calc(100vw - 2 * var(--space-4)));
		}
		li {
			display: flex;
			align-items: center;
			gap: var(--space-2);
			padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
			border-radius: var(--radius-md);
			border-inline-start: 4px solid var(--color-accent);
			background: var(--color-surface);
			box-shadow: var(--shadow-md);

			&.success {
				border-color: var(--color-success);
			}
			&.error {
				border-color: var(--color-danger);
			}
			> :first-child {
				flex: 1;
			}
			a {
				color: inherit;
			}
		}
		@media (width < 48rem) {
			ul {
				--toast-offset: var(--bottom-nav-height);
			}
		}
	`,
})
export class Toasts {
	protected readonly toasts = inject(ToastService);
}
