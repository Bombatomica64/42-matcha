import { isPlatformBrowser } from "@angular/common";
import {
	Component,
	computed,
	DestroyRef,
	type ElementRef,
	effect,
	inject,
	PLATFORM_ID,
	signal,
	untracked,
	viewChild,
} from "@angular/core";
import { CallService } from "../../services/call.service";
import { TokenStore } from "../../services/token-store";

/**
 * Global call UI: the incoming-call dialog and the in-call view.
 * Drop `<app-call-overlay />` once in the app shell; it connects the call socket when the user
 * is signed in and works from any page.
 */
@Component({
	selector: "app-call-overlay",
	template: `
		<dialog
			#incomingDialog
			class="incoming"
			aria-labelledby="incoming-call-title"
			(cancel)="$event.preventDefault(); calls.decline()"
		>
			@if (calls.phase() === "incoming") {
				<p class="incoming__kind">Incoming {{ calls.kind() }} call</p>
				<h2 id="incoming-call-title" class="incoming__name">{{ peerName() }}</h2>
				<div class="incoming__actions">
					<button type="button" class="btn btn--danger" (click)="calls.decline()">Decline</button>
					<button type="button" class="btn btn--accept" (click)="calls.accept()" autofocus>
						Accept
					</button>
				</div>
			}
		</dialog>

		@if (inCall()) {
			<section class="call" [class.call--audio]="calls.kind() === 'audio'" aria-live="polite">
				<video #remoteVideo class="call__remote" autoplay playsinline></video>

				@if (calls.kind() === "audio" || !calls.remoteStream()) {
					<div class="call__avatar" aria-hidden="true">{{ initial() }}</div>
				}

				@if (calls.kind() === "video") {
					<video
						#localVideo
						class="call__local"
						[class.call__local--off]="calls.cameraOff()"
						autoplay
						playsinline
						muted
					></video>
				}

				<header class="call__status">
					<strong>{{ peerName() }}</strong>
					<span>{{ statusText() }}</span>
				</header>

				<div class="call__controls">
					<button
						type="button"
						class="btn btn--round"
						[attr.aria-pressed]="calls.micMuted()"
						(click)="calls.toggleMute()"
					>
						{{ calls.micMuted() ? "Unmute" : "Mute" }}
					</button>
					@if (calls.kind() === "video") {
						<button
							type="button"
							class="btn btn--round"
							[attr.aria-pressed]="calls.cameraOff()"
							(click)="calls.toggleCamera()"
						>
							{{ calls.cameraOff() ? "Camera on" : "Camera off" }}
						</button>
					}
					<button type="button" class="btn btn--round btn--danger" (click)="calls.hangup()">
						Hang up
					</button>
				</div>
			</section>
		}

		@if (calls.notice(); as notice) {
			<p class="notice" role="status">{{ notice }}</p>
		}
	`,
	styles: `
		:host {
			--call-bg: var(--overlay-bg);
			--call-fg: var(--overlay-fg);
			--call-border: var(--overlay-border);
			--call-focus: var(--overlay-focus);
			--call-media: var(--overlay-media);
			--call-accent: var(--color-accent);
			--call-on-accent: var(--color-on-accent);
			--call-danger: var(--color-danger);
			--call-on-danger: var(--color-on-danger);
			--call-accept: var(--color-success);
			--call-radius: var(--radius-lg);
			font-family: inherit;
		}

		.btn {
			border: 0;
			border-radius: 999px;
			padding: 0.6rem 1.25rem;
			font: inherit;
			font-weight: 700;
			cursor: pointer;
			color: var(--call-fg);
			background: color-mix(in srgb, var(--call-fg) 18%, transparent);
			transition: filter 0.15s ease, transform 0.15s ease;
		}
		.btn:hover { filter: brightness(1.1); }
		.btn:active { transform: scale(0.97); }
		.btn:focus-visible { outline: 3px solid var(--call-focus); outline-offset: 2px; }
		.btn[aria-pressed="true"] { background: var(--call-fg); color: var(--call-bg); }
		.btn--danger { background: var(--call-danger); color: var(--call-on-danger); }
		.btn--accept { background: var(--call-accept); color: var(--call-on-accent); }

		.incoming {
			border: 1px solid var(--call-border);
			border-radius: var(--call-radius);
			padding: 1.5rem 2rem;
			min-width: min(22rem, 90vw);
			text-align: center;
			color: var(--call-fg);
			background: var(--call-bg);
			box-shadow: 0 1.5rem 3rem rgb(0 0 0 / 0.4);
		}
		.incoming::backdrop { background: var(--overlay-scrim); backdrop-filter: blur(2px); }
		.incoming__kind { margin: 0; opacity: 0.75; text-transform: capitalize; }
		.incoming__name { margin: 0.25rem 0 1.25rem; font-family: var(--font-display); font-size: 1.5rem; }
		.incoming__actions { display: flex; gap: 0.75rem; justify-content: center; }
		.incoming[open] .incoming__name { animation: pulse 1.4s ease-in-out infinite; }

		.call {
			position: fixed;
			inset: auto 1rem 1rem auto;
			z-index: 1000;
			width: min(34rem, calc(100vw - 2rem));
			aspect-ratio: 16 / 10;
			border-radius: var(--call-radius);
			overflow: hidden;
			color: var(--call-fg);
			background: var(--call-bg);
			box-shadow: 0 1.5rem 3rem rgb(0 0 0 / 0.45);
		}
		.call--audio { aspect-ratio: auto; height: 15rem; }
		.call__remote { width: 100%; height: 100%; object-fit: cover; background: var(--call-media); }
		.call--audio .call__remote { position: absolute; width: 1px; height: 1px; opacity: 0; }
		.call__avatar {
			position: absolute;
			inset: 0;
			margin: auto;
			width: 6rem;
			height: 6rem;
			display: grid;
			place-items: center;
			border-radius: 50%;
			font-family: var(--font-display);
			font-size: 2.5rem;
			font-weight: 700;
			background: var(--call-accent);
			color: var(--call-on-accent);
		}
		.call__local {
			position: absolute;
			right: 0.75rem;
			top: 0.75rem;
			width: 28%;
			aspect-ratio: 4 / 3;
			object-fit: cover;
			border-radius: calc(var(--call-radius) / 2);
			border: 2px solid color-mix(in srgb, var(--call-fg) 40%, transparent);
			transform: scaleX(-1);
			background: var(--call-media);
		}
		.call__local--off { opacity: 0.25; }
		.call__status {
			position: absolute;
			left: 1rem;
			top: 0.75rem;
			display: flex;
			flex-direction: column;
			text-shadow: 0 1px 3px rgb(0 0 0 / 0.6);
		}
		.call__status span { font-size: 0.85rem; opacity: 0.85; font-variant-numeric: tabular-nums; }
		.call__controls {
			position: absolute;
			inset: auto 0 0.9rem 0;
			display: flex;
			justify-content: center;
			gap: 0.5rem;
			flex-wrap: wrap;
		}

		.notice {
			position: fixed;
			left: 50%;
			bottom: 1.5rem;
			translate: -50% 0;
			z-index: 1001;
			margin: 0;
			max-width: min(32rem, 90vw);
			padding: 0.75rem 1.25rem;
			border-radius: 0.75rem;
			color: var(--call-fg);
			background: var(--call-bg);
			box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 0.35);
		}

		@keyframes pulse { 50% { opacity: 0.6; } }
		@media (prefers-reduced-motion: reduce) {
			.incoming[open] .incoming__name { animation: none; }
		}
	`,
})
export class CallOverlay {
	protected readonly calls = inject(CallService);
	private readonly tokenStore = inject(TokenStore);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	private readonly incomingDialog = viewChild<ElementRef<HTMLDialogElement>>("incomingDialog");
	private readonly remoteVideo = viewChild<ElementRef<HTMLVideoElement>>("remoteVideo");
	private readonly localVideo = viewChild<ElementRef<HTMLVideoElement>>("localVideo");
	private readonly now = signal(Date.now());

	protected readonly inCall = computed(() => {
		const phase = this.calls.phase();
		return phase === "outgoing" || phase === "connecting" || phase === "active";
	});
	protected readonly peerName = computed(() => this.calls.peer()?.name ?? "Unknown");
	protected readonly initial = computed(() => this.peerName().charAt(0).toUpperCase());
	protected readonly statusText = computed(() => {
		switch (this.calls.phase()) {
			case "outgoing":
				return "Ringing…";
			case "connecting":
				return "Connecting…";
			case "active": {
				const start = this.calls.startedAt() ?? this.now();
				const secs = Math.max(0, Math.floor((this.now() - start) / 1000));
				const mm = String(Math.floor(secs / 60)).padStart(2, "0");
				const ss = String(secs % 60).padStart(2, "0");
				return `${mm}:${ss}`;
			}
			default:
				return "";
		}
	});

	constructor() {
		if (!this.isBrowser) return;

		// Connect while signed in; drop the call and the socket on sign-out.
		effect(() => {
			const signedIn = this.tokenStore.isLoggedIn();
			untracked(() => (signedIn ? this.calls.connect() : this.calls.disconnect()));
		});

		effect(() => {
			const dialog = this.incomingDialog()?.nativeElement;
			if (!dialog) return;
			const ringing = this.calls.phase() === "incoming";
			if (ringing && !dialog.open) dialog.showModal();
			if (!ringing && dialog.open) dialog.close();
		});

		effect(() => {
			const el = this.remoteVideo()?.nativeElement;
			if (el) el.srcObject = this.calls.remoteStream();
		});
		effect(() => {
			const el = this.localVideo()?.nativeElement;
			if (el) el.srcObject = this.calls.localStream();
		});

		const tick = setInterval(() => {
			if (this.calls.phase() === "active") this.now.set(Date.now());
		}, 1000);
		// Leaving the page must free the camera and tell the peer.
		const onPageHide = () => this.calls.hangup();
		window.addEventListener("pagehide", onPageHide);
		inject(DestroyRef).onDestroy(() => {
			clearInterval(tick);
			window.removeEventListener("pagehide", onPageHide);
			this.calls.disconnect();
		});
	}
}
