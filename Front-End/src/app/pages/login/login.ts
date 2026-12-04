import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { form, FormField, FormRoot, required } from "@angular/forms/signals";
import { Router, RouterLink } from "@angular/router";
import { FieldErrors } from "../../components/forms/field-errors";
import { prefilled } from "../../components/forms/prefilled";
import { OAuthButtons } from "../../components/oauth-buttons/oauth-buttons";
import { AuthFrame } from "../../components/shell/auth-frame";
import { apiErrorMessage } from "../../services/api";
import { AuthService } from "../../services/auth";

interface LoginModel {
	login: string;
	password: string;
}

@Component({
	selector: "app-login",
	imports: [AuthFrame, FormField, FormRoot, FieldErrors, OAuthButtons, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<app-auth-frame>
		<section class="card">
			<h1>Log in</h1>
			<form class="form" [formRoot]="loginForm" novalidate>
				@if (error()) {
					<p class="alert error" role="alert">{{ error() }}</p>
				}
				<div class="field">
					<label for="login">Username or email</label>
					<input id="login" autocomplete="username" [formField]="loginForm.login" />
					<app-field-errors [field]="loginForm.login" />
				</div>
				<div class="field">
					<label for="password">Password</label>
					<input id="password" type="password" autocomplete="current-password" [formField]="loginForm.password" />
					<app-field-errors [field]="loginForm.password" />
				</div>
				<button type="submit" class="btn primary block" [disabled]="loginForm().submitting()">
					{{ loginForm().submitting() ? "Logging in…" : "Log in" }}
				</button>
				<p class="links">
					<a routerLink="/forgot-password">Forgot password?</a>
					<span>New here? <a routerLink="/register">Create an account</a></span>
				</p>
			</form>
			<app-oauth-buttons />
		</section>
		</app-auth-frame>
	`,
	styles: `
		h1 {
			margin-block-end: var(--space-4);
		}
		.links {
			display: flex;
			flex-wrap: wrap;
			justify-content: space-between;
			gap: var(--space-2);
			font-size: var(--font-size-sm);
		}
	`,
})
export class Login {
	private readonly auth = inject(AuthService);
	private readonly router = inject(Router);

	protected readonly error = signal<string | null>(null);
	private readonly model = signal<LoginModel>({ login: prefilled("login"), password: prefilled("password") });

	protected readonly loginForm = form(
		this.model,
		(p) => {
			required(p.login, { message: "Enter your username or email." });
			required(p.password, { message: "Enter your password." });
		},
		{
			submission: {
				action: async (f) => {
					this.error.set(null);
					const { login, password } = f().value();
					try {
						await this.auth.login(login.trim(), password);
						await this.router.navigateByUrl("/discover");
						return undefined;
					} catch (err) {
						this.error.set(
							apiErrorMessage(err, "That username or password didn't match. Check them and try again, or reset your password."),
						);
						return undefined;
					}
				},
			},
		},
	);
}
