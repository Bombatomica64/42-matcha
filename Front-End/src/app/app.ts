import { isPlatformBrowser } from "@angular/common";
import { ChangeDetectionStrategy, Component, effect, inject, PLATFORM_ID } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { CallOverlay } from "./components/call-overlay/call-overlay";
import { SiteFooter } from "./components/shell/site-footer";
import { SiteHeader } from "./components/shell/site-header";
import { Toasts } from "./components/shell/toasts";
import { NotificationService } from "./services/notification";
import { ProfileService } from "./services/profile";
import { TokenStore } from "./services/token-store";

@Component({
	selector: "app-root",
	imports: [RouterOutlet, SiteHeader, SiteFooter, Toasts, CallOverlay],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<a class="skip-link" href="#main">Skip to content</a>
		<!-- The session exists only in the browser, so the header is rendered there. -->
		<app-site-header ngSkipHydration />
		<main id="main" [class.signed-in]="tokens.isLoggedIn()">
			<router-outlet />
		</main>
		<app-site-footer />
		<app-toasts />
		@if (tokens.isLoggedIn()) {
			<app-call-overlay />
		}
	`,
	styles: `
		:host {
			display: grid;
			grid-template-rows: auto 1fr auto;
			min-block-size: 100dvh;
		}
		main {
			inline-size: 100%;
			min-inline-size: 0;
			padding: var(--space-5) var(--space-4);
		}
		@media (width < 48rem) {
			main {
				padding-block: var(--space-4);
			}
			:host:has(main.signed-in) app-site-footer {
				margin-block-end: var(--bottom-nav-height);
			}
		}
		.skip-link {
			position: absolute;
			inset-inline-start: var(--space-2);
			inset-block-start: -3rem;
			z-index: 1000;
			padding: var(--space-2) var(--space-3);
			background: var(--color-surface);

			&:focus {
				inset-block-start: var(--space-2);
			}
		}
	`,
})
export class App {
	protected readonly tokens = inject(TokenStore);
	private readonly notifications = inject(NotificationService);
	private readonly profile = inject(ProfileService);

	constructor() {
		const browser = isPlatformBrowser(inject(PLATFORM_ID));
		effect(() => {
			if (!browser) return;
			if (this.tokens.isLoggedIn()) {
				this.notifications.start();
				this.profile.load().catch(() => undefined);
			} else {
				this.notifications.stop();
				this.profile.clear();
			}
		});
	}
}
