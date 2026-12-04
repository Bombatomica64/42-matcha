import { DecimalPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { Api } from "../../services/api";
import { ProfileService } from "../../services/profile";
import { Icon } from "../ui/icon";
import { orderTagsByShared } from "./shared-tags";

/** A suggested or found profile. The whole card links to the profile page. */
@Component({
	selector: "app-user-card",
	imports: [RouterLink, DecimalPipe, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<a [routerLink]="['/users', user().id]" class="card-link">
			<div class="photo">
				@if (photo(); as src) {
					<img [src]="src" [alt]="user().first_name" [attr.loading]="eager() ? 'eager' : 'lazy'" [attr.fetchpriority]="eager() ? 'high' : null" />
				} @else {
					<span class="no-photo"><app-icon name="user" [size]="48" /></span>
				}
				<span class="presence" [class.online]="user().online_status">
					{{ user().online_status ? "Online" : "Offline" }}
				</span>
			</div>
			<div class="body">
				<h3>{{ user().first_name }} <span class="age">{{ user().age }}</span></h3>
				<p class="facts muted">
					@if (user().distance_km !== null) {
						<span><app-icon name="pin" [size]="14" /> {{ user().distance_km | number: "1.0-1" }} km</span>
					}
					<span><app-icon name="star" [size]="14" /> {{ user().fame_rating | number: "1.1-1" }}</span>
					@if (user().common_tags) {
						<span class="shared"><app-icon name="heart" [size]="14" /> {{ user().common_tags }} shared {{ user().common_tags === 1 ? "interest" : "interests" }}</span>
					}
				</p>
				@if (tags().length) {
					<p class="chips">
						@for (tag of tags(); track tag.name) {
							<span class="chip" [class.love]="tag.shared">
								@if (tag.shared) {
									<app-icon name="heart" [size]="11" [filled]="true" />
								}
								#{{ tag.name }}
							</span>
						}
					</p>
				}
			</div>
		</a>
	`,
	styles: `
		:host {
			display: block;
			container-type: inline-size;
			animation: card-enter 0.28s var(--ease-out) both;
		}
		@keyframes card-enter {
			from {
				opacity: 0;
				transform: translateY(0.5rem);
			}
		}
		.card-link {
			display: grid;
			block-size: 100%;
			overflow: hidden;
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm);
			background: var(--color-surface);
			color: inherit;
			text-decoration: none;
			transition: border-color 0.18s, transform 0.22s var(--ease-out), box-shadow 0.22s var(--ease-out);

			&:hover {
				border-color: var(--color-accent);
				color: inherit;
				transform: translateY(-2px);
				box-shadow: 0 8px 20px rgb(31 38 25 / 0.1);
			}
			&:hover img {
				scale: 1.03;
			}
		}
		.photo {
			position: relative;
			aspect-ratio: 4 / 5;
			overflow: hidden;
			background: var(--color-surface-2);

			img {
				inline-size: 100%;
				block-size: 100%;
				object-fit: cover;
				transition: scale 0.4s;
			}
		}
		.no-photo {
			display: grid;
			place-items: center;
			block-size: 100%;
			color: var(--color-text-muted);
		}
		.presence {
			position: absolute;
			inset-block-start: var(--space-2);
			inset-inline-start: var(--space-2);
			display: inline-flex;
			align-items: center;
			gap: var(--space-1);
			padding: 0.1rem var(--space-2);
			border-radius: var(--radius-full);
			background: rgb(0 0 0 / 0.55);
			color: #fff;
			font-size: 0.75rem;

			&::before {
				content: "";
				inline-size: 0.5rem;
				block-size: 0.5rem;
				border-radius: 50%;
				background: #adb5bd;
			}
			&.online::before {
				background: var(--color-online);
			}
		}
		.body {
			display: grid;
			gap: var(--space-2);
			padding: var(--space-3);
		}
		h3 {
			font-size: var(--font-size-lg);
			font-weight: 500;
		}
		.age {
			color: var(--color-text-muted);
		}
		.shared {
			color: var(--color-love);
		}
		@media (prefers-reduced-motion: reduce) {
			:host {
				animation: none;
			}
			.card-link,
			.photo img {
				transition: none;
			}
			.card-link:hover {
				transform: none;
			}
		}
		.facts {
			display: flex;
			flex-wrap: wrap;
			gap: var(--space-1) var(--space-3);
			font-size: var(--font-size-sm);

			span {
				display: inline-flex;
				align-items: center;
				gap: var(--space-1);
			}
		}
		@container (width < 11rem) {
			.chips {
				display: none;
			}
		}
	`,
})
export class UserCard {
	private readonly api = inject(Api);
	private readonly profile = inject(ProfileService);
	readonly user = input.required<PublicUser>();
	/** The cards above the fold (one wide row, two phone rows) hold the LCP image: load them eagerly. */
	readonly eager = input(false);
	protected readonly photo = computed(() => this.api.mediaUrl(this.user().main_photo_url));
	protected readonly tags = computed(() =>
		orderTagsByShared(this.user().hashtags, this.profile.profile()?.hashtags).slice(0, 4),
	);
}
