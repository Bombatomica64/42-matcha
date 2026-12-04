import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { AppNotification } from "../../../types/matcha";
import { Api } from "../../services/api";
import { type DateProposal, DatesApi } from "../../services/dates-api";
import { describeNotification, NotificationService, notificationLink } from "../../services/notification";
import { ProfileService } from "../../services/profile";
import { relativeDateHint } from "../../utils/relative-date";
import { Icon } from "../ui/icon";

/** How many of the latest notifications the rail lists; the bell keeps the full list. */
const SHOWN = 6;

/**
 * Discover's side column: the next date you have agreed to, then what happened lately (likes,
 * visits, matches, messages). Everything links to where you can act on it.
 */
@Component({
	selector: "app-activity-rail",
	imports: [DatePipe, Icon, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (nextDate(); as date) {
			<section aria-labelledby="next-date-title">
				<h2 id="next-date-title" class="title">Next date</h2>
				<a class="ticket" routerLink="/dates">
					@if (photo(other(date).main_photo_url); as src) {
						<img class="avatar" [src]="src" alt="" width="44" height="44" />
					} @else {
						<span class="avatar placeholder"><app-icon name="user" /></span>
					}
					<span class="ticket-text">
						<strong>{{ other(date).name }}</strong>
						<span>{{ date.place }}</span>
						<time class="muted" [attr.datetime]="date.starts_at">
							{{ hint(date.starts_at) }}, {{ date.starts_at | date: "EEE d MMM, HH:mm" }}
						</time>
					</span>
				</a>
			</section>
		}

		<section aria-labelledby="activity-title">
			<h2 id="activity-title" class="title">Activity</h2>
			@if (latest().length) {
				<ul>
					@for (n of latest(); track n.id) {
						<li [class.unread]="!n.read_at">
							<a [routerLink]="link(n)">
								@if (photo(n.actor?.main_photo_url); as src) {
									<img class="avatar" [src]="src" alt="" width="36" height="36" />
								} @else {
									<span class="avatar placeholder"><app-icon name="user" [size]="16" /></span>
								}
								<span class="text">
									<span>{{ describe(n) }}</span>
									<time class="muted" [attr.datetime]="n.created_at">{{ n.created_at | date: "short" }}</time>
								</span>
							</a>
						</li>
					}
				</ul>
			} @else {
				<p class="quiet muted">Likes, visits and messages show up here as they happen.</p>
			}
		</section>
	`,
	styles: `
		:host {
			display: grid;
			align-content: start;
			gap: var(--space-5);
		}
		section {
			display: grid;
			gap: var(--space-2);
		}
		.title {
			font-size: var(--font-size-md);
		}
		ul {
			display: grid;
			margin: 0;
			padding: 0;
			list-style: none;
		}
		li a,
		.ticket {
			display: flex;
			align-items: center;
			gap: var(--space-3);
			padding: var(--space-2);
			border-radius: var(--radius-sm);
			color: inherit;
			text-decoration: none;

			&:hover {
				background: var(--color-surface-2);
			}
		}
		li.unread .text > span {
			font-weight: 700;
		}
		.avatar {
			flex: none;
			inline-size: 2.25rem;
			block-size: 2.25rem;
			border-radius: 50%;
			object-fit: cover;
		}
		.placeholder {
			display: grid;
			place-items: center;
			background: var(--color-surface-2);
			color: var(--color-text-muted);
		}
		.text,
		.ticket-text {
			display: grid;
			min-inline-size: 0;
			font-size: var(--font-size-sm);
			line-height: 1.35;
		}
		time {
			font-size: 0.78rem;
		}
		.ticket {
			border: 1px solid var(--color-border);
			border-inline-start: 3px solid var(--color-love);
			background: var(--color-surface);

			.avatar {
				inline-size: 2.75rem;
				block-size: 2.75rem;
			}
		}
		.quiet {
			font-size: var(--font-size-sm);
		}
	`,
})
export class ActivityRail {
	private readonly api = inject(Api);
	private readonly dates = inject(DatesApi);
	private readonly profile = inject(ProfileService);
	private readonly notifications = inject(NotificationService);

	protected readonly latest = computed(() => this.notifications.recent().slice(0, SHOWN));
	protected readonly nextDate = signal<DateProposal | null>(null);

	constructor() {
		void this.loadNextDate();
	}

	protected photo(path: string | null | undefined): string | null {
		return this.api.mediaUrl(path ?? null);
	}

	protected describe(n: AppNotification): string {
		return describeNotification(n);
	}

	protected link(n: AppNotification): string {
		return notificationLink(n);
	}

	protected hint(iso: string): string {
		return relativeDateHint(iso) ?? "";
	}

	/** The person across the table, whoever proposed. */
	protected other(date: DateProposal) {
		return date.proposer.id === this.profile.profile()?.id ? date.recipient : date.proposer;
	}

	private async loadNextDate(): Promise<void> {
		try {
			const upcoming = await this.dates.list("upcoming");
			const accepted = upcoming
				.filter((d) => d.status === "accepted")
				.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
			this.nextDate.set(accepted[0] ?? null);
		} catch {
			// The rail is a convenience; the Dates page shows the error if the list cannot load.
		}
	}
}
