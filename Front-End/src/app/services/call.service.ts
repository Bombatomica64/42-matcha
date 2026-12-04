import { isPlatformBrowser } from "@angular/common";
import { HttpClient } from "@angular/common/http";
import { Injectable, inject, PLATFORM_ID, signal } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { io, type Socket } from "socket.io-client";
import { environment } from "../../environments/environment";
import { TokenStore } from "./token-store";

/**
 * 1:1 audio/video calls (bonus). Media flows peer-to-peer over WebRTC; the API's /calls
 * Socket.IO namespace only relays signalling between two connected users.
 */

export type CallKind = "audio" | "video";
export type CallPhase = "idle" | "outgoing" | "incoming" | "connecting" | "active";
export type CallEndReason =
	| "declined"
	| "timeout"
	| "hangup"
	| "disconnected"
	| "answered_elsewhere";

export interface CallPeer {
	id: string;
	name: string;
}

interface CallParty {
	id: string;
	username: string;
	first_name: string;
}

interface IceCandidatePayload {
	candidate: string;
	sdpMid: string | null;
	sdpMLineIndex: number | null;
	usernameFragment?: string | null;
}

type CallAck =
	| { ok: true; callId?: string }
	| { ok: false; error: string; message: string };

interface ServerToClientEvents {
	"call:incoming": (p: { callId: string; kind: CallKind; from: CallParty }) => void;
	"call:accepted": (p: { callId: string }) => void;
	"call:ended": (p: { callId: string; reason: CallEndReason }) => void;
	"call:offer": (p: { callId: string; sdp: string }) => void;
	"call:answer": (p: { callId: string; sdp: string }) => void;
	"call:ice": (p: { callId: string; candidate: IceCandidatePayload }) => void;
	"call:error": (p: { error: string; message: string }) => void;
}

interface ClientToServerEvents {
	"call:invite": (p: { to: string; kind: CallKind }, ack: (r: CallAck) => void) => void;
	"call:accept": (p: { callId: string }, ack: (r: CallAck) => void) => void;
	"call:decline": (p: { callId: string }) => void;
	"call:hangup": (p: { callId: string }) => void;
	"call:offer": (p: { callId: string; sdp: string }) => void;
	"call:answer": (p: { callId: string; sdp: string }) => void;
	"call:ice": (p: { callId: string; candidate: IceCandidatePayload }) => void;
}

type CallSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const DEFAULT_ICE: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
const ACK_TIMEOUT_MS = 8000;

const END_MESSAGES: Record<CallEndReason, string> = {
	declined: "Call declined.",
	timeout: "No answer.",
	hangup: "Call ended.",
	disconnected: "The other side disconnected.",
	answered_elsewhere: "Answered on another device.",
};

const ERROR_MESSAGES: Record<string, string> = {
	NOT_CONNECTED: "You can only call people you are connected with.",
	BUSY: "This person is already in a call.",
	UNAVAILABLE: "This person is not online right now.",
};

/** Turns a getUserMedia failure into something a user can act on. */
export function describeMediaError(err: unknown, kind: CallKind): string {
	const devices = kind === "video" ? "camera and microphone" : "microphone";
	const name = err instanceof DOMException ? err.name : "";
	switch (name) {
		case "NotAllowedError":
		case "PermissionDeniedError":
			return `Permission to use your ${devices} was denied. Allow it in your browser's site settings, then try again.`;
		case "NotFoundError":
		case "OverconstrainedError":
			return `No ${devices} found on this device.`;
		case "NotReadableError":
		case "AbortError":
			return `Your ${devices} is in use by another application.`;
		case "SecurityError":
			return "Calls need a secure (HTTPS) connection.";
		default:
			return `Could not access your ${devices}.`;
	}
}

@Injectable({ providedIn: "root" })
export class CallService {
	private readonly http = inject(HttpClient);
	private readonly tokenStore = inject(TokenStore);
	private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

	private socket: CallSocket | null = null;
	private pc: RTCPeerConnection | null = null;
	private pendingIce: IceCandidatePayload[] = [];
	private iceServers: RTCIceServer[] | null = null;
	private noticeTimer: ReturnType<typeof setTimeout> | null = null;

	readonly phase = signal<CallPhase>("idle");
	readonly kind = signal<CallKind>("audio");
	readonly peer = signal<CallPeer | null>(null);
	readonly callId = signal<string | null>(null);
	readonly localStream = signal<MediaStream | null>(null);
	readonly remoteStream = signal<MediaStream | null>(null);
	readonly micMuted = signal(false);
	readonly cameraOff = signal(false);
	readonly startedAt = signal<number | null>(null);
	/** Short user-facing message (errors, "call ended"); clears itself. */
	readonly notice = signal<string | null>(null);

	get supported(): boolean {
		return (
			this.isBrowser &&
			typeof RTCPeerConnection !== "undefined" &&
			!!navigator.mediaDevices?.getUserMedia
		);
	}

	/** Open the signalling socket (idempotent). Called by <app-call-overlay> once logged in. */
	connect(): void {
		if (!this.isBrowser || this.socket) return;
		const token = this.tokenStore.getAccessToken();
		if (!token) return;
		const socket: CallSocket = io(`${environment.socketUrl}/calls`, {
			auth: { token },
			withCredentials: true,
			transports: ["websocket", "polling"],
			reconnectionAttempts: 5,
		});
		socket.on("call:incoming", (p) => this.onIncoming(p));
		socket.on("call:accepted", (p) => void this.onAccepted(p.callId));
		socket.on("call:offer", (p) => void this.onOffer(p.callId, p.sdp));
		socket.on("call:answer", (p) => void this.onAnswer(p.callId, p.sdp));
		socket.on("call:ice", (p) => void this.onRemoteIce(p.callId, p.candidate));
		socket.on("call:ended", (p) => this.onEnded(p.callId, p.reason));
		socket.on("call:error", (p) => this.showNotice(p.message));
		socket.on("disconnect", () => {
			if (this.phase() !== "idle") this.reset("The connection to the server was lost.");
		});
		this.socket = socket;
	}

	/** Close the socket and release every device (logout, overlay destroyed). */
	disconnect(): void {
		this.hangup();
		this.socket?.disconnect();
		this.socket = null;
	}

	async startCall(peer: CallPeer, kind: CallKind): Promise<void> {
		if (this.phase() !== "idle") {
			this.showNotice("You are already in a call.");
			return;
		}
		if (!this.supported) {
			this.showNotice("Your browser does not support calls.");
			return;
		}
		this.connect();
		const socket = this.socket;
		if (!socket) {
			this.showNotice("You need to be signed in to call.");
			return;
		}
		this.kind.set(kind);
		this.peer.set(peer);
		this.phase.set("outgoing");
		if (!(await this.acquireMedia(kind))) return;

		try {
			const ack = await socket
				.timeout(ACK_TIMEOUT_MS)
				.emitWithAck("call:invite", { to: peer.id, kind });
			if (!ack.ok) {
				this.reset(ERROR_MESSAGES[ack.error] ?? ack.message);
				return;
			}
			// The user may have cancelled while the invite was in flight.
			if (this.phase() !== "outgoing" || !ack.callId) {
				if (ack.callId) socket.emit("call:hangup", { callId: ack.callId });
				return;
			}
			this.callId.set(ack.callId);
		} catch {
			this.reset("The server did not answer. Try again.");
		}
	}

	async accept(): Promise<void> {
		const callId = this.callId();
		const socket = this.socket;
		if (this.phase() !== "incoming" || !callId || !socket) return;
		this.phase.set("connecting");
		if (!(await this.acquireMedia(this.kind()))) {
			socket.emit("call:decline", { callId });
			return;
		}
		try {
			await this.createPeerConnection();
			const ack = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck("call:accept", { callId });
			if (!ack.ok) this.reset(ERROR_MESSAGES[ack.error] ?? ack.message);
			// The caller now sends the offer (onOffer).
		} catch {
			this.reset("Could not join the call.");
		}
	}

	decline(): void {
		const callId = this.callId();
		if (this.phase() === "incoming" && callId) this.socket?.emit("call:decline", { callId });
		this.reset(null);
	}

	hangup(): void {
		const callId = this.callId();
		if (callId && this.phase() !== "idle") this.socket?.emit("call:hangup", { callId });
		this.reset(null);
	}

	toggleMute(): void {
		const muted = !this.micMuted();
		for (const t of this.localStream()?.getAudioTracks() ?? []) t.enabled = !muted;
		this.micMuted.set(muted);
	}

	toggleCamera(): void {
		const off = !this.cameraOff();
		for (const t of this.localStream()?.getVideoTracks() ?? []) t.enabled = !off;
		this.cameraOff.set(off);
	}

	// --- signalling handlers ---

	private onIncoming(p: { callId: string; kind: CallKind; from: CallParty }): void {
		// The server refuses calls to busy users, but another tab of ours may have started one.
		if (this.phase() !== "idle") {
			this.socket?.emit("call:decline", { callId: p.callId });
			return;
		}
		this.callId.set(p.callId);
		this.kind.set(p.kind);
		this.peer.set({ id: p.from.id, name: p.from.first_name || p.from.username });
		this.phase.set("incoming");
	}

	private async onAccepted(callId: string): Promise<void> {
		if (callId !== this.callId() || this.phase() !== "outgoing") return;
		this.phase.set("connecting");
		try {
			const pc = await this.createPeerConnection();
			const offer = await pc.createOffer();
			await pc.setLocalDescription(offer);
			this.socket?.emit("call:offer", { callId, sdp: offer.sdp ?? "" });
		} catch {
			this.hangupWith("Could not start the call.");
		}
	}

	private async onOffer(callId: string, sdp: string): Promise<void> {
		const pc = this.pc;
		if (callId !== this.callId() || !pc) return;
		try {
			await pc.setRemoteDescription({ type: "offer", sdp });
			await this.flushIce();
			const answer = await pc.createAnswer();
			await pc.setLocalDescription(answer);
			this.socket?.emit("call:answer", { callId, sdp: answer.sdp ?? "" });
		} catch {
			this.hangupWith("Could not connect the call.");
		}
	}

	private async onAnswer(callId: string, sdp: string): Promise<void> {
		const pc = this.pc;
		if (callId !== this.callId() || !pc) return;
		try {
			await pc.setRemoteDescription({ type: "answer", sdp });
			await this.flushIce();
		} catch {
			this.hangupWith("Could not connect the call.");
		}
	}

	private async onRemoteIce(callId: string, candidate: IceCandidatePayload): Promise<void> {
		if (callId !== this.callId()) return;
		if (!this.pc?.remoteDescription) {
			this.pendingIce.push(candidate);
			return;
		}
		await this.pc.addIceCandidate(candidate).catch(() => undefined);
	}

	private onEnded(callId: string, reason: CallEndReason): void {
		if (callId !== this.callId()) return;
		this.reset(END_MESSAGES[reason]);
	}

	// --- helpers ---

	private async acquireMedia(kind: CallKind): Promise<boolean> {
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: true,
				video: kind === "video" ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
			});
			// The call may have been cancelled while the permission prompt was open.
			if (this.phase() === "idle") {
				for (const t of stream.getTracks()) t.stop();
				return false;
			}
			this.localStream.set(stream);
			return true;
		} catch (err) {
			this.reset(describeMediaError(err, kind));
			return false;
		}
	}

	private async loadIceServers(): Promise<RTCIceServer[]> {
		if (this.iceServers) return this.iceServers;
		try {
			const res = await firstValueFrom(
				this.http.get<{ iceServers: RTCIceServer[] }>(`${environment.apiUrl}/calls/ice-servers`),
			);
			this.iceServers = res.iceServers?.length ? res.iceServers : DEFAULT_ICE;
		} catch {
			this.iceServers = DEFAULT_ICE;
		}
		return this.iceServers;
	}

	private async createPeerConnection(): Promise<RTCPeerConnection> {
		const iceServers = await this.loadIceServers();
		const pc = new RTCPeerConnection({ iceServers });
		this.pc = pc;
		for (const track of this.localStream()?.getTracks() ?? []) {
			pc.addTrack(track, this.localStream() as MediaStream);
		}
		pc.onicecandidate = (ev) => {
			const callId = this.callId();
			if (!ev.candidate || !callId) return;
			const c = ev.candidate.toJSON();
			this.socket?.emit("call:ice", {
				callId,
				candidate: {
					candidate: c.candidate ?? "",
					sdpMid: c.sdpMid ?? null,
					sdpMLineIndex: c.sdpMLineIndex ?? null,
					usernameFragment: c.usernameFragment ?? null,
				},
			});
		};
		pc.ontrack = (ev) => {
			const stream = ev.streams[0] ?? new MediaStream([ev.track]);
			this.remoteStream.set(stream);
		};
		pc.onconnectionstatechange = () => {
			if (this.pc !== pc) return;
			if (pc.connectionState === "connected" && this.phase() !== "active") {
				this.phase.set("active");
				this.startedAt.set(Date.now());
			} else if (pc.connectionState === "failed") {
				this.hangupWith(
					"The connection failed. Your network may block peer-to-peer calls (a TURN server is needed).",
				);
			}
		};
		return pc;
	}

	private async flushIce(): Promise<void> {
		const queued = this.pendingIce.splice(0);
		for (const c of queued) await this.pc?.addIceCandidate(c).catch(() => undefined);
	}

	private hangupWith(message: string): void {
		const callId = this.callId();
		if (callId) this.socket?.emit("call:hangup", { callId });
		this.reset(message);
	}

	/** Release devices and the peer connection, and go back to idle. */
	private reset(message: string | null): void {
		if (this.pc) {
			this.pc.onicecandidate = null;
			this.pc.ontrack = null;
			this.pc.onconnectionstatechange = null;
			this.pc.close();
			this.pc = null;
		}
		for (const t of this.localStream()?.getTracks() ?? []) t.stop();
		this.pendingIce = [];
		this.localStream.set(null);
		this.remoteStream.set(null);
		this.callId.set(null);
		this.peer.set(null);
		this.micMuted.set(false);
		this.cameraOff.set(false);
		this.startedAt.set(null);
		this.phase.set("idle");
		if (message) this.showNotice(message);
	}

	private showNotice(message: string): void {
		this.notice.set(message);
		if (this.noticeTimer) clearTimeout(this.noticeTimer);
		this.noticeTimer = setTimeout(() => this.notice.set(null), 5000);
	}
}
