import { DatePipe, DecimalPipe } from "@angular/common";
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	type ElementRef,
	effect,
	inject,
	input,
	signal,
	untracked,
	viewChild,
} from "@angular/core";
import { form, FormField, FormRoot, maxLength } from "@angular/forms/signals";
import { Router, RouterLink } from "@angular/router";
import { GENDERS, ORIENTATIONS, type UserWithRelation } from "../../../types/matcha";
import { fameMarks, orderTagsByShared } from "../../components/browse/shared-tags";
import { FieldErrors } from "../../components/forms/field-errors";
import { ENSO_PATH } from "../../components/ui/brand";
import { Brushing } from "../../components/ui/brushing";
import { Icon } from "../../components/ui/icon";
import { Api, apiErrorCode, apiErrorMessage, apiStatus } from "../../services/api";
import { ChatService } from "../../services/chat";
import { ProfileService } from "../../services/profile";
import { ToastService } from "../../services/toast";
import { TokenStore } from "../../services/token-store";
import { UsersService } from "../../services/users";

export const REPORT_REASON_MAX = 255;
const BURST_ANGLES = [22, 82, 142, 202, 262, 322] as const;

type Action = "like" | "block" | "report" | "chat";

/** Someone else's profile, with the like, block, report and chat actions. */
@Component({
	selector: "app-user-profile",
	imports: [RouterLink, DecimalPipe, DatePipe, Icon, FormField, FormRoot, FieldErrors, Brushing],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="page">
			@if (loading()) {
				<app-brushing class="loading" />
			} @else if (loadError(); as error) {
				<div class="card empty missing-profile">
					<svg class="missing-enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
						<path [attr.d]="enso" />
					</svg>
					<p class="alert error" role="alert">{{ error }}</p>
					<p><a class="btn small" routerLink="/discover">Back to Discover</a></p>
				</div>
			} @else if (user(); as u) {
				<header class="summary card">
					<div class="identity">
						@if (mainPhoto(); as src) {
							<img class="avatar" [src]="src" [alt]="u.first_name" width="96" height="96" />
						} @else {
							<span class="avatar placeholder"><app-icon name="user" [size]="40" /></span>
						}
						<div>
							<h1>{{ u.first_name }} {{ u.last_name }}</h1>
							<p class="muted">&#64;{{ u.name }}, {{ u.age }}</p>
							<p class="presence" [class.online]="u.online_status">
								@if (u.online_status) {
									Online now
								} @else if (u.last_seen) {
									Last seen {{ u.last_seen | date: "d MMM y, HH:mm" }}
								} @else {
									Offline
								}
							</p>
						</div>
					</div>
					<p class="chips">
						@if (u.relation.connected) {
							<span class="chip love" [class.just-connected]="matchBloom()">
								<app-icon name="heart" [size]="14" [filled]="true" /> Connected
							</span>
						} @else if (u.relation.likes_me) {
							<span class="chip love"><app-icon name="heart" [size]="14" /> Likes you</span>
						}
						@if (u.relation.liked_by_me && !u.relation.connected) {
							<span class="chip">You like them</span>
						}
						@if (u.relation.blocked_by_me) {
							<span class="chip">Blocked</span>
						}
						@if (u.relation.reported_by_me) {
							<span class="chip">Reported</span>
						}
					</p>
					<div class="actions">
						<span class="like-wrap" [class.bursting]="likeBloom()">
							@if (u.relation.liked_by_me) {
								<button
									type="button"
									class="btn"
									[class.like-bloom]="likeBloom()"
									[disabled]="busy() !== null"
									(click)="toggleLike()"
								>
									<app-icon name="heart" [size]="18" [filled]="true" /> Unlike
								</button>
							} @else {
								<button
									type="button"
									class="btn love"
									[disabled]="busy() !== null || u.relation.blocked_by_me"
									(click)="toggleLike()"
								>
									<app-icon name="heart" [size]="18" /> {{ u.relation.likes_me ? "Like back" : "Like" }}
								</button>
							}
							@for (angle of burstAngles; track angle) {
								<span class="petal" aria-hidden="true" [style.--angle]="angle + 'deg'"></span>
							}
						</span>
						@if (u.relation.connected) {
							<button type="button" class="btn" [disabled]="busy() !== null" (click)="openChat()">
								<app-icon name="chat" [size]="18" /> Chat
							</button>
						}
						<button type="button" class="btn" [disabled]="busy() !== null" (click)="toggleBlock()">
							<app-icon name="block" [size]="18" /> {{ u.relation.blocked_by_me ? "Unblock" : "Block" }}
						</button>
						<button
							type="button"
							class="btn danger"
							[disabled]="busy() !== null || u.relation.reported_by_me"
							(click)="openReport()"
						>
							<app-icon name="flag" [size]="18" /> {{ u.relation.reported_by_me ? "Reported" : "Report fake account" }}
						</button>
					</div>
					@if (needsPhoto()) {
						<p class="alert error" role="alert">
							You need a profile picture before you can like someone.
							<a routerLink="/profile" fragment="photos-title">Add a photo to your profile</a>.
						</p>
					} @else if (actionError(); as error) {
						<p class="alert error" role="alert">{{ error }}</p>
					}
				</header>

				@if (gallery().length) {
					<section class="card" aria-labelledby="gallery-title">
						<h2 id="gallery-title">Photos</h2>
						<ul class="gallery">
							@for (src of gallery(); track src; let i = $index) {
								<li>
									<button
										type="button"
										class="photo-btn"
										[attr.aria-label]="'Open photo ' + (i + 1) + ' of ' + gallery().length"
										(click)="openLightbox(i)"
									>
										<img
											[src]="src"
											[alt]="u.first_name + ', photo ' + (i + 1)"
											loading="lazy"
										/>
									</button>
								</li>
							}
						</ul>
					</section>
				}

				<section class="card" aria-labelledby="about-title">
					<h2 id="about-title">About</h2>
					@if (u.bio) {
						<p class="bio">{{ u.bio }}</p>
					}
					<dl class="facts">
						<div>
							<dt>Gender</dt>
							<dd>{{ genderLabel() }}</dd>
						</div>
						<div>
							<dt>Sexual preference</dt>
							<dd>{{ orientationLabel() }}</dd>
						</div>
						<div>
							<dt>Birth date</dt>
							<dd>{{ u.birth_date | date: "d MMMM y" }}</dd>
						</div>
						@if (u.distance_km !== null) {
							<div>
								<dt>Distance</dt>
								<dd>{{ u.distance_km | number: "1.0-1" }} km</dd>
							</div>
						}
						<div>
							<dt>Fame</dt>
							<dd class="fame-dd">
								<span class="fame-marks" aria-hidden="true">
									@for (mark of fame(); track $index) {
										<svg
											class="fame-star"
											[attr.data-mark]="mark"
											viewBox="0 0 24 24"
											width="14"
											height="14"
											focusable="false"
										>
											<path
												d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"
											/>
										</svg>
									}
								</span>
								<span>{{ u.fame_rating | number: "1.1-1" }} / 5</span>
							</dd>
						</div>
						<div>
							<dt>Profile views</dt>
							<dd>{{ u.views }}</dd>
						</div>
						<div>
							<dt>Likes received</dt>
							<dd>{{ u.likes_received }}</dd>
						</div>
						<div>
							<dt>Matches</dt>
							<dd>{{ u.matches }}</dd>
						</div>
					</dl>
					@if (orderedTags().length) {
						<div class="interests-head">
							<h3>Interests</h3>
							@if (sharedTagCount(); as count) {
								<span class="chip love">
									<app-icon name="heart" [size]="12" [filled]="true" />
									{{ count }} in common
								</span>
							}
						</div>
						<p class="chips">
							@for (tag of orderedTags(); track tag.name) {
								<span class="chip" [class.love]="tag.shared">
									@if (tag.shared) {
										<app-icon name="heart" [size]="11" [filled]="true" />
									}
									#{{ tag.name }}
								</span>
							}
						</p>
					}
				</section>
			}
		</div>

		<dialog
			#lightboxDialog
			class="lightbox"
			aria-label="Photo gallery"
			(click)="onLightboxClick($event)"
			(keydown)="onLightboxKey($event)"
			(close)="lightboxIndex.set(null)"
		>
			<!-- The frame is always rendered so showModal() can move focus straight to Close. -->
			<div class="lightbox-frame">
				<header class="lightbox-bar">
					<span class="lightbox-count">{{ (lightboxIndex() ?? 0) + 1 }} / {{ gallery().length }}</span>
					<button type="button" class="btn ghost icon-only small" aria-label="Close photo" (click)="closeLightbox()">
						<app-icon name="x" [size]="18" />
					</button>
				</header>
				<div class="lightbox-stage">
					@if (gallery().length > 1) {
						<button
							type="button"
							class="btn icon-only lightbox-nav prev"
							aria-label="Previous photo"
							(click)="stepLightbox(-1)"
						>
							<app-icon name="back" [size]="18" />
						</button>
					}
					@if (lightboxPhoto(); as src) {
						<img [src]="src" [alt]="(user()?.first_name ?? 'User') + ', photo ' + ((lightboxIndex() ?? 0) + 1)" />
					}
					@if (gallery().length > 1) {
						<button
							type="button"
							class="btn icon-only lightbox-nav next"
							aria-label="Next photo"
							(click)="stepLightbox(1)"
						>
							<app-icon name="back" [size]="18" />
						</button>
					}
				</div>
			</div>
		</dialog>

		<dialog #reportDialog aria-labelledby="report-title" (close)="reportClosed()">
			<form class="form" [formRoot]="reportForm" novalidate>
				<h2 id="report-title">Report a fake account?</h2>
				<p class="muted">
					Our moderators will review this profile. Reported profiles no longer appear in your suggestions.
				</p>
				<div class="field">
					<label for="report-reason">Reason (optional)</label>
					<textarea id="report-reason" rows="3" [formField]="reportForm.reason"></textarea>
					<span class="hint">{{ reportForm.reason().value().length }} / {{ reasonMax }}</span>
					<app-field-errors [field]="reportForm.reason" />
				</div>
				<div class="dialog-actions">
					<button type="button" class="btn" (click)="reportDialog.close()">Cancel</button>
					<button type="submit" class="btn danger" [disabled]="reportForm().submitting()">Report</button>
				</div>
			</form>
		</dialog>
	`,
	styles: `
		.summary {
			display: grid;
			gap: var(--space-4);
		}
		.identity {
			display: flex;
			align-items: center;
			gap: var(--space-4);
			--avatar-size: clamp(4.5rem, 18vw, 6rem);
		}
		.placeholder {
			display: grid;
			place-items: center;
			color: var(--color-text-muted);
		}
		h1 {
			font-size: var(--font-size-xl);
			overflow-wrap: anywhere;
		}
		.presence {
			display: inline-flex;
			align-items: center;
			gap: var(--space-2);
			font-size: var(--font-size-sm);
			color: var(--color-text-muted);

			&::before {
				content: "";
				inline-size: 0.6rem;
				block-size: 0.6rem;
				border-radius: 50%;
				background: var(--color-border);
			}
			&.online::before {
				background: var(--color-success);
			}
		}
		.chips:empty {
			display: none;
		}
		.actions {
			display: flex;
			flex-wrap: wrap;
			gap: var(--space-2);
		}
		.gallery {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr));
			gap: var(--space-2);
			margin: var(--space-3) 0 0;
			padding: 0;
			list-style: none;

			img {
				inline-size: 100%;
				aspect-ratio: 4 / 5;
				object-fit: cover;
				border-radius: var(--radius-sm);
				background: var(--color-surface-2);
				transition: scale 0.3s var(--ease-out);
			}
		}
		.photo-btn {
			display: block;
			inline-size: 100%;
			padding: 0;
			border: 0;
			border-radius: var(--radius-sm);
			overflow: hidden;
			background: none;
			cursor: zoom-in;

			&:hover img {
				scale: 1.04;
			}
		}
		.fame-dd {
			display: inline-flex;
			align-items: center;
			gap: var(--space-2);
			white-space: nowrap;
		}
		.fame-marks {
			display: inline-flex;
			align-items: center;
			gap: 0.125rem;
			flex-shrink: 0;
		}
		.fame-star {
			inline-size: 0.9rem;
			block-size: 0.9rem;
			flex-shrink: 0;
			stroke: var(--color-accent);
			stroke-width: 1.8;
			fill: none;

			&[data-mark="full"] {
				fill: var(--color-accent);
			}
			&[data-mark="half"] {
				fill: color-mix(in srgb, var(--color-accent) 45%, transparent);
			}
			&[data-mark="empty"] {
				stroke: var(--color-border);
			}
		}
		.interests-head {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-2);
			margin-block: var(--space-4) var(--space-2);

			h3 {
				margin: 0;
			}
		}
		.like-wrap {
			position: relative;
			display: inline-flex;
			align-items: center;
		}
		.petal {
			position: absolute;
			inset-inline-start: 50%;
			inset-block-start: 50%;
			inline-size: 0.38rem;
			block-size: 0.54rem;
			margin: -0.27rem 0 0 -0.19rem;
			border-radius: 60% 60% 60% 0;
			background: var(--color-love);
			opacity: 0;
			pointer-events: none;
		}
		.like-wrap.bursting .petal {
			animation: profile-petal 480ms var(--ease-out) forwards;
		}
		@keyframes profile-petal {
			0% {
				opacity: 0.9;
				transform: rotate(var(--angle)) translateY(-0.9rem) scale(0.7);
			}
			100% {
				opacity: 0;
				transform: rotate(var(--angle)) translateY(-2.4rem) scale(0.3);
			}
		}
		.lightbox {
			inline-size: min(calc(100vw - 2rem), 48rem);
			max-block-size: calc(100dvh - 2rem);
			/* No padding: a click on the dialog itself is then always a click on the backdrop. */
			padding: 0;

			&[open] {
				animation: lightbox-in 220ms var(--ease-out);
			}
		}
		@keyframes lightbox-in {
			from {
				opacity: 0;
				transform: scale(0.96);
			}
		}
		.lightbox-frame {
			display: grid;
			gap: var(--space-2);
			padding: var(--space-3);
		}
		.lightbox-bar {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-2);
		}
		.lightbox-count {
			font-size: var(--font-size-sm);
			color: var(--color-text-muted);
			font-variant-numeric: tabular-nums;
		}
		.lightbox-stage {
			position: relative;
			display: grid;
			place-items: center;
			min-block-size: 16rem;
			padding: var(--space-4);
			border-radius: var(--radius-sm);
			background: var(--color-surface-2);

			img {
				max-block-size: min(72dvh, 40rem);
				inline-size: auto;
				max-inline-size: 100%;
				border-radius: var(--radius-sm);
				object-fit: contain;
			}
		}
		.lightbox-nav {
			position: absolute;
			inset-block-start: 50%;
			translate: 0 -50%;
			z-index: 2;

			&.prev {
				inset-inline-start: var(--space-2);
			}
			&.next {
				inset-inline-end: var(--space-2);

				app-icon {
					transform: rotate(180deg);
				}
			}
		}
		.bio {
			white-space: pre-line;
			overflow-wrap: anywhere;
			margin-block: var(--space-3);
		}
		.facts {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
			gap: var(--space-3);
			margin: var(--space-3) 0;

			dt {
				font-size: var(--font-size-sm);
				color: var(--color-text-muted);
			}
			dd {
				margin: 0;
				font-weight: 700;
			}
		}
		h3 {
			margin-block: var(--space-4) var(--space-2);
			font-size: var(--font-size-md);
		}
		.dialog-actions {
			display: flex;
			justify-content: flex-end;
			gap: var(--space-2);
		}
		.missing-profile {
			display: grid;
			justify-items: center;
			gap: var(--space-4);
		}
		.missing-enso {
			inline-size: 3.5rem;
			block-size: 3.5rem;
			fill: color-mix(in srgb, var(--color-accent) 42%, transparent);
		}
		.like-bloom app-icon {
			color: var(--color-love);
			animation: profile-heart 380ms cubic-bezier(0.22, 1, 0.36, 1);
		}
		.just-connected {
			animation: connected-bloom 520ms cubic-bezier(0.22, 1, 0.36, 1);
		}
		@keyframes profile-heart {
			0% {
				scale: 1;
			}
			40% {
				scale: 1.35;
			}
			100% {
				scale: 1;
			}
		}
		@keyframes connected-bloom {
			0% {
				scale: 0.9;
				box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-love) 45%, transparent);
			}
			60% {
				scale: 1.05;
				box-shadow: 0 0 0 10px transparent;
			}
			100% {
				scale: 1;
				box-shadow: 0 0 0 0 transparent;
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.photo-btn img {
				transition: none;
			}
			.like-bloom app-icon,
			.just-connected,
			.like-wrap.bursting .petal,
			.lightbox[open] {
				animation: none;
			}
		}
	`,
})
export class UserProfile {
	/** Route parameter, bound through withComponentInputBinding. */
	readonly id = input.required<string>();

	private readonly users = inject(UsersService);
	private readonly profile = inject(ProfileService);
	private readonly api = inject(Api);
	private readonly chat = inject(ChatService);
	private readonly toast = inject(ToastService);
	private readonly tokens = inject(TokenStore);
	private readonly router = inject(Router);
	private readonly destroyRef = inject(DestroyRef);

	protected readonly enso = ENSO_PATH;
	protected readonly burstAngles = BURST_ANGLES;
	protected readonly user = signal<UserWithRelation | null>(null);
	protected readonly loading = signal(true);
	protected readonly loadError = signal<string | null>(null);
	protected readonly busy = signal<Action | null>(null);
	protected readonly actionError = signal<string | null>(null);
	protected readonly needsPhoto = signal(false);
	protected readonly likeBloom = signal(false);
	protected readonly matchBloom = signal(false);
	protected readonly lightboxIndex = signal<number | null>(null);
	protected readonly reasonMax = REPORT_REASON_MAX;
	private bloomTimer: ReturnType<typeof setTimeout> | undefined;

	private readonly reportDialog = viewChild.required<ElementRef<HTMLDialogElement>>("reportDialog");
	private readonly lightboxDialog = viewChild.required<ElementRef<HTMLDialogElement>>("lightboxDialog");

	protected readonly mainPhoto = computed(() => this.api.mediaUrl(this.user()?.main_photo_url ?? null));
	protected readonly gallery = computed(() =>
		(this.user()?.photos ?? [])
			.map((p) => this.api.mediaUrl(p.image_url))
			.filter((src): src is string => src !== null),
	);
	protected readonly lightboxPhoto = computed(() => {
		const idx = this.lightboxIndex();
		return idx === null ? null : (this.gallery()[idx] ?? null);
	});
	protected readonly orderedTags = computed(() =>
		orderTagsByShared(this.user()?.hashtags ?? [], this.profile.profile()?.hashtags),
	);
	protected readonly sharedTagCount = computed(() => this.orderedTags().filter((t) => t.shared).length);
	protected readonly fame = computed(() => fameMarks(this.user()?.fame_rating ?? 0));
	protected readonly genderLabel = computed(
		() => GENDERS.find((g) => g.value === this.user()?.gender)?.label ?? "Not specified",
	);
	protected readonly orientationLabel = computed(
		() => ORIENTATIONS.find((o) => o.value === this.user()?.sexual_orientation)?.label ?? "Not specified",
	);

	protected readonly reportForm = form(
		signal({ reason: "" }),
		(p) => {
			maxLength(p.reason, REPORT_REASON_MAX, {
				message: `Keep the reason under ${REPORT_REASON_MAX} characters.`,
			});
		},
		{
			submission: {
				action: async (f) => {
					const u = this.user();
					if (!u) return undefined;
					try {
						await this.users.report(u.id, f.reason().value().trim());
						this.patchRelation({ reported_by_me: true });
						this.reportDialog().nativeElement.close();
						this.toast.success("Thank you. The profile has been reported.");
						return undefined;
					} catch (err) {
						return { kind: "server", message: apiErrorMessage(err), fieldTree: f.reason };
					}
				},
			},
		},
	);

	constructor() {
		effect(() => {
			const id = this.id();
			untracked(() => void this.load(id));
		});
		this.destroyRef.onDestroy(() => clearTimeout(this.bloomTimer));
	}

	private async load(id: string): Promise<void> {
		if (id === this.tokens.userId()) {
			void this.router.navigate(["/profile"]);
			return;
		}
		this.loading.set(true);
		this.loadError.set(null);
		this.actionError.set(null);
		this.needsPhoto.set(false);
		try {
			const user = await this.users.get(id);
			if (id !== this.id()) return;
			this.user.set({ ...user, photos: user.photos ?? [], hashtags: user.hashtags ?? [] });
		} catch (err) {
			if (id !== this.id()) return;
			this.user.set(null);
			this.loadError.set(
				apiStatus(err) === 404
					? "This profile isn't available right now. It may have been removed, or the link might be out of date."
					: apiErrorMessage(err),
			);
		} finally {
			if (id === this.id()) this.loading.set(false);
		}
	}

	private patchRelation(patch: Partial<UserWithRelation["relation"]>): void {
		this.user.update((u) => (u ? { ...u, relation: { ...u.relation, ...patch } } : u));
	}

	private async run(action: Action, work: (u: UserWithRelation) => Promise<void>): Promise<void> {
		const u = this.user();
		if (!u || this.busy()) return;
		this.busy.set(action);
		this.actionError.set(null);
		this.needsPhoto.set(false);
		try {
			await work(u);
		} catch (err) {
			if (apiStatus(err) === 403 && apiErrorCode(err) === "NO_PROFILE_PICTURE") this.needsPhoto.set(true);
			else this.actionError.set(apiErrorMessage(err));
		} finally {
			this.busy.set(null);
		}
	}

	protected toggleLike(): Promise<void> {
		return this.run("like", async (u) => {
			const wasLiked = u.relation.liked_by_me;
			const res = wasLiked ? await this.users.unlike(u.id) : await this.users.like(u.id);
			this.patchRelation({ liked_by_me: res.liked, connected: res.connected });
			if (res.liked && !wasLiked) {
				clearTimeout(this.bloomTimer);
				this.likeBloom.set(true);
				this.matchBloom.set(res.connected && !u.relation.connected);
				this.bloomTimer = setTimeout(() => {
					this.likeBloom.set(false);
					this.matchBloom.set(false);
				}, 560);
			}
			if (res.connected && !u.relation.connected) {
				this.toast.success(`It's a match! You can now chat with ${u.first_name}.`);
			}
		});
	}

	protected toggleBlock(): Promise<void> {
		return this.run("block", async (u) => {
			if (u.relation.blocked_by_me) {
				await this.users.unblock(u.id);
				this.patchRelation({ blocked_by_me: false });
			} else {
				await this.users.block(u.id);
				this.patchRelation({ blocked_by_me: true, liked_by_me: false, connected: false });
				this.toast.success(`${u.first_name} is blocked: they will not appear in your searches or notifications.`);
			}
		});
	}

	protected openChat(): Promise<void> {
		return this.run("chat", async (u) => {
			let room = this.chat.roomWith(u.id);
			if (!room) {
				await this.chat.loadRooms();
				room = this.chat.roomWith(u.id);
			}
			await this.router.navigate(room ? ["/chat", room.id] : ["/chat"]);
		});
	}

	protected openLightbox(index: number): void {
		this.lightboxIndex.set(index);
		const dialog = this.lightboxDialog().nativeElement;
		if (!dialog.open) dialog.showModal();
	}

	protected closeLightbox(): void {
		this.lightboxDialog().nativeElement.close();
	}

	protected stepLightbox(delta: -1 | 1): void {
		const count = this.gallery().length;
		if (count <= 1) return;
		this.lightboxIndex.update((i) => (i === null ? 0 : (i + delta + count) % count));
	}

	protected onLightboxClick(event: MouseEvent): void {
		if (event.target === this.lightboxDialog().nativeElement) this.closeLightbox();
	}

	protected onLightboxKey(event: KeyboardEvent): void {
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			this.stepLightbox(-1);
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			this.stepLightbox(1);
		}
	}

	protected openReport(): void {
		this.reportForm().reset({ reason: "" });
		this.reportDialog().nativeElement.showModal();
	}

	protected reportClosed(): void {
		this.reportForm().reset({ reason: "" });
	}
}
