import { DecimalPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from "@angular/core";
import { type FieldTree, form, FormField, FormRoot, maxLength, pattern, required, validate } from "@angular/forms/signals";
import { RouterLink } from "@angular/router";
import { GENDERS, type Gender, type GeoPoint, ORIENTATIONS, type SelfUser, type SexualOrientation } from "../../../types/matcha";
import { FieldErrors } from "../../components/forms/field-errors";
import { BIO_MAX, birthDateProblem, EMAIL_PATTERN, MIN_AGE, NAME_MAX, yearsAgo } from "../../components/forms/rules";
import { MapComponent } from "../../components/map/map";
import { PhotoManager } from "../../components/photo-manager/photo-manager";
import { TagEditor } from "../../components/tag-editor/tag-editor";
import { Icon } from "../../components/ui/icon";
import { Api, apiErrorMessage } from "../../services/api";
import { Geolocation } from "../../services/geolocation";
import { PROFILE_STEPS_TOTAL, ProfileService } from "../../services/profile";
import { ToastService } from "../../services/toast";

export interface ProfileModel {
	first_name: string;
	last_name: string;
	email: string;
	bio: string;
	gender: Gender | "";
	sexual_orientation: SexualOrientation | "";
	birth_date: string;
}

function toModel(me: SelfUser): ProfileModel {
	return {
		first_name: me.first_name ?? "",
		last_name: me.last_name ?? "",
		email: me.email ?? "",
		bio: me.bio ?? "",
		gender: me.gender ?? "",
		sexual_orientation: me.sexual_orientation ?? "",
		birth_date: (me.birth_date ?? "").slice(0, 10),
	};
}

function serverField(f: FieldTree<ProfileModel>, message: string): FieldTree<string> | null {
	const m = message.toLowerCase();
	if (m.includes("email")) return f.email;
	if (m.includes("first name")) return f.first_name;
	if (m.includes("last name")) return f.last_name;
	if (m.includes("bio")) return f.bio;
	if (m.includes("birth") || m.includes("18")) return f.birth_date;
	return null;
}

@Component({
	selector: "app-profile",
	imports: [FormField, FormRoot, FieldErrors, MapComponent, PhotoManager, TagEditor, Icon, DecimalPipe, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="page">
			@if (me(); as me) {
				<header class="summary card">
					@if (mainPhoto(); as src) {
						<img class="avatar" [src]="src" alt="Your profile picture" width="96" height="96" />
					} @else {
						<span class="avatar placeholder"><app-icon name="user" [size]="40" /></span>
					}
					<div>
						<h1>{{ me.first_name }} {{ me.last_name }}</h1>
						<p class="muted">&#64;{{ me.name }}@if (me.age) {, {{ me.age }}}</p>
						<p class="stats">
							<span class="chip"><app-icon name="star" [size]="14" /> Fame {{ me.fame_rating | number: "1.1-1" }} / 5</span>
							<span class="chip"><app-icon name="eye" [size]="14" /> {{ me.views }} views</span>
							<span class="chip"><app-icon name="heart" [size]="14" /> {{ me.likes_received }} likes</span>
						</p>
						<p class="stats">
							<a class="btn small" routerLink="/me/visitors"><app-icon name="eye" [size]="16" /> Who viewed me</a>
							<a class="btn small" routerLink="/me/likers"><app-icon name="heart" [size]="16" /> Who likes me</a>
						</p>
					</div>
				</header>
			}

			@if (missingSteps().length) {
				<section class="card hints" aria-labelledby="hints-title">
					<div class="hints-head">
						<div>
							<h2 id="hints-title">Finish setting up your profile</h2>
							<p class="muted">
								A thoughtful profile makes it much easier for people nearby to start a real conversation.
							</p>
						</div>
						<span class="chip accent">{{ completedSteps() }} / {{ totalSteps }} ready</span>
					</div>
					<div class="progress" aria-hidden="true">
						<span [style.inline-size.%]="(completedSteps() / totalSteps) * 100"></span>
					</div>
					<ul class="checklist">
						@for (item of missingSteps(); track item.label) {
							<li>
								<a [routerLink]="[]" [fragment]="item.fragment">{{ item.action }}</a>
							</li>
						}
					</ul>
				</section>
			}

			<section class="card" aria-labelledby="photos-title">
				<h2 id="photos-title">Photos</h2>
				<app-photo-manager />
			</section>

			<section class="card" aria-labelledby="details-title">
				<h2 id="details-title">About you</h2>
				<form class="form" [formRoot]="profileForm" novalidate>
					@if (error()) {
						<p class="alert error" role="alert">{{ error() }}</p>
					}
					<div class="form-row">
						<div class="field">
							<label for="first_name">First name</label>
							<input id="first_name" autocomplete="given-name" [formField]="profileForm.first_name" />
							<app-field-errors [field]="profileForm.first_name" />
						</div>
						<div class="field">
							<label for="last_name">Last name</label>
							<input id="last_name" autocomplete="family-name" [formField]="profileForm.last_name" />
							<app-field-errors [field]="profileForm.last_name" />
						</div>
					</div>
					<div class="form-row">
						<div class="field">
							<label for="email">Email</label>
							<input id="email" type="email" autocomplete="email" [formField]="profileForm.email" />
							<app-field-errors [field]="profileForm.email" />
						</div>
						<div class="field">
							<label for="birth_date">Birth date</label>
							<input id="birth_date" type="date" [max]="maxBirthDate" [formField]="profileForm.birth_date" />
							<app-field-errors [field]="profileForm.birth_date" />
						</div>
					</div>
					<fieldset class="choice-group">
						<legend>Gender</legend>
						@for (g of genders; track g.value) {
							<label><input type="radio" [value]="g.value" [formField]="profileForm.gender" /> {{ g.label }}</label>
						}
					</fieldset>
					<app-field-errors [field]="profileForm.gender" />
					<fieldset class="choice-group">
						<legend>Interested in</legend>
						@for (o of orientations; track o.value) {
							<label>
								<input type="radio" [value]="o.value" [formField]="profileForm.sexual_orientation" />
								{{ o.label }}
							</label>
						}
					</fieldset>
					<app-field-errors [field]="profileForm.sexual_orientation" />
					<div class="field">
						<label for="bio">Biography</label>
						<textarea id="bio" rows="5" [formField]="profileForm.bio"></textarea>
						<span class="hint">{{ profileForm.bio().value().length }} / {{ bioMax }}</span>
						<app-field-errors [field]="profileForm.bio" />
					</div>
					<div class="actions">
						<button type="submit" class="btn primary" [disabled]="profileForm().submitting() || !profileForm().dirty()">
							{{ profileForm().submitting() ? "Saving…" : "Save changes" }}
						</button>
						<button type="button" class="btn ghost" [disabled]="!profileForm().dirty()" (click)="resetForm()">Cancel</button>
					</div>
				</form>
			</section>

			<section class="card" aria-labelledby="tags-title">
				<h2 id="tags-title">Interests</h2>
				<app-tag-editor />
			</section>

			<section class="card" aria-labelledby="location-title">
				<h2 id="location-title">Location</h2>
				<p class="muted">
					@if (me()?.location_manual) {
						You set your position by hand.
					} @else {
						Your position comes from your device or, without it, from your connection.
					}
					Click the map or drag the marker to move it.
				</p>
				<app-map data-testid="profile-location-map" [point]="location()" height="20rem" (pointChange)="location.set($event)" />
				<div class="actions">
					<button type="button" class="btn primary" [disabled]="!locationChanged() || savingLocation()" (click)="saveLocation()">
						Save location
					</button>
					<button type="button" class="btn" [disabled]="savingLocation()" (click)="useGps()">
						<app-icon name="gps" [size]="16" /> Use my current position
					</button>
				</div>
			</section>
		</div>
	`,
	styles: `
		.summary {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-4);
			--avatar-size: 6rem;
		}
		.placeholder {
			display: grid;
			place-items: center;
			color: var(--color-text-muted);
		}
		.stats {
			display: flex;
			flex-wrap: wrap;
			gap: var(--space-2);
			margin-block-start: var(--space-2);
		}
		.hints {
			border-inline-start: 4px solid var(--color-accent);
			background: var(--color-surface);
		}
		.hints-head {
			display: flex;
			flex-wrap: wrap;
			align-items: flex-start;
			justify-content: space-between;
			gap: var(--space-3);

			h2 {
				font-size: var(--font-size-lg);
				margin-block-end: var(--space-1);
			}
			p {
				font-size: var(--font-size-sm);
			}
		}
		.progress {
			block-size: 0.375rem;
			border-radius: var(--radius-full);
			background: var(--color-surface-2);
			overflow: hidden;

			span {
				display: block;
				block-size: 100%;
				border-radius: inherit;
				background: var(--color-accent);
				transition: inline-size 0.3s ease;
			}
		}
		.checklist {
			display: grid;
			gap: var(--space-2);
			margin: 0;
			padding: 0;
			list-style: none;

			li {
				display: flex;
				align-items: baseline;
				gap: var(--space-2);
				font-size: var(--font-size-sm);

				&::before {
					content: "";
					inline-size: 0.45rem;
					block-size: 0.45rem;
					border-radius: 50%;
					border: 1.5px solid var(--color-accent);
					flex-shrink: 0;
				}
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.progress span {
				transition: none;
			}
		}
		section.card {
			display: grid;
			gap: var(--space-4);
		}
		.actions {
			display: flex;
			flex-wrap: wrap;
			gap: var(--space-2);
		}
	`,
})
export class Profile {
	private readonly profile = inject(ProfileService);
	private readonly api = inject(Api);
	private readonly geo = inject(Geolocation);
	private readonly toasts = inject(ToastService);

	protected readonly genders = GENDERS;
	protected readonly orientations = ORIENTATIONS;
	protected readonly bioMax = BIO_MAX;
	protected readonly maxBirthDate = yearsAgo(MIN_AGE);

	protected readonly me = this.profile.profile;
	protected readonly missingSteps = this.profile.missingSteps;
	protected readonly completedSteps = this.profile.completedSteps;
	protected readonly totalSteps = PROFILE_STEPS_TOTAL;
	protected readonly mainPhoto = computed(() => this.api.mediaUrl(this.me()?.main_photo_url));
	protected readonly error = signal<string | null>(null);

	protected readonly location = signal<GeoPoint | null>(null);
	protected readonly savingLocation = signal(false);
	protected readonly locationChanged = computed(() => {
		const picked = this.location();
		const saved = this.me()?.location;
		return !!picked && (picked.latitude !== saved?.latitude || picked.longitude !== saved?.longitude);
	});

	private readonly model = signal<ProfileModel>({
		first_name: "",
		last_name: "",
		email: "",
		bio: "",
		gender: "",
		sexual_orientation: "",
		birth_date: "",
	});

	protected readonly profileForm = form(
		this.model,
		(p) => {
			required(p.first_name, { message: "Enter your first name." });
			maxLength(p.first_name, NAME_MAX, { message: `At most ${NAME_MAX} characters.` });
			required(p.last_name, { message: "Enter your last name." });
			maxLength(p.last_name, NAME_MAX, { message: `At most ${NAME_MAX} characters.` });
			required(p.email, { message: "Enter your email address." });
			pattern(p.email, EMAIL_PATTERN, { message: "Enter a valid email address." });
			required(p.birth_date, { message: "Enter your birth date." });
			validate(p.birth_date, ({ value }) => {
				const problem = birthDateProblem(value());
				return problem ? { kind: "birthDate", message: problem } : undefined;
			});
			required(p.gender, { message: "Choose your gender." });
			required(p.sexual_orientation, { message: "Choose who you are interested in." });
			required(p.bio, { message: "Write a few words about yourself." });
			maxLength(p.bio, BIO_MAX, { message: `At most ${BIO_MAX} characters.` });
		},
		{
			submission: {
				action: async (f) => {
					this.error.set(null);
					const v = f().value();
					if (v.gender === "" || v.sexual_orientation === "") return undefined;
					try {
						await this.profile.update({
							first_name: v.first_name.trim(),
							last_name: v.last_name.trim(),
							email: v.email.trim(),
							bio: v.bio.trim(),
							gender: v.gender,
							sexual_orientation: v.sexual_orientation,
							birth_date: v.birth_date,
						});
						this.toasts.success("Profile saved.");
						return undefined;
					} catch (err) {
						const message = apiErrorMessage(err, "Your profile could not be saved.");
						const field = serverField(f, message);
						if (field) return { kind: "server", message, fieldTree: field };
						this.error.set(message);
						return undefined;
					}
				},
			},
		},
	);

	constructor() {
		// Fill the form from the profile when it first loads, and on later reloads unless the user
		// is editing. The first fill ignores `dirty`: in Firefox the empty date input reports a
		// validity change on creation, which Signal Forms counts as an edit.
		let filled = false;
		effect(() => {
			const me = this.me();
			if (!me) return;
			untracked(() => {
				if (!filled || !this.profileForm().dirty()) this.resetForm();
				filled = true;
				this.location.set(me.location);
			});
		});
	}

	protected resetForm(): void {
		const me = this.me();
		if (me) this.profileForm().reset(toModel(me));
		this.error.set(null);
	}

	protected async useGps(): Promise<void> {
		const point = await this.geo.current();
		if (point) this.location.set(point);
		else this.toasts.error("Your position is not available. Pick it on the map instead.");
	}

	protected async saveLocation(): Promise<void> {
		const point = this.location();
		if (!point) return;
		this.savingLocation.set(true);
		try {
			await this.profile.update({ location: point });
			this.toasts.success("Location saved.");
		} catch (err) {
			this.toasts.error(apiErrorMessage(err));
		} finally {
			this.savingLocation.set(false);
		}
	}
}
