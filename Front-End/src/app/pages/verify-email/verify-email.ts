import { ChangeDetectionStrategy, Component, afterNextRender, inject, input, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { apiErrorMessage } from "../../services/api";
import { AuthService } from "../../services/auth";

type State = "pending" | "ok" | "error";

/** Target of the confirmation e-mail: /auth/verifyEmail?token=... */
@Component({
	selector: "app-verify-email",
	imports: [RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page-narrow card">
			<h1>Email confirmation</h1>
			@switch (state()) {
				@case ("pending") {
					<p role="status">Confirming your email address…</p>
				}
				@case ("ok") {
					<p class="alert success" role="status">Your email address is confirmed. You can now log in.</p>
					<a class="btn primary" routerLink="/login">Log in</a>
				}
				@case ("error") {
					<p class="alert error" role="alert">{{ message() }}</p>
					<a routerLink="/login">Back to log in</a>
				}
			}
		</section>
	`,
	styles: `
		section {
			display: grid;
			gap: var(--space-4);
			justify-items: start;
		}
	`,
})
export class VerifyEmail {
	private readonly auth = inject(AuthService);
	readonly token = input<string>("");
	protected readonly state = signal<State>("pending");
	protected readonly message = signal("");

	constructor() {
		// Browser only: the server render just shows the pending state.
		afterNextRender(() => void this.verify());
	}

	private async verify(): Promise<void> {
		if (!this.token()) {
			this.message.set("This confirmation link is incomplete. Open the full link from your email, or sign up again.");
			this.state.set("error");
			return;
		}
		try {
			await this.auth.verifyEmail(this.token());
			this.state.set("ok");
		} catch (err) {
			this.message.set(
				apiErrorMessage(err, "This confirmation link is invalid or has expired. Try logging in or creating a new account."),
			);
			this.state.set("error");
		}
	}
}
