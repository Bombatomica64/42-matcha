import { afterNextRender, Component, inject, signal } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { AuthService } from "../../services/auth";

/**
 * Landing page of the OAuth redirect (`/oauth/callback?code=…`, bonus). Trades the single-use
 * code for the same token payload as a password login, stores it and goes home.
 * Client-rendered only (see app.routes.server.ts): the code must never be spent during SSR.
 */
@Component({
	selector: "app-oauth-callback",
	template: `
		<div class="oauth-cb" role="status" aria-live="polite">
			<span class="oauth-cb__spinner" aria-hidden="true"></span>
			<p>{{ message() }}</p>
		</div>
	`,
	styles: `
		:host {
			flex: 1;
			display: grid;
			place-items: center;
			min-height: 50vh;
		}
		.oauth-cb {
			display: grid;
			justify-items: center;
			gap: 1rem;
		}
		.oauth-cb p {
			margin: 0;
		}
		.oauth-cb__spinner {
			width: 2.25rem;
			height: 2.25rem;
			border-radius: 50%;
			border: 3px solid color-mix(in srgb, var(--color-primary, #e0457b) 25%, transparent);
			border-top-color: var(--color-primary, #e0457b);
			animation: spin 0.8s linear infinite;
		}
		@keyframes spin {
			to {
				transform: rotate(1turn);
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.oauth-cb__spinner {
				animation-duration: 3s;
			}
		}
	`,
})
export class OAuthCallback {
	private readonly auth = inject(AuthService);
	private readonly router = inject(Router);
	private readonly route = inject(ActivatedRoute);

	protected readonly message = signal("Signing you in…");

	constructor() {
		afterNextRender(() => void this.exchange());
	}

	private async exchange(): Promise<void> {
		const code = this.route.snapshot.queryParamMap.get("code");
		if (!code) {
			await this.fail();
			return;
		}
		try {
			await this.auth.completeOAuth(code);
			// replaceUrl: the spent code must not stay in history.
			await this.router.navigate(["/discover"], { replaceUrl: true });
		} catch {
			await this.fail();
		}
	}

	private async fail(): Promise<void> {
		this.message.set("Sign-in failed. Taking you back…");
		await this.router.navigate(["/login"], {
			queryParams: { error: "oauth_failed" },
			replaceUrl: true,
		});
	}
}
