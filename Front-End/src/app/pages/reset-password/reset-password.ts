import { ChangeDetectionStrategy, Component, inject, input, signal } from "@angular/core";
import { form, FormField, FormRoot, required, validate } from "@angular/forms/signals";
import { RouterLink } from "@angular/router";
import { FieldErrors } from "../../components/forms/field-errors";
import { passwordProblem } from "../../components/forms/rules";
import { apiErrorCode, apiErrorMessage } from "../../services/api";
import { AuthService } from "../../services/auth";

@Component({
	selector: "app-reset-password",
	imports: [FormField, FormRoot, FieldErrors, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page-narrow card">
			<h1>Choose a new password</h1>
			@if (!token()) {
				<p class="alert error" role="alert">This reset link is incomplete. Request a fresh one to choose a new password.</p>
				<p><a routerLink="/forgot-password">Request a new link</a></p>
			} @else if (done()) {
				<p class="alert success" role="status">Your password has been changed.</p>
				<p><a routerLink="/login">Log in</a></p>
			} @else {
				<form class="form" [formRoot]="passwordForm" novalidate>
					@if (error()) {
						<p class="alert error" role="alert">
							{{ error() }} <a routerLink="/forgot-password">Request a new link</a>
						</p>
					}
					<div class="field">
						<label for="password">New password</label>
						<input id="password" type="password" autocomplete="new-password" [formField]="passwordForm.password" />
						<span class="hint">8+ characters with upper and lower case and a digit. No common words.</span>
						<app-field-errors [field]="passwordForm.password" />
					</div>
					<div class="field">
						<label for="confirm">Confirm password</label>
						<input id="confirm" type="password" autocomplete="new-password" [formField]="passwordForm.confirm" />
						<app-field-errors [field]="passwordForm.confirm" />
					</div>
					<button type="submit" class="btn primary block" [disabled]="passwordForm().submitting()">Change password</button>
				</form>
			}
		</section>
	`,
	styles: `
		h1 {
			margin-block-end: var(--space-4);
		}
	`,
})
export class ResetPassword {
	private readonly auth = inject(AuthService);
	/** From the e-mailed link: /reset-password?token=... */
	readonly token = input<string>("");

	protected readonly done = signal(false);
	protected readonly error = signal<string | null>(null);

	protected readonly passwordForm = form(
		signal({ password: "", confirm: "" }),
		(p) => {
			required(p.password, { message: "Choose a password." });
			validate(p.password, ({ value }) => {
				const problem = passwordProblem(value());
				return problem ? { kind: "password", message: problem } : undefined;
			});
			required(p.confirm, { message: "Repeat your password." });
			validate(p.confirm, ({ value, valueOf }) =>
				value() && value() !== valueOf(p.password)
					? { kind: "mismatch", message: "The passwords do not match." }
					: undefined,
			);
		},
		{
			submission: {
				action: async (f) => {
					this.error.set(null);
					try {
						await this.auth.changePassword(this.token(), f.password().value());
						this.done.set(true);
						return undefined;
					} catch (err) {
						const message = apiErrorMessage(err, "We couldn't update your password. Request a fresh reset link and try again.");
						if (apiErrorCode(err) === "WEAK_PASSWORD") {
							return { kind: "server", message, fieldTree: f.password };
						}
						this.error.set(message);
						return undefined;
					}
				},
			},
		},
	);
}
