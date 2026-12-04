import { HttpClient } from "@angular/common/http";
import { afterNextRender, Component, computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { firstValueFrom, map } from "rxjs";
import { environment } from "../../../environments/environment";

interface Provider {
	key: string;
	name: string;
}

/** Where each provider's sign-in starts on the API. Unknown keys are not shown. */
const START_PATHS: Record<string, string> = {
	google: "/auth/google",
	fortytwo: "/auth/fortytwo",
	university_saml: "/auth/university/login",
};

/**
 * "Continue with Google / 42" buttons (bonus). Shows only the providers the API has configured
 * (GET /auth/providers) and the `?error=oauth_failed` message. Drop `<app-oauth-buttons />`
 * on the login and register pages.
 */
@Component({
	selector: "app-oauth-buttons",
	template: `
		@if (failed()) {
			<p class="oauth__error" role="alert">
				Signing in with that provider did not work. Try again or use your password.
			</p>
		}
		@if (links().length) {
			<div class="oauth__divider"><span>or</span></div>
			<div class="oauth__list">
				@for (p of links(); track p.key) {
					<a
						class="oauth__btn"
						[class.oauth__btn--fortytwo]="p.key === 'fortytwo'"
						[href]="p.href"
					>
						@switch (p.key) {
							@case ("fortytwo") {
								<svg viewBox="0 0 24 24" aria-hidden="true">
									<path d="M2 14.5 9.5 7H13l-7.5 7.5H11V19H7.5v-4.5zM13.5 7H17v3.5L13.5 14zM17 10.5 20.5 7H22v1.5L18.5 12H22v3.5h-5z" />
								</svg>
							}
							@case ("google") {
								<svg viewBox="0 0 24 24" aria-hidden="true">
									<path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.2-4.8 3.2-8z" />
									<path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z" />
									<path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8z" />
									<path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.2 1.6l3.1-3.1A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z" />
								</svg>
							}
						}
						<span>Continue with {{ p.name }}</span>
					</a>
				}
			</div>
		}
	`,
	styles: `
		:host {
			display: grid;
			gap: 0.75rem;
			margin-top: 1rem;
		}
		.oauth__error {
			margin: 0;
			padding: 0.6rem 0.8rem;
			border-radius: 0.5rem;
			font-size: 0.9rem;
			color: var(--color-danger, #d93848);
			background: color-mix(in srgb, var(--color-danger, #d93848) 12%, transparent);
		}
		.oauth__divider {
			display: flex;
			align-items: center;
			gap: 0.75rem;
			font-size: 0.85rem;
			color: var(--color-text-muted, color-mix(in srgb, currentColor 60%, transparent));
		}
		.oauth__divider::before,
		.oauth__divider::after {
			content: "";
			flex: 1;
			border-top: 1px solid var(--color-border, color-mix(in srgb, currentColor 20%, transparent));
		}
		.oauth__list {
			display: grid;
			gap: 0.5rem;
		}
		.oauth__btn {
			display: flex;
			align-items: center;
			justify-content: center;
			gap: 0.6rem;
			padding: 0.65rem 1rem;
			border-radius: 999px;
			border: 1px solid var(--color-border, color-mix(in srgb, currentColor 25%, transparent));
			color: inherit;
			text-decoration: none;
			font-weight: 600;
			transition: background-color 0.15s ease, border-color 0.15s ease;
		}
		.oauth__btn:hover {
			border-color: var(--color-primary, #e0457b);
			background: color-mix(in srgb, var(--color-primary, #e0457b) 8%, transparent);
		}
		.oauth__btn:focus-visible {
			outline: 3px solid var(--color-primary, #e0457b);
			outline-offset: 2px;
		}
		.oauth__btn--fortytwo {
			background: #000;
			border-color: #000;
			color: #fff;
		}
		.oauth__btn--fortytwo:hover {
			background: #222;
			border-color: #222;
		}
		svg {
			width: 1.2rem;
			height: 1.2rem;
			fill: currentColor;
		}
	`,
})
export class OAuthButtons {
	private readonly http = inject(HttpClient);
	private readonly providers = signal<Provider[]>([]);

	protected readonly failed = toSignal(
		inject(ActivatedRoute).queryParamMap.pipe(map((q) => q.get("error") === "oauth_failed")),
		{ initialValue: false },
	);
	protected readonly links = computed(() =>
		this.providers()
			.filter((p) => START_PATHS[p.key])
			.map((p) => ({ ...p, href: `${environment.apiUrl}${START_PATHS[p.key]}` })),
	);

	constructor() {
		// Browser only: the page is server-rendered and the list is not needed for that.
		afterNextRender(() => void this.load());
	}

	private async load(): Promise<void> {
		try {
			const list = await firstValueFrom(
				this.http.get<Provider[]>(`${environment.apiUrl}/auth/providers`),
			);
			this.providers.set(Array.isArray(list) ? list : []);
		} catch {
			this.providers.set([]); // No buttons: password sign-in still works.
		}
	}
}
