import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import {
	type FieldTree,
	form,
	FormField,
	FormRoot,
	maxLength,
	pattern,
	required,
	validate,
} from "@angular/forms/signals";
import { RouterLink } from "@angular/router";
import { GENDERS, type Gender, type GeoPoint, ORIENTATIONS, type SexualOrientation } from "../../../types/matcha";
import { FieldErrors } from "../../components/forms/field-errors";
import { OAuthButtons } from "../../components/oauth-buttons/oauth-buttons";
import {
	BIO_MAX,
	birthDateProblem,
	EMAIL_PATTERN,
	MIN_AGE,
	NAME_MAX,
	passwordProblem,
	USERNAME_PATTERN,
	yearsAgo,
} from "../../components/forms/rules";
import { MapComponent } from "../../components/map/map";
import { Icon } from "../../components/ui/icon";
import { apiErrorCode, apiErrorMessage } from "../../services/api";
import { AuthService } from "../../services/auth";
import { Geolocation } from "../../services/geolocation";

export interface RegisterModel {
	email: string;
	username: string;
	first_name: string;
	last_name: string;
	password: string;
	confirm: string;
	birth_date: string;
	gender: Gender | "";
	sexual_orientation: SexualOrientation | "";
	bio: string;
}

const EMPTY: RegisterModel = {
	email: "",
	username: "",
	first_name: "",
	last_name: "",
	password: "",
	confirm: "",
	birth_date: "",
	gender: "",
	sexual_orientation: "",
	bio: "",
};

/** Field a server error code belongs to, so its message shows next to that field. */
function fieldForCode(f: FieldTree<RegisterModel>, code: string | null): FieldTree<string> | null {
	switch (code) {
		case "INVALID_EMAIL":
		case "EMAIL_TAKEN":
			return f.email;
		case "INVALID_USERNAME":
		case "USERNAME_TAKEN":
			return f.username;
		case "INVALID_PASSWORD":
		case "WEAK_PASSWORD":
			return f.password;
		default:
			return null;
	}
}

@Component({
	selector: "app-register",
	imports: [FormField, FormRoot, FieldErrors, OAuthButtons, RouterLink, MapComponent, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page-narrow wide card">
			<h1>Create your account</h1>

			@if (done()) {
				<div class="alert success" role="status">
					<p>Account created. We sent a confirmation link to {{ registerForm.email().value() }}.</p>
					<p>Open it to activate your account, then <a routerLink="/login">log in</a>.</p>
				</div>
			} @else {
				<form class="form" [formRoot]="registerForm" novalidate>
					@if (error()) {
						<p class="alert error" role="alert">{{ error() }}</p>
					}
					<div class="form-row">
						<div class="field">
							<label for="first_name">First name</label>
							<input id="first_name" autocomplete="given-name" [formField]="registerForm.first_name" />
							<app-field-errors [field]="registerForm.first_name" />
						</div>
						<div class="field">
							<label for="last_name">Last name</label>
							<input id="last_name" autocomplete="family-name" [formField]="registerForm.last_name" />
							<app-field-errors [field]="registerForm.last_name" />
						</div>
					</div>
					<div class="field">
						<label for="email">Email</label>
						<input id="email" type="email" autocomplete="email" [formField]="registerForm.email" />
						<app-field-errors [field]="registerForm.email" />
					</div>
					<div class="field">
						<label for="username">Username</label>
						<input id="username" autocomplete="username" [formField]="registerForm.username" />
						<span class="hint">3 to 20 letters, digits or underscores.</span>
						<app-field-errors [field]="registerForm.username" />
					</div>
					<div class="form-row">
						<div class="field">
							<label for="password">Password</label>
							<input id="password" type="password" autocomplete="new-password" [formField]="registerForm.password" />
							<span class="hint">8+ characters with upper and lower case and a digit. No common words.</span>
							<app-field-errors [field]="registerForm.password" />
						</div>
						<div class="field">
							<label for="confirm">Confirm password</label>
							<input id="confirm" type="password" autocomplete="new-password" [formField]="registerForm.confirm" />
							<app-field-errors [field]="registerForm.confirm" />
						</div>
					</div>
					<div class="field">
						<label for="birth_date">Birth date</label>
						<input id="birth_date" type="date" [max]="maxBirthDate" [formField]="registerForm.birth_date" />
						<app-field-errors [field]="registerForm.birth_date" />
					</div>
					<fieldset class="choice-group">
						<legend>Gender</legend>
						@for (g of genders; track g.value) {
							<label><input type="radio" [value]="g.value" [formField]="registerForm.gender" /> {{ g.label }}</label>
						}
					</fieldset>
					<app-field-errors [field]="registerForm.gender" />
					<fieldset class="choice-group">
						<legend>Interested in</legend>
						@for (o of orientations; track o.value) {
							<label>
								<input type="radio" [value]="o.value" [formField]="registerForm.sexual_orientation" />
								{{ o.label }}
							</label>
						}
					</fieldset>
					<app-field-errors [field]="registerForm.sexual_orientation" />
					<div class="field">
						<label for="bio">About you <span class="muted">(optional)</span></label>
						<textarea id="bio" rows="4" [formField]="registerForm.bio"></textarea>
						<span class="hint">{{ registerForm.bio().value().length }} / {{ bioMax }}</span>
						<app-field-errors [field]="registerForm.bio" />
					</div>
					<div class="field">
						<span class="label">Location <span class="muted">(optional)</span></span>
						<p class="hint">
							Share your position or pick it on the map. If you skip this, we place you approximately from your
							connection when you log in.
						</p>
						<div class="location-actions">
							<button type="button" class="btn small" [disabled]="locating()" (click)="useGps()">
								<app-icon name="gps" [size]="16" /> {{ locating() ? "Locating…" : "Use my location" }}
							</button>
							@if (location()) {
								<button type="button" class="btn ghost small" (click)="clearLocation()">Clear</button>
							}
						</div>
						@if (gpsError()) {
							<p class="hint">{{ gpsError() }}</p>
						}
						<app-map [point]="location()" height="14rem" (pointChange)="pickOnMap($event)" />
					</div>
					<button type="submit" class="btn primary block" [disabled]="registerForm().submitting()">
						{{ registerForm().submitting() ? "Creating account…" : "Create account" }}
					</button>
					<p class="muted">Already registered? <a routerLink="/login">Log in</a></p>
				</form>
				<app-oauth-buttons />
			}
		</section>
	`,
	styles: `
		.wide {
			inline-size: min(100%, 40rem);
		}
		h1 {
			margin-block-end: var(--space-4);
		}
		.location-actions {
			display: flex;
			gap: var(--space-2);
			margin-block: var(--space-2);
		}
	`,
})
export class Register {
	private readonly auth = inject(AuthService);
	private readonly geo = inject(Geolocation);

	protected readonly genders = GENDERS;
	protected readonly orientations = ORIENTATIONS;
	protected readonly bioMax = BIO_MAX;
	protected readonly maxBirthDate = yearsAgo(MIN_AGE);

	protected readonly error = signal<string | null>(null);
	protected readonly done = signal(false);
	protected readonly location = signal<GeoPoint | null>(null);
	protected readonly locationManual = signal(false);
	protected readonly locating = signal(false);
	protected readonly gpsError = signal<string | null>(null);

	private readonly model = signal<RegisterModel>({ ...EMPTY });

	protected readonly registerForm = form(
		this.model,
		(p) => {
			required(p.first_name, { message: "Enter your first name." });
			maxLength(p.first_name, NAME_MAX, { message: `At most ${NAME_MAX} characters.` });
			required(p.last_name, { message: "Enter your last name." });
			maxLength(p.last_name, NAME_MAX, { message: `At most ${NAME_MAX} characters.` });
			required(p.email, { message: "Enter your email address." });
			pattern(p.email, EMAIL_PATTERN, { message: "Enter a valid email address." });
			required(p.username, { message: "Choose a username." });
			pattern(p.username, USERNAME_PATTERN, { message: "Use 3 to 20 letters, digits or underscores." });
			required(p.password, { message: "Choose a password." });
			validate(p.password, ({ value, valueOf }) => {
				const problem = passwordProblem(value(), valueOf(p.username));
				return problem ? { kind: "password", message: problem } : undefined;
			});
			required(p.confirm, { message: "Repeat your password." });
			validate(p.confirm, ({ value, valueOf }) =>
				value() && value() !== valueOf(p.password)
					? { kind: "mismatch", message: "The passwords do not match." }
					: undefined,
			);
			required(p.birth_date, { message: "Enter your birth date." });
			validate(p.birth_date, ({ value }) => {
				const problem = birthDateProblem(value());
				return problem ? { kind: "birthDate", message: problem } : undefined;
			});
			required(p.gender, { message: "Choose your gender." });
			required(p.sexual_orientation, { message: "Choose who you are interested in." });
			maxLength(p.bio, BIO_MAX, { message: `At most ${BIO_MAX} characters.` });
		},
		{
			submission: {
				action: async (f) => {
					this.error.set(null);
					const v = f().value();
					if (v.gender === "" || v.sexual_orientation === "") return undefined;
					const point = this.location();
					try {
						await this.auth.register({
							email: v.email.trim(),
							username: v.username.trim(),
							first_name: v.first_name.trim(),
							last_name: v.last_name.trim(),
							password: v.password,
							birth_date: v.birth_date,
							gender: v.gender,
							sexual_orientation: v.sexual_orientation,
							bio: v.bio.trim() || undefined,
							location: point ? { lat: point.latitude, lng: point.longitude } : {},
							location_manual: point ? this.locationManual() : undefined,
						});
						this.done.set(true);
						return undefined;
					} catch (err) {
						const message = apiErrorMessage(err, "Registration failed.");
						const field = fieldForCode(f, apiErrorCode(err));
						if (field) return { kind: "server", message, fieldTree: field };
						this.error.set(message);
						return undefined;
					}
				},
			},
		},
	);

	protected async useGps(): Promise<void> {
		this.locating.set(true);
		this.gpsError.set(null);
		const point = await this.geo.current();
		this.locating.set(false);
		if (point) {
			this.location.set(point);
			this.locationManual.set(false);
		} else {
			this.gpsError.set("Your position is not available. Pick it on the map instead.");
		}
	}

	protected pickOnMap(point: GeoPoint): void {
		this.location.set(point);
		this.locationManual.set(true);
	}

	protected clearLocation(): void {
		this.location.set(null);
	}
}
