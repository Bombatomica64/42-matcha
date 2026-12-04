import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { form, FormField, FormRoot, pattern, required } from "@angular/forms/signals";
import { RouterLink } from "@angular/router";
import { FieldErrors } from "../../components/forms/field-errors";
import { prefilled } from "../../components/forms/prefilled";
import { EMAIL_PATTERN } from "../../components/forms/rules";
import { apiErrorMessage } from "../../services/api";
import { AuthService } from "../../services/auth";

@Component({
	selector: "app-forgot-password",
	imports: [FormField, FormRoot, FieldErrors, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page-narrow card">
			<h1>Forgot your password?</h1>
			@if (sent()) {
				<p class="alert success" role="status">{{ sent() }}</p>
				<p><a routerLink="/login">Back to log in</a></p>
			} @else {
				<form class="form" [formRoot]="resetForm" novalidate>
					<p class="muted">Enter the email address of your account. We will send you a link to choose a new password.</p>
					@if (error()) {
						<p class="alert error" role="alert">{{ error() }}</p>
					}
					<div class="field">
						<label for="email">Email</label>
						<input id="email" type="email" autocomplete="email" [formField]="resetForm.email" />
						<app-field-errors [field]="resetForm.email" />
					</div>
					<button type="submit" class="btn primary block" [disabled]="resetForm().submitting()">Send reset link</button>
					<p><a routerLink="/login">Back to log in</a></p>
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
export class ForgotPassword {
	private readonly auth = inject(AuthService);
	protected readonly sent = signal<string | null>(null);
	protected readonly error = signal<string | null>(null);

	protected readonly resetForm = form(
		signal({ email: prefilled("email") }),
		(p) => {
			required(p.email, { message: "Enter your email address." });
			pattern(p.email, EMAIL_PATTERN, { message: "Enter a valid email address." });
		},
		{
			submission: {
				action: async (f) => {
					this.error.set(null);
					try {
						const res = await this.auth.requestPasswordReset(f.email().value().trim());
						this.sent.set(res.message ?? "If an account uses this address, a reset link is on its way.");
					} catch (err) {
						this.error.set(apiErrorMessage(err));
					}
					return undefined;
				},
			},
		},
	);
}
