import { afterNextRender, Component, inject, signal } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { Brushing } from "../../components/ui/brushing";
import { AuthService } from "../../services/auth";

/**
 * Landing page of the OAuth redirect (`/oauth/callback?code=…`, bonus). Trades the single-use
 * code for the same token payload as a password login, stores it and goes home.
 * Client-rendered only (see app.routes.server.ts): the code must never be spent during SSR.
 */
@Component({
	selector: "app-oauth-callback",
	imports: [Brushing],
	template: `<app-brushing class="oauth-cb" aria-live="polite" [label]="message()" />`,
	styles: `
		:host {
			flex: 1;
			display: grid;
			place-items: center;
			min-height: 50vh;
		}
		.oauth-cb {
			font-size: var(--font-size-lg);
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
