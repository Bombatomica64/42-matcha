import { DecimalPipe, NgTemplateOutlet } from "@angular/common";
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	type ElementRef,
	inject,
	input,
	linkedSignal,
	signal,
	viewChild,
} from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import type { PublicUser } from "../../../types/matcha";
import { Api, apiErrorCode, apiErrorMessage, apiStatus } from "../../services/api";
import { ChatService } from "../../services/chat";
import { ProfileService } from "../../services/profile";
import { UsersService } from "../../services/users";
import { ENSO_PATH } from "../ui/brand";
import { Brushing } from "../ui/brushing";
import { Icon } from "../ui/icon";
import { orderTagsByShared, userPhotos } from "./shared-tags";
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
	/** The photo on show when the decision was made, so the card leaves as it was seen. */
	photoIndex: number;
}

/** How far (px) a card must travel before letting go counts as a decision. */
const THRESHOLD = 110;
/** Length of the fly-out animation; the card is dropped from the DOM after it. */
const FLY_MS = 320;

/** Maximum pointer movement (px) that still counts as a tap to switch photos rather than a drag. */
const TAP_SLOP = 8;
/** Cards drawn at once: the top one and three waiting under it, already loaded. */
const STACK_SIZE = 4;
/** Six radial angles (deg) for the ume petal burst on like. */
const BURST_ANGLES = [20, 78, 138, 200, 260, 320] as const;

/**
 * Discover as a deck: drag the top card right to like, left to pass. The buttons and the arrow
 * keys do the same, so nobody needs to drag; up and down flip photos and Z takes back a pass. A like that connects opens the match dialog.
 */
@Component({
	selector: "app-swipe-deck",
	imports: [Brushing, DecimalPipe, Icon, NgTemplateOutlet, RouterLink],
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
			#deck
			[attr.aria-label]="top() ? 'Suggested profile: ' + top()!.first_name + '. Left arrow passes, right arrow likes, up and down arrows change the photo, Z undoes the last pass.' : 'Suggested profiles'"
			aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Z"
			(keydown)="onKey($event)"
		>
			@for (user of stack(); track user.id; let i = $index) {
				<article
					class="swipe-card"
					[class.top]="i === 0"
					[class.dragging]="drag() !== null"
					[class.returning]="i === 0 && returningId() === user.id"
					[style.z-index]="stackSize - i"
					[style.--depth]="depth(i)"
					[style.transform]="i === 0 ? topTransform() : null"
					[attr.aria-hidden]="i === 0 ? null : 'true'"
					[attr.inert]="i === 0 ? null : ''"
					(pointerdown)="i === 0 && onPointerDown($event)"
					(pointermove)="i === 0 && onPointerMove($event)"
					(pointerup)="i === 0 && onPointerUp($event)"
					(pointercancel)="i === 0 && cancelDrag()"
				>
					<ng-container *ngTemplateOutlet="face; context: { $implicit: user, eager: true, isTop: i === 0, photoIndex: i === 0 ? activePhotoIndex() : 0 }" />
					@if (i === 0) {
						<span class="stamp like" aria-hidden="true" [style.opacity]="likeOpacity()">
							<app-icon name="heart" [size]="18" [filled]="true" /> Like
						</span>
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
					<ng-container *ngTemplateOutlet="face; context: { $implicit: f.user, eager: true, isTop: false, photoIndex: f.photoIndex }" />
					@if (f.decision === "like") {
						<span class="stamp like stamped"><app-icon name="heart" [size]="18" [filled]="true" /> Like</span>
					} @else {
						<span class="stamp pass stamped">Pass</span>
					}
				</article>
			}

			@if (!stack().length && !flying()) {
				<div class="state">
					@if (queue().loading()) {
						<app-brushing label="Looking for people nearby…" />
					} @else if (queue().error(); as error) {
						<p class="alert error" role="alert">{{ error }}</p>
						<button type="button" class="btn" (click)="queue().refill()">Try again</button>
					} @else {
						<svg class="state-enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
							<path [attr.d]="enso" />
						</svg>
						<p class="state-title">You've seen everyone who matches these filters.</p>
						<p class="muted state-detail">Loosen a filter to widen the circle, or check back later when new people join.</p>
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
					(click)="decide('pass'); refocusDeck()"
				>
					<app-icon name="x" [size]="28" />
				</button>
				<a class="btn" [routerLink]="['/users', user.id]">View profile</a>
				<span class="like-wrap" [class.bursting]="likePulse()">
					<button
						type="button"
						class="btn love round"
						[class.pulsing]="likePulse()"
						[attr.aria-label]="'Like ' + user.first_name"
						title="Like (right arrow)"
						(click)="decide('like'); refocusDeck()"
					>
						<app-icon name="heart" [size]="28" [filled]="true" />
					</button>
					@for (angle of burstAngles; track angle) {
						<span class="petal" aria-hidden="true" [style.--angle]="angle + 'deg'"></span>
					}
				</span>
			</div>
			<p class="key-hints muted" aria-hidden="true">
				<span><kbd>←</kbd> Pass</span>
				<span><kbd>→</kbd> Like</span>
				@if (topPhotos().length > 1) {
					<span><kbd>↑</kbd><kbd>↓</kbd> Photos</span>
				}
				@if (lastPassed()) {
					<span><kbd>Z</kbd> Undo</span>
				}
			</p>
		}
		@if (lastPassed(); as passed) {
			<p class="undo">
				<button type="button" class="btn ghost small" (click)="undoPass(); refocusDeck()">
					<app-icon name="undo" [size]="16" /> Undo pass on {{ passed.first_name }}
				</button>
			</p>
		}
		<p class="visually-hidden" role="status" aria-live="polite">{{ announcement() }}</p>

		<dialog #matchDialog class="match-dialog" aria-labelledby="match-title" (close)="match.set(null)">
			@if (match(); as m) {
				<div class="match-emblem" aria-hidden="true">
					<div class="portrait self">
						<svg class="ring" viewBox="0 0 100 100" focusable="false">
							<defs>
								<mask id="match-brush-self" maskUnits="userSpaceOnUse">
									<circle
										class="brush"
										cx="50"
										cy="50"
										r="37"
										pathLength="1"
										transform="rotate(-72 50 50) scale(1 -1) translate(0 -100)"
									/>
								</mask>
							</defs>
							<path [attr.d]="enso" mask="url(#match-brush-self)" />
						</svg>
						@if (myPhoto(); as src) {
							<img [src]="src" alt="" />
						} @else {
							<span class="portrait-fallback"><app-icon name="user" [size]="28" /></span>
						}
					</div>
					<div class="portrait other">
						<svg class="ring" viewBox="0 0 100 100" focusable="false">
							<defs>
								<mask id="match-brush-other" maskUnits="userSpaceOnUse">
									<circle
										class="brush"
										cx="50"
										cy="50"
										r="37"
										pathLength="1"
										transform="rotate(-72 50 50) scale(1 -1) translate(0 -100)"
									/>
								</mask>
							</defs>
							<path [attr.d]="enso" mask="url(#match-brush-other)" />
						</svg>
						@if (photo(m); as src) {
							<img [src]="src" alt="" />
						} @else {
							<span class="portrait-fallback"><app-icon name="user" [size]="28" /></span>
						}
					</div>
					<span class="match-heart">
						<app-icon name="heart" [size]="18" [filled]="true" />
					</span>
				</div>
				<h2 id="match-title">It's a match</h2>
				<p class="match-lead">You and {{ m.first_name }} both liked each other.</p>
				<p class="muted match-note">
					@if (m.common_tags) {
						You share {{ m.common_tags }} {{ m.common_tags === 1 ? "interest" : "interests" }} — a natural place to start.
					} @else {
						Say hello while the moment is fresh.
					}
				</p>
				<div class="dialog-actions">
					<button type="button" class="btn" (click)="matchDialog.close()">Keep swiping</button>
					<button type="button" class="btn love" (click)="openChat(m)">
						<app-icon name="chat" [size]="18" /> Send a message
					</button>
				</div>
			}
		</dialog>

		<ng-template #face let-user let-eager="eager" let-isTop="isTop" let-photoIndex="photoIndex">
			@let photos = photosFor(user);
			@let idx = photoIndex < photos.length ? photoIndex : 0;
			@let src = photos[idx] ?? null;
			<div class="photo" [class.has-gallery]="isTop && photos.length > 1">
				@if (src) {
					<img [src]="src" [alt]="user.first_name" draggable="false" [attr.loading]="eager ? 'eager' : 'lazy'" />
				} @else {
					<span class="no-photo"><app-icon name="user" [size]="64" /></span>
				}
				@if (isTop && photos.length > 1) {
					<div class="photo-bars" aria-hidden="true">
						@for (p of photos; track p; let pi = $index) {
							<span class="photo-bar" [class.active]="pi === idx"></span>
						}
					</div>
					<span class="photo-counter" aria-hidden="true">{{ idx + 1 }} / {{ photos.length }}</span>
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
				@if (tagsFor(user); as tags) {
					@if (tags.length) {
						<p class="chips">
							@for (tag of tags; track tag.name) {
								<span class="chip" [class.love]="tag.shared">
									@if (tag.shared) {
										<app-icon name="heart" [size]="11" [filled]="true" />
									}
									#{{ tag.name }}
								</span>
							}
						</p>
					}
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
		/*
		 * A portrait card, 3:4, as large as the screen allows once the header and the buttons fit.
		 * The cards waiting underneath show as edges below it, each one step lower and narrower.
		 */
		.deck {
			--step: 0.6rem;
			position: relative;
			display: grid;
			inline-size: min(100%, max(15rem, min(25rem, calc((100dvh - var(--deck-chrome, 21rem)) * 0.75))));
			padding-block-end: calc(var(--step) * 3);
			container-type: inline-size;
			border-radius: var(--radius-md);

			&:focus-visible {
				outline-offset: 6px;
			}
		}
		.swipe-card {
			--depth: 0;
			grid-area: 1 / 1;
			position: relative;
			aspect-ratio: 3 / 4;
			overflow: hidden;
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface-2);
			box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
			user-select: none;
			-webkit-user-select: none;
			transform-origin: 50% 100%;
			transform: translateY(calc(var(--depth) * var(--step))) scale(calc(1 - var(--depth) * 0.045));
			transition: transform 0.3s var(--ease-out);

			&:not(.top) {
				pointer-events: none;
			}
		}
		.swipe-card.top {
			cursor: grab;
			/* Vertical scrolling stays with the page; horizontal drags are ours. */
			touch-action: pan-y;
		}
		/* While dragging, the pile follows the finger directly. */
		.swipe-card.dragging {
			transition: none;
		}
		.swipe-card.top.dragging {
			cursor: grabbing;
		}
		.swipe-card.returning {
			animation: card-return 320ms var(--ease-out) both;
		}
		@keyframes card-return {
			from {
				opacity: 0.25;
				transform: translateX(-22%) rotate(-7deg) scale(0.96);
			}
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
			position: absolute;
			inset: 0;
			background: var(--color-surface-2);

			img {
				inline-size: 100%;
				block-size: 100%;
				object-fit: cover;
				pointer-events: none;
			}
		}
		.photo-bars {
			position: absolute;
			inset-block-start: var(--space-2);
			inset-inline: var(--space-3);
			display: flex;
			gap: var(--space-1);
			pointer-events: none;
			z-index: 2;
		}
		.photo-bar {
			flex: 1;
			block-size: 0.22rem;
			border-radius: var(--radius-full);
			background: rgb(255 255 255 / 0.42);
			box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
			transition: background-color 0.18s;

			&.active {
				background: #fff;
			}
		}
		.photo-counter {
			position: absolute;
			inset-block-start: var(--space-3);
			inset-inline-end: var(--space-3);
			padding: 0.1rem var(--space-2);
			border-radius: var(--radius-full);
			background: rgb(0 0 0 / 0.55);
			color: #fff;
			font-size: 0.72rem;
			font-variant-numeric: tabular-nums;
			pointer-events: none;
			z-index: 2;
		}
		.photo.has-gallery .presence {
			inset-block-start: calc(var(--space-3) + 0.35rem);
		}
		.photo.has-gallery .photo-counter {
			inset-block-start: calc(var(--space-3) + 0.35rem);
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
		/* Carved hanko (seal) stamp pressed onto washi paper when liking or passing. */
		.stamp {
			position: absolute;
			inset-block-start: calc(var(--space-7) + var(--space-2));
			display: inline-flex;
			align-items: center;
			gap: var(--space-1);
			padding: var(--space-1) var(--space-3);
			border: 2.5px solid currentColor;
			outline: 1px solid currentColor;
			outline-offset: 3px;
			border-radius: 2px;
			background: color-mix(in srgb, var(--color-surface) 92%, transparent);
			font-family: var(--font-display);
			font-size: var(--font-size-lg);
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			line-height: 1.1;
			pointer-events: none;
			z-index: 3;

			&.like {
				inset-inline-start: var(--space-5);
				color: var(--color-love);
				rotate: -11deg;
			}
			&.pass {
				inset-inline-end: var(--space-5);
				color: var(--color-text-muted);
				rotate: 11deg;
			}
			&.stamped {
				opacity: 1;
				animation: hanko-press 170ms var(--ease-out) both;
			}
		}
		@keyframes hanko-press {
			0% {
				opacity: 0;
				scale: 1.24;
			}
			100% {
				opacity: 1;
				scale: 1;
			}
		}
		/* Name and facts sit on the photo, over a shade that keeps white text readable. */
		.info {
			position: absolute;
			inset-inline: 0;
			inset-block-end: 0;
			display: grid;
			gap: var(--space-1);
			padding: var(--space-7) var(--space-4) var(--space-4);
			background: linear-gradient(to top, rgb(0 0 0 / 0.82), rgb(0 0 0 / 0.55) 55%, transparent);
			color: #fff;
			pointer-events: none;
			/* Only the top card's details show; the next card's fade in as it rises. */
			opacity: clamp(0, 1 - var(--depth) * 1.5, 1);
			transition: opacity 0.3s var(--ease-out);

			.muted {
				color: rgb(255 255 255 / 0.82);
			}
			.chip {
				border-color: transparent;
				background: rgb(255 255 255 / 0.18);
				color: #fff;
			}
			.chip.love {
				background: var(--color-love);
				color: var(--color-on-love);
			}
		}
		.swipe-card .info h2 {
			font-size: clamp(var(--font-size-lg), 8cqi, var(--font-size-xl));
			line-height: 1.15;
			text-shadow: 0 1px 3px rgb(0 0 0 / 0.35);
		}
		.age {
			font-weight: 500;
			opacity: 0.85;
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
			color: #fff;
			font-weight: 700;
		}
		.bio {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			overflow: hidden;
			font-size: var(--font-size-sm);
		}
		.chips {
			display: flex;
			flex-wrap: wrap;
			gap: var(--space-1);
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
		.state-enso {
			inline-size: 3.5rem;
			block-size: 3.5rem;
			margin-block-end: var(--space-1);
			fill: color-mix(in srgb, var(--color-accent) 42%, transparent);
		}
		.state-title {
			font-family: var(--font-display);
			font-weight: 500;
			font-size: var(--font-size-lg);
			text-wrap: balance;
		}
		.state-detail {
			max-inline-size: 36ch;
			font-size: var(--font-size-sm);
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
			&.pulsing app-icon {
				animation: heart-beat 360ms cubic-bezier(0.22, 1, 0.36, 1);
			}
		}
		@keyframes heart-beat {
			0% {
				scale: 1;
			}
			35% {
				scale: 1.32;
			}
			70% {
				scale: 0.92;
			}
			100% {
				scale: 1;
			}
		}
		.like-wrap {
			position: relative;
			display: inline-grid;
			place-items: center;
		}
		.petal {
			position: absolute;
			inline-size: 0.42rem;
			block-size: 0.62rem;
			border-radius: 60% 60% 60% 0;
			background: var(--color-love);
			opacity: 0;
			pointer-events: none;
		}
		.like-wrap.bursting .petal {
			animation: ume-burst 480ms var(--ease-out) forwards;
		}
		@keyframes ume-burst {
			0% {
				opacity: 0.9;
				transform: rotate(var(--angle)) translateY(-1.6rem) scale(0.75);
			}
			100% {
				opacity: 0;
				transform: rotate(var(--angle)) translateY(-3.4rem) scale(0.35);
			}
		}
		.key-hints {
			display: none;
			flex-wrap: wrap;
			justify-content: center;
			gap: var(--space-3);
			font-size: 0.78rem;
			margin-block-start: calc(-1 * var(--space-2));

			kbd {
				display: inline-grid;
				place-items: center;
				min-inline-size: 1.35rem;
				padding: 0 0.3rem;
				margin-inline-end: 0.2rem;
				border: 1px solid var(--color-border);
				border-radius: var(--radius-sm);
				background: var(--color-surface);
				font-family: inherit;
				font-size: 0.72rem;
				line-height: 1.4;
			}
		}
		/* The keys only work while the deck has focus, so the hints show only then. */
		@media (hover: hover) and (pointer: fine) {
			.key-hints {
				display: flex;
				visibility: hidden;
			}
			.deck:focus ~ .key-hints {
				visibility: visible;
			}
		}
		.undo {
			margin-block-start: calc(-1 * var(--space-2));
		}
		.match-dialog {
			text-align: center;
			padding: var(--space-6) var(--space-5);

			&[open] {
				animation: match-settle 280ms cubic-bezier(0.22, 1, 0.36, 1);
			}
		}
		@keyframes match-settle {
			from {
				opacity: 0;
				transform: translateY(0.75rem) scale(0.97);
			}
		}
		.match-emblem {
			position: relative;
			display: flex;
			justify-content: center;
			align-items: center;
			margin-block-end: var(--space-4);
		}
		.portrait {
			position: relative;
			inline-size: 6rem;
			block-size: 6rem;
			display: grid;
			place-items: center;

			&.self {
				margin-inline-end: -0.65rem;
				animation: meet-left 500ms cubic-bezier(0.22, 1, 0.36, 1) both;
			}
			&.other {
				margin-inline-start: -0.65rem;
				animation: meet-right 500ms cubic-bezier(0.22, 1, 0.36, 1) both;
			}
			img,
			.portrait-fallback {
				inline-size: 4.5rem;
				block-size: 4.5rem;
				border-radius: 50%;
				object-fit: cover;
				border: 3px solid var(--color-surface);
				background: var(--color-surface-2);
				position: relative;
				z-index: 1;
			}
			.portrait-fallback {
				display: grid;
				place-items: center;
				color: var(--color-text-muted);
			}
		}
		.ring {
			position: absolute;
			inset: 0;
			inline-size: 100%;
			block-size: 100%;
			fill: var(--color-accent);

			.other & {
				fill: var(--color-love);
			}
			.brush {
				fill: none;
				stroke: #fff;
				stroke-width: 28;
				stroke-dasharray: 1 1;
				stroke-dashoffset: 1;
				animation: match-brush 850ms cubic-bezier(0.55, 0.1, 0.35, 1) 120ms forwards;
			}
		}
		.match-heart {
			position: absolute;
			z-index: 2;
			display: grid;
			place-items: center;
			inline-size: 2.25rem;
			block-size: 2.25rem;
			border-radius: 50%;
			background: var(--color-love);
			color: var(--color-on-love);
			border: 3px solid var(--color-surface);
			animation: heart-bloom 420ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both;
		}
		@keyframes meet-left {
			from {
				transform: translateX(-1.25rem);
				opacity: 0;
			}
		}
		@keyframes meet-right {
			from {
				transform: translateX(1.25rem);
				opacity: 0;
			}
		}
		@keyframes match-brush {
			to {
				stroke-dashoffset: 0;
			}
		}
		@keyframes heart-bloom {
			0% {
				scale: 0.4;
				opacity: 0;
			}
			65% {
				scale: 1.15;
				opacity: 1;
			}
			100% {
				scale: 1;
				opacity: 1;
			}
		}
		.match-lead {
			margin-block-start: var(--space-2);
		}
		.match-note {
			max-inline-size: 32ch;
			margin: var(--space-1) auto 0;
			font-size: var(--font-size-sm);
		}
		.dialog-actions {
			display: flex;
			flex-wrap: wrap;
			justify-content: center;
			gap: var(--space-2);
			margin-block-start: var(--space-5);
		}
		dialog h2 {
			font-size: var(--font-size-xl);
		}
		@media (prefers-reduced-motion: reduce) {
			.swipe-card {
				transition: none;
			}
			.swipe-card.flying {
				display: none;
			}
			.swipe-card.returning,
			.stamp.stamped,
			.like-wrap.bursting .petal,
			.round.pulsing app-icon,
			.match-dialog[open],
			.portrait.self,
			.portrait.other,
			.match-heart {
				animation: none;
			}
			.ring .brush {
				animation: none;
				stroke-dashoffset: 0;
			}
		}
	`,
})
export class SwipeDeck {
	readonly queue = input.required<SwipeQueue<PublicUser>>();

	private readonly api = inject(Api);
	private readonly users = inject(UsersService);
	private readonly chat = inject(ChatService);
	private readonly profile = inject(ProfileService);
	private readonly router = inject(Router);
	private readonly destroyRef = inject(DestroyRef);

	protected readonly enso = ENSO_PATH;
	protected readonly burstAngles = BURST_ANGLES;
	protected readonly myPhoto = computed(() => this.api.mediaUrl(this.profile.profile()?.main_photo_url));
	private readonly myTags = computed(() => this.profile.profile()?.hashtags ?? []);
	protected readonly likePulse = signal(false);
	private pulseTimer: ReturnType<typeof setTimeout> | undefined;
	protected readonly returningId = signal<string | null>(null);
	private returnTimer: ReturnType<typeof setTimeout> | undefined;

	protected readonly drag = signal<Drag | null>(null);
	protected readonly flying = signal<Flying | null>(null);
	private flyTimer: ReturnType<typeof setTimeout> | undefined;
	protected readonly lastPassed = signal<PublicUser | null>(null);
	protected readonly match = signal<PublicUser | null>(null);
	protected readonly needsPhoto = signal(false);
	protected readonly actionError = signal<string | null>(null);
	protected readonly announcement = signal("");

	private readonly deck = viewChild.required<ElementRef<HTMLElement>>("deck");
	private readonly matchDialog = viewChild.required<ElementRef<HTMLDialogElement>>("matchDialog");

	protected readonly stackSize = STACK_SIZE;
	/** The top card and the ones waiting under it, drawn in full so the next face is already there. */
	protected readonly stack = computed(() => this.queue().cards().slice(0, STACK_SIZE));
	protected readonly top = computed<PublicUser | undefined>(() => this.stack()[0]);
	protected readonly topPhotos = computed(() => {
		const u = this.top();
		return u ? this.photosFor(u) : [];
	});
	/** The photo on show on the top card; back to the first whenever a new card reaches the top. */
	private readonly photoIndex = linkedSignal({ source: () => this.top()?.id, computation: () => 0 });
	protected readonly activePhotoIndex = computed(() => {
		const count = this.topPhotos().length;
		return count > 0 ? Math.min(this.photoIndex(), count - 1) : 0;
	});

	private readonly dragProgress = computed(() =>
		Math.min(1, Math.abs(this.drag()?.dx ?? 0) / THRESHOLD),
	);
	protected readonly topTransform = computed(() => {
		const d = this.drag();
		return d ? `translate(${d.dx}px, ${d.dy}px) rotate(${d.dx / 18}deg)` : null;
	});
	/** How far down the pile card `i` sits; while the top card is dragged, each one rises a step. */
	protected depth(i: number): number {
		return i === 0 ? 0 : Math.max(0, i - this.dragProgress());
	}
	protected readonly likeOpacity = computed(() => Math.max(0, Math.min(1, (this.drag()?.dx ?? 0) / THRESHOLD)));
	protected readonly passOpacity = computed(() => Math.max(0, Math.min(1, -(this.drag()?.dx ?? 0) / THRESHOLD)));

	constructor() {
		effect(() => {
			const dialog = this.matchDialog().nativeElement;
			if (this.match() && !dialog.open) dialog.showModal();
		});
		this.destroyRef.onDestroy(() => {
			clearTimeout(this.flyTimer);
			clearTimeout(this.pulseTimer);
			clearTimeout(this.returnTimer);
		});
	}

	protected photo(user: PublicUser): string | null {
		return this.api.mediaUrl(user.main_photo_url);
	}

	protected photosFor(user: PublicUser): string[] {
		return userPhotos(user, (p) => this.api.mediaUrl(p));
	}

	protected tagsFor(user: PublicUser) {
		return orderTagsByShared(user.hashtags, this.myTags()).slice(0, 4);
	}

	protected stepPhoto(delta: -1 | 1): void {
		const count = this.topPhotos().length;
		if (count <= 1) return;
		this.photoIndex.update((i) => (i + delta + count) % count);
	}

	/** After a button press, hand focus back to the deck so the arrow keys keep working. */
	protected refocusDeck(): void {
		this.deck().nativeElement.focus({ preventScroll: true });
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
			// A clean tap inside the photo area cycles through the profile's gallery.
			if (Math.hypot(d.dx, d.dy) < TAP_SLOP && this.topPhotos().length > 1) {
				const photoEl = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(".photo");
				if (photoEl) {
					const rect = photoEl.getBoundingClientRect();
					if (
						event.clientX >= rect.left &&
						event.clientX <= rect.right &&
						event.clientY >= rect.top &&
						event.clientY <= rect.bottom
					) {
						const ratio = (event.clientX - rect.left) / rect.width;
						this.stepPhoto(ratio < 0.4 ? -1 : 1);
					}
				}
			}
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
		} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			if (this.topPhotos().length > 1) {
				event.preventDefault();
				this.stepPhoto(event.key === "ArrowDown" ? 1 : -1);
			}
		} else if ((event.key === "z" || event.key === "Z" || event.key === "Backspace") && this.lastPassed()) {
			event.preventDefault();
			void this.undoPass();
		}
	}

	protected async decide(decision: Decision): Promise<void> {
		const photoIndex = this.activePhotoIndex();
		const user = this.queue().take();
		if (!user) return;
		const d = this.drag();
		this.drag.set(null);
		// A decision during the previous card's fly-out replaces that animation instead of being lost.
		clearTimeout(this.flyTimer);
		this.flying.set({ user, decision, dx: d?.dx ?? 0, dy: d?.dy ?? 0, photoIndex });
		this.flyTimer = setTimeout(() => this.flying.set(null), FLY_MS);
		this.actionError.set(null);
		this.needsPhoto.set(false);

		if (decision === "like") {
			clearTimeout(this.pulseTimer);
			this.likePulse.set(true);
			this.pulseTimer = setTimeout(() => this.likePulse.set(false), 380);
		}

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
			clearTimeout(this.returnTimer);
			this.returningId.set(user.id);
			this.returnTimer = setTimeout(() => this.returningId.set(null), 340);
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
