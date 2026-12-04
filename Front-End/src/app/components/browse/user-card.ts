import { DecimalPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { Api } from "../../services/api";
import { ProfileService } from "../../services/profile";
import { Icon } from "../ui/icon";
import { orderTagsByShared } from "./shared-tags";

/** A stable number in [0, 1) from a string, so each print keeps its own angle between visits. */
function hashUnit(text: string): number {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0) / 2 ** 32;
}

/**
 * A suggested or found profile, as an instant print laid on the tea table: turned at its own
 * small angle, captioned in Mincho, with a plum seal for shared interests. Hovering straightens and
 * lifts the print, and moving across the photo flips through the person's other photos.
 * The whole print links to the profile page.
 */
@Component({
	selector: "app-user-card",
	imports: [RouterLink, DecimalPipe, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		"[style.--tilt]": "tilt()",
		"[style.--deal-delay]": "dealDelay()",
	},
	template: `
		<a [routerLink]="['/users', user().id]" class="print" (pointerleave)="shown.set(0)">
			<div
				class="photo"
				(pointerenter)="primed.set(true)"
				(pointermove)="flip($event)"
			>
				@if (photos().length) {
					@for (src of photos(); track src; let i = $index) {
						@if (i === 0 || primed()) {
							<img
								[src]="src"
								[alt]="i === 0 ? user().first_name : ''"
								[class.shown]="i === shown()"
								[attr.loading]="i === 0 && eager() ? 'eager' : 'lazy'"
								[attr.fetchpriority]="i === 0 && eager() ? 'high' : null"
							/>
						}
					}
					@if (photos().length > 1) {
						<span class="ticks" aria-hidden="true">
							@for (src of photos(); track src; let i = $index) {
								<span [class.on]="i === shown()"></span>
							}
						</span>
					}
				} @else {
					<span class="no-photo"><app-icon name="user" [size]="48" /></span>
				}
				@if (user().online_status) {
					<span class="presence">Online</span>
				}
			</div>
			<div class="caption">
				<h3>{{ user().first_name }} <span class="age">{{ user().age }}</span></h3>
				<p class="facts">
					@if (user().distance_km !== null) {
						<span><app-icon name="pin" [size]="14" /> {{ user().distance_km | number: "1.0-1" }} km</span>
					}
					<span><app-icon name="star" [size]="14" /> {{ user().fame_rating | number: "1.1-1" }}</span>
				</p>
				@if (tags().length) {
					<p class="tags">
						@for (tag of tags(); track tag.name) {
							<span [class.shared]="tag.shared">#{{ tag.name }}</span>
						}
					</p>
				}
			</div>
			@if (user().common_tags; as shared) {
				<span class="seal" [attr.aria-label]="shared + ' shared ' + (shared === 1 ? 'interest' : 'interests')">
					<app-icon name="heart" [size]="12" />
					<span aria-hidden="true">{{ shared }}</span>
				</span>
			}
		</a>
	`,
	styles: `
		:host {
			display: block;
			container-type: inline-size;
			/* Laid on the table: dealt in from above, settling at its own angle. */
			rotate: var(--tilt);
			animation: deal 0.55s var(--ease-out) var(--deal-delay, 0s) both;
		}
		@keyframes deal {
			from {
				opacity: 0;
				translate: 0 -1rem;
				rotate: calc(var(--tilt) * 4);
				scale: 1.06;
			}
		}
		.print {
			position: relative;
			display: grid;
			block-size: 100%;
			padding: 0.55rem 0.55rem 0;
			border-radius: 3px;
			background: var(--color-surface);
			color: inherit;
			text-decoration: none;
			box-shadow:
				0 1px 2px rgb(31 38 25 / 0.12),
				0 10px 22px -10px rgb(31 38 25 / 0.35);
			transition:
				rotate 0.35s var(--ease-out),
				translate 0.35s var(--ease-out),
				box-shadow 0.35s var(--ease-out);

			&:hover,
			&:focus-visible {
				rotate: calc(var(--tilt) * -1);
				translate: 0 -0.4rem;
				color: inherit;
				box-shadow:
					0 2px 4px rgb(31 38 25 / 0.12),
					0 22px 36px -14px rgb(31 38 25 / 0.45);
			}
			&:focus-visible {
				outline: 2px solid var(--color-focus);
				outline-offset: 4px;
			}
		}
		:host:has(.print:hover),
		:host:has(.print:focus-visible) {
			position: relative;
			z-index: 1;
		}
		.photo {
			position: relative;
			display: grid;
			aspect-ratio: 4 / 5;
			overflow: hidden;
			background: var(--color-surface-2);

			img {
				grid-area: 1 / 1;
				inline-size: 100%;
				block-size: 100%;
				object-fit: cover;
				opacity: 0;
				transition: opacity 0.18s;

				&.shown {
					opacity: 1;
				}
			}
		}
		.ticks {
			position: absolute;
			inset-inline: var(--space-2);
			inset-block-end: var(--space-2);
			display: flex;
			gap: 3px;
			opacity: 0;
			transition: opacity 0.2s;

			span {
				flex: 1;
				block-size: 3px;
				border-radius: 2px;
				background: rgb(255 255 255 / 0.5);
			}
			.on {
				background: #fff;
			}
		}
		.print:hover .ticks {
			opacity: 1;
		}
		.no-photo {
			display: grid;
			place-items: center;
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
				background: var(--color-online);
			}
		}
		.caption {
			display: grid;
			gap: var(--space-1);
			padding: var(--space-3) var(--space-1) var(--space-4);
		}
		h3 {
			font-family: var(--font-display);
			font-size: var(--font-size-lg);
			font-weight: 500;
			line-height: 1.15;
		}
		.age {
			color: var(--color-text-muted);
		}
		.facts {
			display: flex;
			flex-wrap: wrap;
			gap: var(--space-1) var(--space-3);
			color: var(--color-text-muted);
			font-size: var(--font-size-sm);

			span {
				display: inline-flex;
				align-items: center;
				gap: var(--space-1);
			}
		}
		.tags {
			display: flex;
			flex-wrap: wrap;
			gap: 0 var(--space-2);
			color: var(--color-accent);
			font-size: var(--font-size-sm);

			.shared {
				color: var(--color-love);
			}
		}
		/* A hanko pressed on the corner of the print: how many interests you share. */
		.seal {
			position: absolute;
			inset-block-start: -0.45rem;
			inset-inline-end: -0.45rem;
			display: inline-flex;
			align-items: center;
			gap: 2px;
			padding: 0.15rem 0.35rem;
			border: 2px solid var(--color-love);
			border-radius: 4px;
			background: var(--color-surface);
			color: var(--color-love);
			font-family: var(--font-display);
			font-size: var(--font-size-sm);
			font-weight: 600;
			line-height: 1;
			rotate: -9deg;
			box-shadow: 0 2px 4px rgb(31 38 25 / 0.15);
		}
		@container (width < 11rem) {
			.tags {
				display: none;
			}
			.print {
				padding: 0.4rem 0.4rem 0;
			}
		}
		@media (prefers-reduced-motion: reduce) {
			:host {
				animation: none;
			}
			.print {
				transition: none;
			}
			.print:hover,
			.print:focus-visible {
				translate: none;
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
	/** Position among the prints dealt together; later ones land a little after the first. */
	readonly dealOrder = input(0);
	/** Up to three tags for the caption, the ones you share first. */
	protected readonly tags = computed(() =>
		orderTagsByShared(this.user().hashtags, this.profile.profile()?.hashtags).slice(0, 3),
	);

	/** The main photo first, then the others in the owner's order. */
	protected readonly photos = computed(() => {
		const user = this.user();
		const ordered = [...user.photos].sort((a, b) => Number(b.is_main) - Number(a.is_main));
		const urls = ordered.map((p) => this.api.mediaUrl(p.image_url)).filter((u) => u !== null);
		const main = this.api.mediaUrl(user.main_photo_url);
		return urls.length ? urls : main ? [main] : [];
	});
	/** Between -2.5 and 2.5 degrees, fixed per person. */
	protected readonly tilt = computed(() => `${((hashUnit(this.user().id) - 0.5) * 5).toFixed(2)}deg`);
	protected readonly dealDelay = computed(() => `${Math.min(this.dealOrder(), 8) * 45}ms`);

	/** Index of the photo on show; the other photos load only once the pointer reaches the print. */
	protected readonly shown = signal(0);
	protected readonly primed = signal(false);

	/** Flip through the photos as a mouse moves across the print, left to right. */
	protected flip(event: PointerEvent): void {
		if (event.pointerType !== "mouse") return;
		const count = this.photos().length;
		if (count < 2) return;
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const fraction = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 0.999);
		this.shown.set(Math.floor(fraction * count));
	}
}
