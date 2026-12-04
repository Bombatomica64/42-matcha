import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { ENSO_PATH } from "../../components/ui/brand";
import { TokenStore } from "../../services/token-store";

/** Dedicated 404 screen with an open ensō mark and a clear way back. */
@Component({
	selector: "app-not-found",
	imports: [RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="not-found" aria-labelledby="not-found-title">
			<svg class="enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
				<path class="circle" [attr.d]="enso" />
				<circle class="seal" cx="75" cy="19" r="3.6" />
			</svg>
			<p class="code muted">404</p>
			<h1 id="not-found-title">This page isn't here.</h1>
			<p class="lead muted">The link may be outdated, or the address might have a small typo.</p>
			<div class="actions">
				@if (tokens.isLoggedIn()) {
					<a class="btn primary" routerLink="/discover">Back to Discover</a>
					<a class="btn" routerLink="/search">Open Search</a>
				} @else {
					<a class="btn primary" routerLink="/login">Log in</a>
					<a class="btn" routerLink="/register">Create an account</a>
				}
			</div>
		</section>
	`,
	styles: `
		:host {
			display: grid;
			place-items: center;
			min-block-size: 56dvh;
		}
		.not-found {
			display: grid;
			justify-items: center;
			gap: var(--space-3);
			max-inline-size: 32rem;
			padding: var(--space-6) var(--space-4);
			text-align: center;
		}
		.enso {
			inline-size: clamp(5.5rem, 22vw, 8rem);
			aspect-ratio: 1;
			margin-block-end: var(--space-1);
		}
		.circle {
			fill: color-mix(in srgb, var(--color-accent) 45%, transparent);
		}
		.seal {
			fill: var(--color-love);
		}
		.code {
			font-size: var(--font-size-sm);
			font-weight: 700;
			letter-spacing: 0.16em;
		}
		.lead {
			max-inline-size: 36ch;
		}
		.actions {
			display: flex;
			flex-wrap: wrap;
			justify-content: center;
			gap: var(--space-2);
			margin-block-start: var(--space-2);
		}
	`,
})
export class NotFound {
	protected readonly tokens = inject(TokenStore);
	protected readonly enso = ENSO_PATH;
}
