import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { Paginated, UserSummary } from "../../../types/matcha";
import { InView } from "../../components/browse/in-view";
import { Pager } from "../../components/browse/pager";
import { Brushing } from "../../components/ui/brushing";
import { EmptyState, type EmptyMotif } from "../../components/ui/empty-state";
import { Icon } from "../../components/ui/icon";
import { Api } from "../../services/api";
import { UsersService } from "../../services/users";

export type PeopleKind = "visitors" | "likers";

interface PersonRow {
	user: UserSummary;
	at: string;
	connected: boolean;
}

const PAGE_SIZE = 20;

const COPY: Record<
	PeopleKind,
	{
		title: string;
		intro: string;
		emptyTitle: string;
		emptyDetail: string;
		emptyAction: string;
		emptyLink: string;
		motif: EmptyMotif;
		when: string;
	}
> = {
	visitors: {
		title: "Who viewed your profile",
		intro: "People who opened your profile, most recent first.",
		emptyTitle: "No visitors yet",
		emptyDetail: "A clear profile photo and a few interest tags make it easier for nearby people to find you.",
		emptyAction: "Edit your profile",
		emptyLink: "/profile",
		motif: "enso",
		when: "Viewed",
	},
	likers: {
		title: "Who likes you",
		intro: "People who liked your profile. Like them back to connect and chat.",
		emptyTitle: "No likes yet",
		emptyDetail: "Explore people in Discover and like the profiles that catch your eye — mutual likes open a chat.",
		emptyAction: "Browse Discover",
		emptyLink: "/discover",
		motif: "pair",
		when: "Liked",
	},
};

/** /me/visitors and /me/likers: the route data picks the list. */
@Component({
	selector: "app-people",
	imports: [RouterLink, DatePipe, EmptyState, Icon, InView, Brushing],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page">
			<header class="page-header">
				<div>
					<h1>{{ copy().title }}</h1>
					<p class="muted">{{ copy().intro }}</p>
				</div>
				<nav class="tabs" aria-label="Your audience">
					<a class="btn small" routerLink="/me/visitors" [class.primary]="kind() === 'visitors'">
						<app-icon name="eye" [size]="16" /> Visitors
					</a>
					<a class="btn small" routerLink="/me/likers" [class.primary]="kind() === 'likers'">
						<app-icon name="heart" [size]="16" /> Likes
					</a>
				</nav>
			</header>

			@if (pager.items().length) {
				<ul class="list card">
					@for (row of pager.items(); track row.user.id + row.at) {
						<li>
							<a [routerLink]="['/users', row.user.id]">
								@if (photo(row.user); as src) {
									<img class="avatar" [src]="src" [alt]="row.user.first_name" width="48" height="48" />
								} @else {
									<span class="avatar placeholder"><app-icon name="user" [size]="24" /></span>
								}
								<span class="who">
									<strong>{{ row.user.first_name }}, {{ row.user.age }}</strong>
									<span class="muted">{{ copy().when }} {{ row.at | date: "d MMM y, HH:mm" }}</span>
								</span>
								<span class="tags">
									@if (row.user.online_status) {
										<span class="chip">Online</span>
									}
									@if (row.connected) {
										<span class="chip accent">Connected</span>
									}
								</span>
							</a>
						</li>
					}
				</ul>
			} @else if (!pager.loading() && !pager.error()) {
				<div class="card">
					<app-empty-state [motif]="copy().motif" [title]="copy().emptyTitle" [detail]="copy().emptyDetail">
						<a class="btn small" [routerLink]="copy().emptyLink">{{ copy().emptyAction }}</a>
					</app-empty-state>
				</div>
			}
			@if (pager.error(); as error) {
				<p class="alert error" role="alert">
					{{ error }}
					<button type="button" class="btn small" (click)="pager.next()">Retry</button>
				</p>
			}
			@if (pager.loading()) {
				<app-brushing class="loading" />
			} @else if (pager.hasMore() && !pager.error()) {
				<div class="more" (appInView)="pager.next()">
					<button type="button" class="btn" (click)="pager.next()">Load more</button>
				</div>
			}
		</section>
	`,
	styles: `
		.tabs {
			display: flex;
			gap: var(--space-2);
		}
		.list {
			display: grid;
			margin: 0;
			padding: var(--space-2);
			list-style: none;

			li + li {
				border-block-start: 1px solid var(--color-border);
			}
			a {
				display: flex;
				align-items: center;
				gap: var(--space-3);
				padding: var(--space-3);
				border-radius: var(--radius-sm);
				color: inherit;
				text-decoration: none;
				--avatar-size: 3rem;

				&:hover {
					background: var(--color-surface-2);
					color: inherit;
				}
			}
		}
		.placeholder {
			display: grid;
			place-items: center;
			color: var(--color-text-muted);
		}
		.who {
			display: grid;
			flex: 1;
			min-inline-size: 0;
			font-size: var(--font-size-sm);
		}
		.tags {
			display: flex;
			flex-wrap: wrap;
			justify-content: flex-end;
			gap: var(--space-1);
		}
		.more {
			display: flex;
			justify-content: center;
		}
	`,
})
export class People {
	/** From the route data. */
	readonly kind = input.required<PeopleKind>();

	private readonly users = inject(UsersService);
	private readonly api = inject(Api);
	protected readonly copy = computed(() => COPY[this.kind()]);

	protected readonly pager = new Pager<PersonRow>((page) => this.fetch(page));

	constructor() {
		effect(() => {
			this.kind();
			untracked(() => void this.pager.reset());
		});
	}

	private async fetch(page: number): Promise<Paginated<PersonRow>> {
		if (this.kind() === "visitors") {
			const res = await this.users.visitors(page, PAGE_SIZE);
			return { meta: res.meta, data: res.data.map((v) => ({ user: v.user, at: v.viewed_at, connected: false })) };
		}
		const res = await this.users.likers(page, PAGE_SIZE);
		return { meta: res.meta, data: res.data.map((l) => ({ user: l.user, at: l.liked_at, connected: l.connected })) };
	}

	protected photo(user: UserSummary): string | null {
		return this.api.mediaUrl(user.main_photo_url);
	}
}
