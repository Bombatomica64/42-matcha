import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { RouterLink, RouterLinkActive } from "@angular/router";
import { AuthService } from "../../services/auth";
import { NotificationService } from "../../services/notification";
import { ThemeService } from "../../services/theme";
import { TokenStore } from "../../services/token-store";
import { Brand } from "../ui/brand";
import { Icon, type IconName } from "../ui/icon";
import { NotificationBell } from "./notification-bell";

interface NavItem {
	path: string;
	label: string;
	icon: IconName;
}

const NAV: readonly NavItem[] = [
	{ path: "/discover", label: "Discover", icon: "compass" },
	{ path: "/search", label: "Search", icon: "search" },
	{ path: "/map", label: "Map", icon: "map" },
	{ path: "/dates", label: "Dates", icon: "calendar" },
	{ path: "/chat", label: "Chat", icon: "chat" },
	{ path: "/profile", label: "Profile", icon: "user" },
];

/**
 * Site header. Signed in, it carries the main navigation (a bottom bar on small screens),
 * the notification bell and a one-click logout.
 */
@Component({
	selector: "app-site-header",
	imports: [RouterLink, RouterLinkActive, Brand, Icon, NotificationBell],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { role: "banner" },
	template: `
		<div class="bar">
			<a class="brand" [routerLink]="tokens.isLoggedIn() ? '/discover' : '/login'" aria-label="Matcha home">
				<app-brand />
			</a>

			@if (tokens.isLoggedIn()) {
				<nav class="main-nav" aria-label="Main">
					@for (item of nav; track item.path) {
						<a [routerLink]="item.path" routerLinkActive="active" ariaCurrentWhenActive="page">
							<span class="icon-wrap">
								<app-icon [name]="item.icon" />
								@if (item.path === '/chat' && notifications.unreadMessages(); as unread) {
									<span class="badge" [attr.aria-label]="unread + ' unread messages'">{{ unread }}</span>
								}
							</span>
							<span class="label">{{ item.label }}</span>
						</a>
					}
				</nav>
				<div class="actions">
					<button
						type="button"
						class="btn ghost icon-only theme-toggle"
						[attr.aria-label]="themeLabel()"
						[attr.title]="themeLabel()"
						(click)="theme.toggle()"
					>
						<app-icon [name]="theme.mode() === 'dark' ? 'sun' : 'moon'" />
					</button>
					<app-notification-bell />
					<button
						type="button"
						class="btn ghost logout"
						aria-label="Log out"
						title="Log out"
						[disabled]="loggingOut()"
						(click)="logout()"
					>
						<app-icon name="logout" />
						<span class="logout-label">Log out</span>
					</button>
				</div>
			} @else {
				<div class="actions">
					<button
						type="button"
						class="btn ghost icon-only theme-toggle"
						[attr.aria-label]="themeLabel()"
						[attr.title]="themeLabel()"
						(click)="theme.toggle()"
					>
						<app-icon [name]="theme.mode() === 'dark' ? 'sun' : 'moon'" />
					</button>
					<a class="btn ghost" routerLink="/login" routerLinkActive="active">Log in</a>
					<a class="btn primary" routerLink="/register">Sign up</a>
				</div>
			}
		</div>
	`,
	styles: `
		:host {
			display: block;
			position: sticky;
			inset-block-start: 0;
			z-index: 900;
			/* No backdrop-filter: it would trap the fixed bottom nav inside the header. */
			background: var(--color-surface);
			border-block-end: 1px solid var(--color-border);
		}
		.bar {
			display: flex;
			align-items: center;
			gap: var(--space-4);
			block-size: var(--header-height);
			inline-size: min(100%, var(--content-width));
			margin-inline: auto;
			padding-inline: var(--space-4);
		}
		.brand {
			display: flex;
			align-items: center;
			gap: var(--space-2);
			color: var(--color-text);
			font-size: var(--font-size-lg);
			text-decoration: none;
		}
		.main-nav {
			display: flex;
			gap: var(--space-1);
			margin-inline: auto;

			a {
				display: flex;
				align-items: center;
				gap: var(--space-2);
				padding: var(--space-2) var(--space-3);
				border-radius: var(--radius-full);
				color: var(--color-text-muted);
				text-decoration: none;
				font-weight: 700;

				&:hover {
					color: var(--color-text);
					background: var(--color-surface-2);
				}
				&.active {
					color: var(--color-accent);
					background: var(--color-accent-soft);
				}
			}
		}
		.icon-wrap {
			position: relative;
			display: inline-flex;

			.badge {
				position: absolute;
				inset-block-start: -0.5rem;
				inset-inline-end: -0.75rem;
			}
		}
		.actions {
			display: flex;
			align-items: center;
			gap: var(--space-2);
			margin-inline-start: auto;
		}
		.theme-toggle app-icon {
			transition: transform 0.3s var(--ease-out);
		}
		.theme-toggle:hover app-icon {
			transform: rotate(-18deg);
		}
		@media (prefers-reduced-motion: reduce) {
			.theme-toggle app-icon {
				transition: none;
			}
			.theme-toggle:hover app-icon {
				transform: none;
			}
		}
		.main-nav + .actions {
			margin-inline-start: 0;
		}

		@media (48rem <= width < 68rem) {
			.main-nav .label {
				display: none;
			}
		}

		@media (width < 48rem) {
			.main-nav {
				position: fixed;
				inset-inline: 0;
				inset-block-end: 0;
				z-index: 900;
				justify-content: space-around;
				block-size: var(--bottom-nav-height);
				padding-block-end: env(safe-area-inset-bottom);
				background: var(--color-surface);
				border-block-start: 1px solid var(--color-border);

				/* Six tabs share the width evenly; none may push the page wider than the phone. */
				a {
					flex: 1 1 0;
					min-inline-size: 0;
					flex-direction: column;
					gap: 0;
					padding: var(--space-1) 0;
					border-radius: var(--radius-sm);
					font-size: 0.75rem;
				}
			}
			.main-nav + .actions {
				margin-inline-start: auto;
			}
			.logout-label {
				display: none;
			}
		}
	`,
})
export class SiteHeader {
	protected readonly tokens = inject(TokenStore);
	protected readonly notifications = inject(NotificationService);
	protected readonly theme = inject(ThemeService);
	private readonly auth = inject(AuthService);
	protected readonly nav = NAV;
	protected readonly loggingOut = signal(false);

	protected themeLabel(): string {
		return this.theme.mode() === "dark" ? "Switch to day tea house" : "Switch to night tea house";
	}

	protected async logout(): Promise<void> {
		this.loggingOut.set(true);
		try {
			await this.auth.logout();
		} finally {
			this.loggingOut.set(false);
		}
	}
}
