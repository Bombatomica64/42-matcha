import { DatePipe } from "@angular/common";
import {
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	effect,
	inject,
	signal,
	untracked,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import type { AppNotification } from "../../../types/matcha";
import { Api } from "../../services/api";
import { describeNotification, NotificationService, notificationLink } from "../../services/notification";
import { EmptyState } from "../ui/empty-state";
import { Icon } from "../ui/icon";

@Component({
	selector: "app-notification-bell",
	imports: [RouterLink, DatePipe, EmptyState, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		"(document:click)": "onDocumentClick($event)",
		"(document:keydown.escape)": "open.set(false)",
	},
	template: `
		<button
			type="button"
			class="btn ghost icon-only bell"
			[attr.aria-expanded]="open()"
			aria-controls="notification-panel"
			[attr.aria-label]="label()"
			(click)="toggle()"
		>
			<span class="swing" [class.ringing]="ringing()" (animationend)="ringing.set(false)">
				<app-icon name="bell" />
			</span>
			@if (notifications.unreadCount(); as count) {
				<span class="badge count">{{ count > 99 ? "99+" : count }}</span>
			}
		</button>

		@if (open()) {
			<section id="notification-panel" class="panel" aria-label="Notifications">
				<header>
					<h2>Notifications</h2>
					<button
						type="button"
						class="btn ghost small"
						[disabled]="!notifications.unreadCount()"
						(click)="notifications.markAllRead()"
					>
						Mark all read
					</button>
				</header>
				@if (notifications.recent().length) {
					<ul>
						@for (n of notifications.recent(); track n.id) {
							<li [class.unread]="!n.read_at">
								<a [routerLink]="link(n)" (click)="openNotification(n)">
									@if (photo(n); as src) {
										<img class="avatar" [src]="src" alt="" width="40" height="40" />
									} @else {
										<span class="avatar placeholder"><app-icon name="user" /></span>
									}
									<span class="text">
										<span>{{ describe(n) }}</span>
										<time class="muted" [attr.datetime]="n.created_at">{{ n.created_at | date: "short" }}</time>
									</span>
								</a>
								@if (!n.read_at) {
									<button
										type="button"
										class="btn ghost icon-only small"
										aria-label="Mark as read"
										title="Mark as read"
										(click)="notifications.markRead(n.id)"
									>
										<app-icon name="check" [size]="16" />
									</button>
								}
							</li>
						}
					</ul>
				} @else {
					<app-empty-state
						motif="enso"
						[compact]="true"
						title="All quiet for now"
						detail="Likes, profile views, and messages will appear here as they happen."
					/>
				}
			</section>
		}
	`,
	styles: `
		:host {
			position: relative;
		}
		.bell {
			position: relative;
		}
		/* Swings from the bell's crown when something new arrives. */
		.swing {
			display: inline-grid;
			transform-origin: 50% 8%;
		}
		.ringing {
			animation: ring 0.9s var(--ease-out);
		}
		@keyframes ring {
			15% {
				transform: rotate(16deg);
			}
			35% {
				transform: rotate(-12deg);
			}
			55% {
				transform: rotate(7deg);
			}
			75% {
				transform: rotate(-3deg);
			}
		}
		.count {
			position: absolute;
			inset-block-start: 0;
			inset-inline-end: 0;
		}
		.panel {
			position: absolute;
			inset-inline-end: 0;
			inset-block-start: calc(100% + var(--space-2));
			z-index: 1000;
			inline-size: min(24rem, calc(100vw - 2rem));
			max-block-size: min(70dvh, 32rem);
			overflow-y: auto;
			background: var(--color-surface);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			box-shadow: var(--shadow-md);
			transform-origin: calc(100% - 1.25rem) 0;
			animation: panel-open 0.2s var(--ease-out);

			header {
				position: sticky;
				inset-block-start: 0;
				display: flex;
				align-items: center;
				justify-content: space-between;
				padding: var(--space-3) var(--space-4);
				background: inherit;
				border-block-end: 1px solid var(--color-border);
			}
			h2 {
				font-size: var(--font-size-md);
			}
			ul {
				list-style: none;
				margin: 0;
				padding: 0;
			}
			li {
				display: flex;
				align-items: center;
				gap: var(--space-2);
				padding-inline-end: var(--space-2);
				border-block-end: 1px solid var(--color-border);

				&.unread {
					background: var(--color-accent-soft);
				}
			}
			a {
				flex: 1;
				display: flex;
				align-items: center;
				gap: var(--space-3);
				padding: var(--space-3) var(--space-4);
				color: inherit;
				text-decoration: none;
				min-inline-size: 0;
			}
			.text {
				display: grid;
				font-size: var(--font-size-sm);
			}
			.placeholder {
				display: grid;
				place-items: center;
				color: var(--color-text-muted);
			}
		}
		@keyframes panel-open {
			from {
				opacity: 0;
				transform: translateY(-0.25rem) scale(0.97);
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.ringing {
				animation: none;
			}
			.panel {
				animation-name: fade-in;
			}
			@keyframes fade-in {
				from {
					opacity: 0;
				}
			}
		}
		@media (width < 40rem) {
			.panel {
				position: fixed;
				inset-inline: var(--space-2);
				inset-block-start: calc(var(--header-height) + var(--space-1));
				inline-size: auto;
			}
		}
	`,
})
export class NotificationBell {
	protected readonly notifications = inject(NotificationService);
	private readonly api = inject(Api);
	private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
	protected readonly open = signal(false);
	/** True while the bell swings for a notification that just arrived. */
	protected readonly ringing = signal(false);

	constructor() {
		// Ring whenever the unread count goes up: on a live notification, and once after sign-in
		// when unread ones were waiting.
		let previous: number | null = null;
		effect(() => {
			const count = this.notifications.unreadCount();
			if (previous !== null && count > previous) untracked(() => this.ringing.set(true));
			previous = count;
		});
	}

	protected readonly describe = describeNotification;
	protected readonly link = notificationLink;

	protected label(): string {
		const count = this.notifications.unreadCount();
		return count ? `Notifications, ${count} unread` : "Notifications";
	}

	protected toggle(): void {
		this.open.update((v) => !v);
		if (this.open()) void this.notifications.refresh();
	}

	protected photo(n: AppNotification): string | null {
		return this.api.mediaUrl(n.actor?.main_photo_url);
	}

	protected openNotification(n: AppNotification): void {
		if (!n.read_at) void this.notifications.markRead(n.id);
		this.open.set(false);
	}

	protected onDocumentClick(event: MouseEvent): void {
		if (this.open() && event.target instanceof Node && !this.host.nativeElement.contains(event.target)) {
			this.open.set(false);
		}
	}
}
