import { DecimalPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { Api } from "../../services/api";
import { Icon } from "../ui/icon";

/** A suggested or found profile. The whole card links to the profile page. */
@Component({
	selector: "app-user-card",
	imports: [RouterLink, DecimalPipe, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<a [routerLink]="['/users', user().id]" class="card-link">
			<div class="photo">
				@if (photo(); as src) {
					<img [src]="src" [alt]="user().first_name" loading="lazy" />
				} @else {
					<span class="no-photo"><app-icon name="user" [size]="48" /></span>
				}
				<span class="presence" [class.online]="user().online_status">
					{{ user().online_status ? "Online" : "Offline" }}
				</span>
			</div>
			<div class="body">
				<h3>{{ user().first_name }}, {{ user().age }}</h3>
				<p class="facts muted">
					@if (user().distance_km !== null) {
						<span><app-icon name="pin" [size]="14" /> {{ user().distance_km | number: "1.0-1" }} km</span>
					}
					<span><app-icon name="star" [size]="14" /> {{ user().fame_rating | number: "1.1-1" }}</span>
					<span><app-icon name="heart" [size]="14" /> {{ user().common_tags }} in common</span>
				</p>
				@if (user().hashtags.length) {
					<p class="chips">
						@for (tag of user().hashtags.slice(0, 4); track tag) {
							<span class="chip">#{{ tag }}</span>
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
		}
		.card-link {
			display: grid;
			block-size: 100%;
			overflow: hidden;
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface);
			color: inherit;
			text-decoration: none;
			box-shadow: var(--shadow-sm);
			transition: transform 0.15s, box-shadow 0.15s;

			&:hover {
				transform: translateY(-2px);
				box-shadow: var(--shadow-md);
				color: inherit;
			}
		}
		.photo {
			position: relative;
			aspect-ratio: 4 / 5;
			background: var(--color-surface-2);

			img {
				inline-size: 100%;
				block-size: 100%;
				object-fit: cover;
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
			font-size: var(--font-size-md);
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
	readonly user = input.required<PublicUser>();
	protected readonly photo = computed(() => this.api.mediaUrl(this.user().main_photo_url));
}
