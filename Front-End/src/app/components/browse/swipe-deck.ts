import { DecimalPipe, NgTemplateOutlet } from "@angular/common";
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	type ElementRef,
	inject,
	input,
	signal,
	viewChild,
} from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { Api, apiErrorCode, apiErrorMessage, apiStatus } from "../../services/api";
import { ChatService } from "../../services/chat";
import { UsersService } from "../../services/users";
import { Icon } from "../ui/icon";
import type { SwipeQueue } from "./swipe-queue";

type Decision = "like" | "pass";

interface Drag {
	pointerId: number;
	startX: number;
	startY: number;
	dx: number;
	dy: number;
}

interface Flying {
	user: PublicUser;
	decision: Decision;
	dx: number;
	dy: number;
}

/** How far (px) a card must travel before letting go counts as a decision. */
const THRESHOLD = 110;
/** Length of the fly-out animation; the card is dropped from the DOM after it. */
const FLY_MS = 320;

/**
 * Discover as a deck: drag the top card right to like, left to pass. The buttons and the arrow
 * keys do the same, so nobody needs to drag. A like that connects opens the match dialog.
 */
@Component({
	selector: "app-swipe-deck",
	imports: [DecimalPipe, Icon, NgTemplateOutlet, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (needsPhoto()) {
			<p class="alert error" role="alert">
				You need a profile picture before you can like someone.
				<a routerLink="/profile" fragment="photos-title">Add a photo to your profile</a>.
			</p>
		} @else if (actionError(); as error) {
			<p class="alert error" role="alert">{{ error }}</p>
		}

		<div
			class="deck"
			tabindex="0"
			role="group"
			aria-roledescription="card deck"
			[attr.aria-label]="top() ? 'Suggested profile: ' + top()!.first_name + '. Left arrow passes, right arrow likes.' : 'Suggested profiles'"
			aria-keyshortcuts="ArrowLeft ArrowRight"
			(keydown)="onKey($event)"
		>
			@for (user of stack(); track user.id; let i = $index) {
				<article
					class="swipe-card"
					[class.top]="i === 0"
					[class.dragging]="i === 0 && drag() !== null"
					[style.z-index]="3 - i"
					[style.transform]="i === 0 ? topTransform() : null"
					[attr.aria-hidden]="i === 0 ? null : 'true'"
					(pointerdown)="i === 0 && onPointerDown($event)"
					(pointermove)="i === 0 && onPointerMove($event)"
					(pointerup)="i === 0 && onPointerUp($event)"
					(pointercancel)="i === 0 && cancelDrag()"
				>
					<ng-container *ngTemplateOutlet="face; context: { $implicit: user, eager: i < 2 }" />
					@if (i === 0) {
						<span class="stamp like" aria-hidden="true" [style.opacity]="likeOpacity()">Like</span>
						<span class="stamp pass" aria-hidden="true" [style.opacity]="passOpacity()">Pass</span>
					}
				</article>
			}
			@if (flying(); as f) {
				<article
					class="swipe-card flying"
					[class.to-like]="f.decision === 'like'"
					[class.to-pass]="f.decision === 'pass'"
					[style.--dx]="f.dx + 'px'"
					[style.--dy]="f.dy + 'px'"
					[style.--rot]="f.dx / 18 + 'deg'"
					aria-hidden="true"
				>
					<ng-container *ngTemplateOutlet="face; context: { $implicit: f.user, eager: true }" />
				</article>
			}

			@if (!stack().length && !flying()) {
				<div class="state">
					@if (queue().loading()) {
						<p class="muted" role="status">Finding people for you…</p>
					} @else if (queue().error(); as error) {
						<p class="alert error" role="alert">{{ error }}</p>
						<button type="button" class="btn" (click)="queue().refill()">Try again</button>
					} @else {
						<p>You've seen everyone who matches these filters.</p>
						<p class="muted">Widen the filters, or come back later for new people.</p>
					}
				</div>
			}
		</div>

		@if (top(); as user) {
			<div class="controls">
				<button
					type="button"
					class="btn round pass"
					[attr.aria-label]="'Pass on ' + user.first_name"
					title="Pass (left arrow)"
					(click)="decide('pass')"
				>
					<app-icon name="x" [size]="28" />
				</button>
				<a class="btn" [routerLink]="['/users', user.id]">View profile</a>
				<button
					type="button"
					class="btn love round"
					[attr.aria-label]="'Like ' + user.first_name"
					title="Like (right arrow)"
					(click)="decide('like')"
				>
					<app-icon name="heart" [size]="28" [filled]="true" />
				</button>
			</div>
		}
		@if (lastPassed(); as passed) {
			<p class="undo">
				<button type="button" class="btn ghost small" (click)="undoPass()">
					<app-icon name="undo" [size]="16" /> Undo pass on {{ passed.first_name }}
				</button>
			</p>
		}
		<p class="visually-hidden" role="status" aria-live="polite">{{ announcement() }}</p>

		<dialog #matchDialog aria-labelledby="match-title" (close)="match.set(null)">
			@if (match(); as m) {
				<h2 id="match-title">It's a match</h2>
				<p>You and {{ m.first_name }} like each other. You can chat now.</p>
				<div class="dialog-actions">
					<button type="button" class="btn" (click)="matchDialog.close()">Keep swiping</button>
					<button type="button" class="btn love" (click)="openChat(m)">
						<app-icon name="chat" [size]="18" /> Send a message
					</button>
				</div>
			}
		</dialog>

		<ng-template #face let-user let-eager="eager">
			<div class="photo">
				@if (photo(user); as src) {
					<img [src]="src" [alt]="user.first_name" draggable="false" [attr.loading]="eager ? 'eager' : 'lazy'" />
				} @else {
					<span class="no-photo"><app-icon name="user" [size]="64" /></span>
				}
				@if (user.online_status) {
					<span class="presence">Online</span>
				}
			</div>
			<div class="info">
				<h2>{{ user.first_name }} <span class="age">{{ user.age }}</span></h2>
				<p class="facts muted">
					@if (user.distance_km !== null) {
						<span><app-icon name="pin" [size]="14" /> {{ user.distance_km | number: "1.0-1" }} km away</span>
					}
					<span><app-icon name="star" [size]="14" /> Fame {{ user.fame_rating | number: "1.1-1" }}</span>
					@if (user.common_tags) {
						<span class="shared">
							<app-icon name="heart" [size]="14" /> {{ user.common_tags }} shared
							{{ user.common_tags === 1 ? "interest" : "interests" }}
						</span>
					}
				</p>
				@if (user.bio) {
					<p class="bio">{{ user.bio }}</p>
				}
				@if (user.hashtags.length) {
					<p class="chips">
						@for (tag of user.hashtags.slice(0, 3); track tag) {
							<span class="chip">#{{ tag }}</span>
						}
					</p>
				}
			</div>
		</ng-template>
	`,
	styles: `
		:host {
			display: grid;
			justify-items: center;
			gap: var(--space-4);
		}
		.alert {
			inline-size: min(100%, 26rem);
		}
		.deck {
			position: relative;
			display: grid;
			inline-size: min(100%, 26rem);
			min-block-size: 16rem;
			container-type: inline-size;
			border-radius: var(--radius-md);

			&:focus-visible {
				outline-offset: 6px;
			}
		}
		.swipe-card {
			grid-area: 1 / 1;
			display: grid;
			grid-template-rows: auto 1fr;
			overflow: hidden;
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm);
			background: var(--color-surface);
			user-select: none;
			-webkit-user-select: none;
			transition: transform 0.25s ease, opacity 0.25s ease;

			&:not(.top) {
				transform: translateY(0.75rem) scale(0.96);
				opacity: 0.7;
			}
		}
		.swipe-card.top {
			cursor: grab;
			/* Vertical scrolling stays with the page; horizontal drags are ours. */
			touch-action: pan-y;
		}
		.swipe-card.dragging {
			cursor: grabbing;
			transition: none;
		}
		.swipe-card.flying {
			z-index: 5;
			pointer-events: none;
			animation: fly 320ms ease-in forwards; /* FLY_MS */
		}
		@keyframes fly {
			from {
				transform: translate(var(--dx), var(--dy)) rotate(var(--rot));
				opacity: 1;
			}
			to {
				transform: translate(calc(var(--dir) * 140%), calc(var(--dy) + 2rem))
					rotate(calc(var(--dir) * 24deg));
				opacity: 0;
			}
		}
		.to-like {
			--dir: 1;
		}
		.to-pass {
			--dir: -1;
		}
		.photo {
			position: relative;
			/* 4:5, capped so the header, filters, facts and buttons fit: no scrolling to act. */
			block-size: min(125cqi, max(13rem, calc(100dvh - 37rem)));
			background: var(--color-surface-2);

			img {
				inline-size: 100%;
				block-size: 100%;
				object-fit: cover;
				pointer-events: none;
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
			inset-block-start: var(--space-3);
			inset-inline-start: var(--space-3);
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
		.stamp {
			position: absolute;
			inset-block-start: var(--space-6);
			padding: var(--space-1) var(--space-3);
			border: 3px solid currentColor;
			border-radius: var(--radius-sm);
			background: var(--color-surface);
			font-family: var(--font-display);
			font-size: var(--font-size-xl);
			font-weight: 700;
			line-height: 1.1;
			pointer-events: none;

			&.like {
				inset-inline-start: var(--space-5);
				color: var(--color-love);
				rotate: -12deg;
			}
			&.pass {
				inset-inline-end: var(--space-5);
				color: var(--color-text-muted);
				rotate: 12deg;
			}
		}
		.info {
			display: grid;
			align-content: start;
			gap: var(--space-2);
			padding: var(--space-4);
		}
		h2 {
			font-size: var(--font-size-xl);
		}
		.age {
			color: var(--color-text-muted);
			font-weight: 500;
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
		.shared {
			color: var(--color-love);
		}
		.bio {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		.state {
			grid-area: 1 / 1;
			display: grid;
			place-content: center;
			justify-items: center;
			gap: var(--space-2);
			padding: var(--space-6) var(--space-4);
			border: 1px dashed var(--color-border);
			border-radius: var(--radius-sm);
			text-align: center;
		}
		.controls {
			display: flex;
			align-items: center;
			justify-content: center;
			gap: var(--space-5);
		}
		.round {
			inline-size: 4rem;
			block-size: 4rem;
			padding: 0;
			border-radius: 50%;

			&.pass {
				color: var(--color-text-muted);
			}
		}
		.undo {
			margin-block-start: calc(-1 * var(--space-2));
		}
		.dialog-actions {
			display: flex;
			flex-wrap: wrap;
			justify-content: flex-end;
			gap: var(--space-2);
			margin-block-start: var(--space-4);
		}
		dialog h2 {
			margin-block-end: var(--space-2);
		}
		@media (width >= 48rem) {
			.deck,
			.alert {
				inline-size: min(100%, 46rem);
			}
			.swipe-card {
				grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
				grid-template-rows: none;
			}
			.photo {
				block-size: min(62.5cqi, max(18rem, calc(100dvh - 26.5rem)));
			}
			.info {
				padding: var(--space-5);
			}
			.bio {
				white-space: normal;
				display: -webkit-box;
				-webkit-box-orient: vertical;
				-webkit-line-clamp: 3;
				line-clamp: 3;
			}
		}
		@media (width < 48rem) {
			.info {
				padding: var(--space-3);
				gap: var(--space-1);
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.swipe-card {
				transition: none;
			}
			.swipe-card.flying {
				display: none;
			}
		}
	`,
})
export class SwipeDeck {
	readonly queue = input.required<SwipeQueue<PublicUser>>();

	private readonly api = inject(Api);
	private readonly users = inject(UsersService);
	private readonly chat = inject(ChatService);
	private readonly router = inject(Router);

	protected readonly drag = signal<Drag | null>(null);
	protected readonly flying = signal<Flying | null>(null);
	private flyTimer: ReturnType<typeof setTimeout> | undefined;
	protected readonly lastPassed = signal<PublicUser | null>(null);
	protected readonly match = signal<PublicUser | null>(null);
	protected readonly needsPhoto = signal(false);
	protected readonly actionError = signal<string | null>(null);
	protected readonly announcement = signal("");

	private readonly matchDialog = viewChild.required<ElementRef<HTMLDialogElement>>("matchDialog");

	/** The top card and the one peeking under it. */
	protected readonly stack = computed(() => this.queue().cards().slice(0, 2));
	protected readonly top = computed<PublicUser | undefined>(() => this.stack()[0]);

	protected readonly topTransform = computed(() => {
		const d = this.drag();
		return d ? `translate(${d.dx}px, ${d.dy}px) rotate(${d.dx / 18}deg)` : null;
	});
	protected readonly likeOpacity = computed(() => Math.max(0, Math.min(1, (this.drag()?.dx ?? 0) / THRESHOLD)));
	protected readonly passOpacity = computed(() => Math.max(0, Math.min(1, -(this.drag()?.dx ?? 0) / THRESHOLD)));

	constructor() {
		effect(() => {
			const dialog = this.matchDialog().nativeElement;
			if (this.match() && !dialog.open) dialog.showModal();
		});
	}

	protected photo(user: PublicUser): string | null {
		return this.api.mediaUrl(user.main_photo_url);
	}

	protected onPointerDown(event: PointerEvent): void {
		if (event.button !== 0 || this.flying()) return;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		this.drag.set({ pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0 });
	}

	protected onPointerMove(event: PointerEvent): void {
		const d = this.drag();
		if (!d || d.pointerId !== event.pointerId) return;
		this.drag.set({ ...d, dx: event.clientX - d.startX, dy: (event.clientY - d.startY) / 3 });
	}

	protected onPointerUp(event: PointerEvent): void {
		const d = this.drag();
		if (!d || d.pointerId !== event.pointerId) return;
		if (Math.abs(d.dx) >= THRESHOLD) {
			void this.decide(d.dx > 0 ? "like" : "pass");
		} else {
			this.drag.set(null);
		}
	}

	protected cancelDrag(): void {
		this.drag.set(null);
	}

	protected onKey(event: KeyboardEvent): void {
		if (event.target !== event.currentTarget) return;
		if (event.key === "ArrowRight") {
			event.preventDefault();
			void this.decide("like");
		} else if (event.key === "ArrowLeft") {
			event.preventDefault();
			void this.decide("pass");
		}
	}

	protected async decide(decision: Decision): Promise<void> {
		const user = this.queue().take();
		if (!user) return;
		const d = this.drag();
		this.drag.set(null);
		// A decision during the previous card's fly-out replaces that animation instead of being lost.
		clearTimeout(this.flyTimer);
		this.flying.set({ user, decision, dx: d?.dx ?? 0, dy: d?.dy ?? 0 });
		this.flyTimer = setTimeout(() => this.flying.set(null), FLY_MS);
		this.actionError.set(null);
		this.needsPhoto.set(false);

		try {
			if (decision === "like") {
				this.announcement.set(`Liked ${user.first_name}.`);
				const result = await this.users.like(user.id);
				this.lastPassed.set(null);
				if (result.connected) this.match.set(user);
			} else {
				this.announcement.set(`Passed on ${user.first_name}.`);
				await this.users.pass(user.id);
				this.lastPassed.set(user);
			}
		} catch (err) {
			this.queue().putBack(user);
			if (apiStatus(err) === 403 && apiErrorCode(err) === "NO_PROFILE_PICTURE") {
				this.needsPhoto.set(true);
			} else {
				this.actionError.set(apiErrorMessage(err));
			}
		}
	}

	protected async undoPass(): Promise<void> {
		const user = this.lastPassed();
		if (!user) return;
		this.lastPassed.set(null);
		try {
			await this.users.unpass(user.id);
			this.queue().putBack(user);
			this.announcement.set(`${user.first_name} is back on top.`);
		} catch (err) {
			this.actionError.set(apiErrorMessage(err));
		}
	}

	protected async openChat(user: PublicUser): Promise<void> {
		this.matchDialog().nativeElement.close();
		let room = this.chat.roomWith(user.id);
		if (!room) {
			await this.chat.loadRooms();
			room = this.chat.roomWith(user.id);
		}
		await this.router.navigate(room ? ["/chat", room.id] : ["/chat"]);
	}
}
