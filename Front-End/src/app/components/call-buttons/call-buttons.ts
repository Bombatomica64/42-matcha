import { HttpClient } from "@angular/common/http";
import { Component, computed, effect, inject, input, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { firstValueFrom, map } from "rxjs";
import { environment } from "../../../environments/environment";
import { type CallKind, CallService } from "../../services/call.service";
import { TokenStore } from "../../services/token-store";

interface ChatRoomParticipants {
	user1_id?: string;
	user2_id?: string;
}

interface PeerProfile {
	first_name?: string;
	username?: string;
	name?: string;
}

/**
 * "Audio call" / "Video call" buttons for a conversation header.
 * With no inputs it reads the chat room id from the current route (`home/chat/:id`) and resolves
 * the other participant; pass `peerId` (and optionally `peerName`) to use it anywhere else.
 */
@Component({
	selector: "app-call-buttons",
	template: `
		<button
			type="button"
			class="call-btn"
			[disabled]="!canCall()"
			(click)="start('audio')"
			aria-label="Audio call"
			title="Audio call"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path
					d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"
				/>
			</svg>
			<span>Audio call</span>
		</button>
		<button
			type="button"
			class="call-btn"
			[disabled]="!canCall()"
			(click)="start('video')"
			aria-label="Video call"
			title="Video call"
		>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path
					d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z"
				/>
			</svg>
			<span>Video call</span>
		</button>
	`,
	styles: `
		:host {
			display: flex;
			justify-content: flex-end;
			gap: 0.5rem;
			padding: 0.5rem 0.75rem;
		}
		.call-btn {
			display: inline-flex;
			align-items: center;
			gap: 0.4rem;
			padding: 0.45rem 0.9rem;
			border: 1px solid color-mix(in srgb, var(--color-primary, #e0457b) 55%, transparent);
			border-radius: 999px;
			font: inherit;
			font-size: 0.9rem;
			color: var(--color-primary, #e0457b);
			background: transparent;
			cursor: pointer;
			transition: background-color 0.15s ease;
		}
		.call-btn:hover:not(:disabled) {
			background: color-mix(in srgb, var(--color-primary, #e0457b) 12%, transparent);
		}
		.call-btn:focus-visible {
			outline: 3px solid var(--color-primary, #e0457b);
			outline-offset: 2px;
		}
		.call-btn:disabled { opacity: 0.45; cursor: not-allowed; }
		svg { width: 1.1rem; height: 1.1rem; fill: currentColor; }
		@media (max-width: 40rem) {
			.call-btn span { display: none; }
		}
	`,
})
export class CallButtons {
	readonly peerId = input<string | null>(null);
	readonly peerName = input<string | null>(null);

	private readonly calls = inject(CallService);
	private readonly http = inject(HttpClient);
	private readonly tokenStore = inject(TokenStore);
	private readonly roomId = toSignal(
		inject(ActivatedRoute).paramMap.pipe(map((p) => p.get("id"))),
		{ initialValue: null },
	);

	private readonly resolvedPeerId = signal<string | null>(null);
	private readonly resolvedName = signal<string | null>(null);

	private readonly targetId = computed(() => this.peerId() ?? this.resolvedPeerId());
	protected readonly canCall = computed(
		() => !!this.targetId() && this.calls.phase() === "idle" && this.calls.supported,
	);

	constructor() {
		effect(() => {
			const roomId = this.roomId();
			if (this.peerId() || !roomId) return;
			void this.resolveFromRoom(roomId);
		});
		effect(() => {
			const id = this.targetId();
			if (id && !this.peerName()) void this.resolveName(id);
		});
	}

	protected start(kind: CallKind): void {
		const id = this.targetId();
		if (!id) return;
		const name = this.peerName() ?? this.resolvedName() ?? "your match";
		void this.calls.startCall({ id, name }, kind);
	}

	private async resolveFromRoom(roomId: string): Promise<void> {
		this.resolvedPeerId.set(null);
		try {
			const room = await firstValueFrom(
				this.http.get<ChatRoomParticipants>(
					`${environment.apiUrl}/chat/${encodeURIComponent(roomId)}`,
				),
			);
			const me = this.tokenStore.userId();
			const other = room.user1_id === me ? room.user2_id : room.user1_id;
			if (this.roomId() === roomId) this.resolvedPeerId.set(other ?? null);
		} catch {
			// Not a room we belong to: the buttons stay disabled.
		}
	}

	private async resolveName(userId: string): Promise<void> {
		try {
			const profile = await firstValueFrom(
				this.http.get<PeerProfile>(`${environment.apiUrl}/users/${encodeURIComponent(userId)}`),
			);
			if (this.targetId() === userId) {
				this.resolvedName.set(profile.first_name || profile.name || profile.username || null);
			}
		} catch {
			this.resolvedName.set(null);
		}
	}
}
