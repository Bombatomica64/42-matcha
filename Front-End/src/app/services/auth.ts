import { Injectable, inject } from "@angular/core";
import { Router } from "@angular/router";
import type { components } from "../../types/api";
import { Api } from "./api";
import { SocketService } from "./socketio";
import { TokenStore } from "./token-store";

export type RegisterRequest = components["schemas"]["RegisterRequest"];
type LoginResponse = components["schemas"]["LoginResponse"];

interface MessageResponse {
	message?: string;
}

@Injectable({ providedIn: "root" })
export class AuthService {
	private readonly api = inject(Api);
	private readonly tokens = inject(TokenStore);
	private readonly sockets = inject(SocketService);
	private readonly router = inject(Router);

	async login(emailOrUsername: string, password: string): Promise<void> {
		const res = await this.api.post<LoginResponse>("/auth/login", {
			email_or_username: emailOrUsername,
			password,
		});
		this.tokens.setToken(res.token);
	}

	/** Bonus OAuth: trade the single-use code from /oauth/callback for a session. */
	async completeOAuth(code: string): Promise<void> {
		const res = await this.api.post<LoginResponse>("/auth/oauth/exchange", { code });
		this.tokens.setToken(res.token);
	}

	register(body: RegisterRequest): Promise<MessageResponse> {
		return this.api.post<MessageResponse>("/auth/register", body);
	}

	requestPasswordReset(email: string): Promise<MessageResponse> {
		return this.api.post<MessageResponse>("/auth/resetPassword", { email });
	}

	changePassword(token: string, newPassword: string): Promise<MessageResponse> {
		return this.api.post<MessageResponse>("/auth/changePassword", { token, newPassword });
	}

	verifyEmail(token: string): Promise<MessageResponse> {
		return this.api.get<MessageResponse>("/auth/verifyEmail", { token });
	}

	/** Ends the session on the server (presence, refresh cookie), then locally, whatever the server says. */
	async logout(): Promise<void> {
		try {
			await this.api.post("/auth/logout");
		} catch {
			// The local session ends anyway.
		}
		this.sockets.disconnectAll();
		this.tokens.clear();
		await this.router.navigateByUrl("/login");
	}
}
