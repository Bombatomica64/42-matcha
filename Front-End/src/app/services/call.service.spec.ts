import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { PLATFORM_ID } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import { createdSockets, type FakeSocket, resetFakeSockets } from "../testing/fake-socket";
import { expectRequest, fail, makeJwt, respond } from "../testing/http";
import { CallService, describeMediaError } from "./call.service";
import { TokenStore } from "./token-store";

vi.mock("socket.io-client", async () => {
	const { fakeIo } = await import("../testing/fake-socket");
	return { io: fakeIo };
});

// --- hand-written fakes for the browser's WebRTC and media APIs ---

class FakeTrack {
	enabled = true;
	stopped = false;
	constructor(readonly kind: "audio" | "video") {}
	stop(): void {
		this.stopped = true;
	}
}

class FakeStream {
	readonly tracks: FakeTrack[];
	constructor(tracks: FakeTrack[] = []) {
		this.tracks = tracks;
	}
	getTracks(): FakeTrack[] {
		return this.tracks;
	}
	getAudioTracks(): FakeTrack[] {
		return this.tracks.filter((t) => t.kind === "audio");
	}
	getVideoTracks(): FakeTrack[] {
		return this.tracks.filter((t) => t.kind === "video");
	}
}

interface Description {
	type: string;
	sdp?: string;
}

class FakePC {
	static instances: FakePC[] = [];
	static failNext: Partial<Record<"createOffer" | "createAnswer" | "setRemoteDescription", boolean>> = {};

	remoteDescription: Description | null = null;
	localDescription: Description | null = null;
	connectionState = "new";
	closed = false;
	readonly addedTracks: FakeTrack[] = [];
	readonly addedCandidates: unknown[] = [];
	rejectCandidates = false;
	onicecandidate: ((ev: { candidate: unknown }) => void) | null = null;
	ontrack: ((ev: { streams: unknown[]; track: unknown }) => void) | null = null;
	onconnectionstatechange: (() => void) | null = null;

	constructor(readonly config: { iceServers: unknown[] }) {
		FakePC.instances.push(this);
	}

	addTrack(track: FakeTrack): void {
		this.addedTracks.push(track);
	}

	async createOffer(): Promise<Description> {
		if (FakePC.failNext.createOffer) throw new Error("offer failed");
		return { type: "offer", sdp: "offer-sdp" };
	}

	async createAnswer(): Promise<Description> {
		if (FakePC.failNext.createAnswer) throw new Error("answer failed");
		return { type: "answer", sdp: "answer-sdp" };
	}

	async setLocalDescription(d: Description): Promise<void> {
		this.localDescription = d;
	}

	async setRemoteDescription(d: Description): Promise<void> {
		if (FakePC.failNext.setRemoteDescription) throw new Error("bad sdp");
		this.remoteDescription = d;
	}

	async addIceCandidate(c: unknown): Promise<void> {
		if (this.rejectCandidates) throw new Error("bad candidate");
		this.addedCandidates.push(c);
	}

	close(): void {
		this.closed = true;
	}

	setState(state: string): void {
		this.connectionState = state;
		this.onconnectionstatechange?.();
	}
}

const pc = (): FakePC => FakePC.instances[FakePC.instances.length - 1];

const url = (path: string) => `${environment.apiUrl}${path}`;
const peer = { id: "ann", name: "Ann" };
const candidate = (n: number) => ({ candidate: `cand-${n}`, sdpMid: "0", sdpMLineIndex: 0 });

describe("describeMediaError", () => {
	const err = (name: string) => new DOMException("x", name);

	it("explains a denied permission and names the devices for the call kind", () => {
		expect(describeMediaError(err("NotAllowedError"), "video")).toMatch(/camera and microphone was denied/);
		expect(describeMediaError(err("PermissionDeniedError"), "audio")).toMatch(/your microphone was denied/);
	});

	it("explains a missing device", () => {
		expect(describeMediaError(err("NotFoundError"), "audio")).toBe("No microphone found on this device.");
		expect(describeMediaError(err("OverconstrainedError"), "video")).toBe(
			"No camera and microphone found on this device.",
		);
	});

	it("explains a busy device", () => {
		expect(describeMediaError(err("NotReadableError"), "audio")).toMatch(/in use by another application/);
		expect(describeMediaError(err("AbortError"), "audio")).toMatch(/in use by another application/);
	});

	it("explains an insecure context", () => {
		expect(describeMediaError(err("SecurityError"), "audio")).toMatch(/HTTPS/);
	});

	it("falls back to a generic message for anything else", () => {
		expect(describeMediaError(err("Whatever"), "audio")).toBe("Could not access your microphone.");
		expect(describeMediaError(new Error("x"), "video")).toBe("Could not access your camera and microphone.");
		expect(describeMediaError(undefined, "audio")).toBe("Could not access your microphone.");
	});
});

describe("CallService", () => {
	let svc: CallService;
	let http: HttpTestingController;
	let tokens: TokenStore;
	let getUserMedia: ReturnType<typeof vi.fn>;
	let streams: FakeStream[];

	const socket = (): FakeSocket => createdSockets[0];

	function configure(platform = "browser"): void {
		TestBed.resetTestingModule();
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(),
				provideHttpClientTesting(),
				{ provide: PLATFORM_ID, useValue: platform },
			],
		});
		svc = TestBed.inject(CallService);
		http = TestBed.inject(HttpTestingController);
		tokens = TestBed.inject(TokenStore);
	}

	beforeEach(() => {
		localStorage.clear();
		resetFakeSockets();
		FakePC.instances = [];
		FakePC.failNext = {};
		streams = [];
		getUserMedia = vi.fn(async (constraints: { video: unknown }) => {
			const tracks = [new FakeTrack("audio")];
			if (constraints.video) tracks.push(new FakeTrack("video"));
			const stream = new FakeStream(tracks);
			streams.push(stream);
			return stream;
		});
		vi.stubGlobal("RTCPeerConnection", FakePC);
		vi.stubGlobal("MediaStream", FakeStream);
		Object.defineProperty(navigator, "mediaDevices", {
			value: { getUserMedia },
			configurable: true,
		});
		configure();
		tokens.setToken(makeJwt({ userId: "me", username: "me", exp: 9_999_999_999 }));
		// The server accepts invites and accepts by default.
		resetResponder();
	});

	afterEach(() => {
		svc.disconnect();
		http.verify();
		vi.unstubAllGlobals();
		Reflect.deleteProperty(navigator, "mediaDevices");
		vi.useRealTimers();
	});

	function resetResponder(): void {
		svc.connect();
		socket().ackResponder = (event) =>
			event === "call:invite" ? { ok: true, callId: "c1" } : { ok: true };
	}

	async function answerIceServers(body: object = { iceServers: [{ urls: "turn:t.example" }] }) {
		await respond(http, "GET", url("/calls/ice-servers"), body);
	}

	/** Places an outgoing call and has the peer accept it, up to the offer being sent. */
	async function outgoingAccepted(kind: "audio" | "video" = "audio"): Promise<void> {
		await svc.startCall(peer, kind);
		socket().serverEmit("call:accepted", { callId: "c1" });
		await answerIceServers();
		await vi.waitFor(() => expect(socket().sent("call:offer")).toHaveLength(1), { interval: 1 });
	}

	/** Receives an incoming call and accepts it, up to the ack. */
	async function incomingAccepted(): Promise<void> {
		socket().serverEmit("call:incoming", {
			callId: "c9",
			kind: "audio",
			from: { id: "ann", username: "ann", first_name: "Ann" },
		});
		const accepted = svc.accept();
		await answerIceServers();
		await accepted;
	}

	describe("support and sign-in", () => {
		it("is unsupported without RTCPeerConnection, and refuses to call", async () => {
			vi.stubGlobal("RTCPeerConnection", undefined);
			expect(svc.supported).toBe(false);
			await svc.startCall(peer, "audio");
			expect(svc.notice()).toBe("Your browser does not support calls.");
			expect(svc.phase()).toBe("idle");
			expect(getUserMedia).not.toHaveBeenCalled();
		});

		it("is unsupported without getUserMedia", () => {
			Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
			expect(svc.supported).toBe(false);
		});

		it("is supported in a browser with both", () => {
			expect(svc.supported).toBe(true);
		});

		it("is unsupported on the server and never opens a socket", () => {
			resetFakeSockets();
			configure("server");
			tokens.setToken(makeJwt({ userId: "me", username: "me", exp: 9_999_999_999 }));
			expect(svc.supported).toBe(false);
			svc.connect();
			expect(createdSockets).toHaveLength(0);
		});

		it("asks the user to sign in rather than call anonymously", async () => {
			svc.disconnect();
			resetFakeSockets();
			tokens.clear();
			await svc.startCall(peer, "audio");
			expect(svc.notice()).toBe("You need to be signed in to call.");
			expect(svc.phase()).toBe("idle");
			expect(createdSockets).toHaveLength(0);
		});

		it("opens one /calls socket with the token, even when connect is called twice", () => {
			svc.connect();
			expect(createdSockets).toHaveLength(1);
			expect(socket().url).toBe(`${environment.socketUrl}/calls`);
			expect(socket().opts["auth"]).toEqual({ token: tokens.accessToken() });
		});

		it("disconnect closes the socket and a later connect opens a new one", () => {
			const first = socket();
			svc.disconnect();
			expect(first.disconnected).toBe(true);
			svc.connect();
			expect(createdSockets).toHaveLength(2);
		});
	});

	describe("placing a call", () => {
		it("asks for the microphone only on an audio call, and invites the peer", async () => {
			await svc.startCall(peer, "audio");
			expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
			expect(socket().sent("call:invite")).toEqual([[{ to: "ann", kind: "audio" }]]);
			expect(svc.phase()).toBe("outgoing");
			expect(svc.callId()).toBe("c1");
			expect(svc.peer()).toEqual(peer);
			expect(svc.kind()).toBe("audio");
			expect(svc.localStream()).toBe(streams[0] as unknown);
		});

		it("asks for the camera too on a video call", async () => {
			await svc.startCall(peer, "video");
			const constraints = getUserMedia.mock.calls[0][0];
			expect(constraints.audio).toBe(true);
			expect(constraints.video).toBeTruthy();
			expect(svc.kind()).toBe("video");
		});

		it("does not start a second call", async () => {
			await svc.startCall(peer, "audio");
			await svc.startCall({ id: "bob", name: "Bob" }, "audio");
			expect(svc.notice()).toBe("You are already in a call.");
			expect(svc.peer()).toEqual(peer);
			expect(socket().sent("call:invite")).toHaveLength(1);
		});

		it("tells the user when the microphone is denied, and sends no invite", async () => {
			getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
			await svc.startCall(peer, "video");
			expect(svc.notice()).toMatch(/Permission to use your camera and microphone was denied/);
			expect(svc.phase()).toBe("idle");
			expect(svc.peer()).toBeNull();
			expect(socket().sent("call:invite")).toHaveLength(0);
		});

		it("releases a stream that arrives after the call was cancelled", async () => {
			let release!: (s: FakeStream) => void;
			getUserMedia.mockImplementationOnce(() => new Promise((res) => (release = res)));
			const started = svc.startCall(peer, "audio");
			svc.hangup();
			const late = new FakeStream([new FakeTrack("audio")]);
			release(late);
			await started;
			expect(late.tracks.every((t) => t.stopped)).toBe(true);
			expect(svc.localStream()).toBeNull();
			expect(socket().sent("call:invite")).toHaveLength(0);
		});

		it("shows the friendly text for a refused invite and stops the microphone", async () => {
			socket().ackResponder = () => ({ ok: false, error: "BUSY", message: "raw" });
			await svc.startCall(peer, "audio");
			expect(svc.notice()).toBe("This person is already in a call.");
			expect(svc.phase()).toBe("idle");
			expect(streams[0].tracks.every((t) => t.stopped)).toBe(true);
		});

		it.each([
			["NOT_CONNECTED", "You can only call people you are connected with."],
			["UNAVAILABLE", "This person is not online right now."],
			["SOMETHING_NEW", "server says so"],
		])("maps the refusal %s", async (error, text) => {
			socket().ackResponder = () => ({ ok: false, error, message: "server says so" });
			await svc.startCall(peer, "audio");
			expect(svc.notice()).toBe(text);
		});

		it("gives up with a message when the server never answers the invite", async () => {
			socket().ackResponder = () => {
				throw new Error("operation has timed out");
			};
			await svc.startCall(peer, "audio");
			expect(svc.notice()).toBe("The server did not answer. Try again.");
			expect(svc.phase()).toBe("idle");
			expect(streams[0].tracks.every((t) => t.stopped)).toBe(true);
		});

		it("hangs up the call the server created if the user cancelled while the invite was in flight", async () => {
			let answer!: (v: unknown) => void;
			socket().ackResponder = () => new Promise((res) => (answer = res));
			const started = svc.startCall(peer, "audio");
			await vi.waitFor(() => expect(socket().sent("call:invite")).toHaveLength(1), { interval: 1 });
			svc.hangup();
			answer({ ok: true, callId: "late" });
			await started;
			expect(socket().sent("call:hangup")).toEqual([[{ callId: "late" }]]);
			expect(svc.phase()).toBe("idle");
			expect(svc.callId()).toBeNull();
		});
	});

	describe("the caller's side of the handshake", () => {
		it("creates the peer connection with the server's ICE servers, adds the tracks and sends an offer", async () => {
			await outgoingAccepted("video");
			expect(svc.phase()).toBe("connecting");
			expect(pc().config.iceServers).toEqual([{ urls: "turn:t.example" }]);
			expect(pc().addedTracks).toHaveLength(2);
			expect(socket().sent("call:offer")).toEqual([[{ callId: "c1", sdp: "offer-sdp" }]]);
			expect(pc().localDescription?.type).toBe("offer");
		});

		it("falls back to a public STUN server when the server has none", async () => {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:accepted", { callId: "c1" });
			await answerIceServers({ iceServers: [] });
			await vi.waitFor(() => expect(FakePC.instances).toHaveLength(1), { interval: 1 });
			expect(pc().config.iceServers).toEqual([{ urls: "stun:stun.l.google.com:19302" }]);
		});

		it("falls back to a public STUN server when the ICE request fails", async () => {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:accepted", { callId: "c1" });
			await fail(http, "GET", url("/calls/ice-servers"), 500);
			await vi.waitFor(() => expect(FakePC.instances).toHaveLength(1), { interval: 1 });
			expect(pc().config.iceServers).toEqual([{ urls: "stun:stun.l.google.com:19302" }]);
		});

		it("asks for ICE servers once and reuses them for the next call", async () => {
			await outgoingAccepted();
			svc.hangup();
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:accepted", { callId: "c1" });
			await vi.waitFor(() => expect(FakePC.instances).toHaveLength(2), { interval: 1 });
			http.expectNone(url("/calls/ice-servers"));
			expect(pc().config.iceServers).toEqual([{ urls: "turn:t.example" }]);
		});

		it("ignores an acceptance for another call", async () => {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:accepted", { callId: "other" });
			await Promise.resolve();
			expect(svc.phase()).toBe("outgoing");
			expect(FakePC.instances).toHaveLength(0);
		});

		it("ends the call when the offer cannot be created", async () => {
			FakePC.failNext.createOffer = true;
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:accepted", { callId: "c1" });
			await answerIceServers();
			await vi.waitFor(() => expect(svc.phase()).toBe("idle"), { interval: 1 });
			expect(svc.notice()).toBe("Could not start the call.");
			expect(socket().sent("call:hangup")).toEqual([[{ callId: "c1" }]]);
			expect(pc().closed).toBe(true);
		});

		it("applies the answer to the peer connection", async () => {
			await outgoingAccepted();
			socket().serverEmit("call:answer", { callId: "c1", sdp: "remote-answer" });
			await vi.waitFor(() => expect(pc().remoteDescription).not.toBeNull(), { interval: 1 });
			expect(pc().remoteDescription).toEqual({ type: "answer", sdp: "remote-answer" });
		});

		it("ends the call when the answer is unusable", async () => {
			await outgoingAccepted();
			FakePC.failNext.setRemoteDescription = true;
			socket().serverEmit("call:answer", { callId: "c1", sdp: "garbage" });
			await vi.waitFor(() => expect(svc.phase()).toBe("idle"), { interval: 1 });
			expect(svc.notice()).toBe("Could not connect the call.");
			expect(socket().sent("call:hangup")).toEqual([[{ callId: "c1" }]]);
		});

		it("ignores an answer for another call", async () => {
			await outgoingAccepted();
			socket().serverEmit("call:answer", { callId: "other", sdp: "x" });
			await Promise.resolve();
			expect(pc().remoteDescription).toBeNull();
		});
	});

	describe("the callee's side of the handshake", () => {
		const incoming = (over: Record<string, unknown> = {}) => ({
			callId: "c9",
			kind: "video",
			from: { id: "ann", username: "ann_u", first_name: "Ann" },
			...over,
		});

		it("rings with the caller's first name and the call kind", () => {
			socket().serverEmit("call:incoming", incoming());
			expect(svc.phase()).toBe("incoming");
			expect(svc.callId()).toBe("c9");
			expect(svc.kind()).toBe("video");
			expect(svc.peer()).toEqual({ id: "ann", name: "Ann" });
		});

		it("falls back to the username when the caller has no first name", () => {
			socket().serverEmit("call:incoming", incoming({ from: { id: "a", username: "ann_u", first_name: "" } }));
			expect(svc.peer()?.name).toBe("ann_u");
		});

		it("declines a second incoming call when already busy", async () => {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:incoming", incoming({ callId: "c2" }));
			expect(socket().sent("call:decline")).toEqual([[{ callId: "c2" }]]);
			expect(svc.callId()).toBe("c1");
			expect(svc.phase()).toBe("outgoing");
		});

		it("accepting opens the microphone, builds the connection first, then acks", async () => {
			socket().serverEmit("call:incoming", incoming({ kind: "audio" }));
			const accepted = svc.accept();
			expect(svc.phase()).toBe("connecting");
			await answerIceServers();
			await accepted;
			expect(socket().sent("call:accept")).toEqual([[{ callId: "c9" }]]);
			expect(pc().addedTracks).toHaveLength(1);
			expect(svc.phase()).toBe("connecting");
		});

		it("answers the caller's offer, then flushes ICE that arrived early", async () => {
			await incomingAccepted();
			socket().serverEmit("call:ice", { callId: "c9", candidate: candidate(1) });
			await Promise.resolve();
			expect(pc().addedCandidates).toEqual([]);
			socket().serverEmit("call:offer", { callId: "c9", sdp: "remote-offer" });
			await vi.waitFor(() => expect(socket().sent("call:answer")).toHaveLength(1), { interval: 1 });
			expect(pc().remoteDescription).toEqual({ type: "offer", sdp: "remote-offer" });
			expect(pc().localDescription?.type).toBe("answer");
			expect(socket().sent("call:answer")).toEqual([[{ callId: "c9", sdp: "answer-sdp" }]]);
			expect(pc().addedCandidates).toEqual([candidate(1)]);
		});

		it("ends the call when the offer cannot be answered", async () => {
			await incomingAccepted();
			FakePC.failNext.createAnswer = true;
			socket().serverEmit("call:offer", { callId: "c9", sdp: "remote-offer" });
			await vi.waitFor(() => expect(svc.phase()).toBe("idle"), { interval: 1 });
			expect(svc.notice()).toBe("Could not connect the call.");
			expect(socket().sent("call:hangup")).toEqual([[{ callId: "c9" }]]);
		});

		it("ignores an offer for another call, or before a connection exists", async () => {
			socket().serverEmit("call:offer", { callId: "c9", sdp: "x" });
			socket().serverEmit("call:incoming", incoming());
			socket().serverEmit("call:offer", { callId: "c9", sdp: "x" });
			await Promise.resolve();
			expect(socket().sent("call:answer")).toHaveLength(0);
			expect(FakePC.instances).toHaveLength(0);
		});

		it("declines, with the microphone's error shown, when media cannot be opened", async () => {
			getUserMedia.mockRejectedValueOnce(new DOMException("none", "NotFoundError"));
			socket().serverEmit("call:incoming", incoming({ kind: "audio" }));
			await svc.accept();
			expect(socket().sent("call:decline")).toEqual([[{ callId: "c9" }]]);
			expect(socket().sent("call:accept")).toHaveLength(0);
			expect(svc.notice()).toBe("No microphone found on this device.");
			expect(svc.phase()).toBe("idle");
		});

		it("shows the refusal when the server will not let us join", async () => {
			socket().ackResponder = () => ({ ok: false, error: "UNAVAILABLE", message: "x" });
			await incomingAccepted();
			expect(svc.notice()).toBe("This person is not online right now.");
			expect(svc.phase()).toBe("idle");
			expect(pc().closed).toBe(true);
		});

		it("gives up when the accept is never acknowledged", async () => {
			socket().ackResponder = () => {
				throw new Error("operation has timed out");
			};
			await incomingAccepted();
			expect(svc.notice()).toBe("Could not join the call.");
			expect(svc.phase()).toBe("idle");
		});

		it("does nothing when accept is pressed with no incoming call", async () => {
			await svc.accept();
			expect(getUserMedia).not.toHaveBeenCalled();
			expect(svc.phase()).toBe("idle");
		});

		it("declines an incoming call and goes back to idle", () => {
			socket().serverEmit("call:incoming", incoming());
			svc.decline();
			expect(socket().sent("call:decline")).toEqual([[{ callId: "c9" }]]);
			expect(svc.phase()).toBe("idle");
			expect(svc.peer()).toBeNull();
		});

		it("does not send a decline for a call that is not ringing", async () => {
			await svc.startCall(peer, "audio");
			svc.decline();
			expect(socket().sent("call:decline")).toHaveLength(0);
			expect(svc.phase()).toBe("idle");
		});
	});

	describe("ICE candidates", () => {
		it("queues remote candidates until the remote description is set, then adds them in order", async () => {
			await outgoingAccepted();
			socket().serverEmit("call:ice", { callId: "c1", candidate: candidate(1) });
			socket().serverEmit("call:ice", { callId: "c1", candidate: candidate(2) });
			await Promise.resolve();
			expect(pc().addedCandidates).toEqual([]);
			socket().serverEmit("call:answer", { callId: "c1", sdp: "a" });
			await vi.waitFor(() => expect(pc().addedCandidates).toHaveLength(2), { interval: 1 });
			expect(pc().addedCandidates).toEqual([candidate(1), candidate(2)]);
		});

		it("adds candidates straight away once the remote description is set", async () => {
			await outgoingAccepted();
			socket().serverEmit("call:answer", { callId: "c1", sdp: "a" });
			await vi.waitFor(() => expect(pc().remoteDescription).not.toBeNull(), { interval: 1 });
			socket().serverEmit("call:ice", { callId: "c1", candidate: candidate(3) });
			await vi.waitFor(() => expect(pc().addedCandidates).toEqual([candidate(3)]), { interval: 1 });
		});

		it("ignores candidates for another call", async () => {
			await outgoingAccepted();
			socket().serverEmit("call:answer", { callId: "c1", sdp: "a" });
			await vi.waitFor(() => expect(pc().remoteDescription).not.toBeNull(), { interval: 1 });
			socket().serverEmit("call:ice", { callId: "other", candidate: candidate(4) });
			await Promise.resolve();
			expect(pc().addedCandidates).toEqual([]);
		});

		it("survives candidates the browser rejects", async () => {
			await outgoingAccepted();
			socket().serverEmit("call:answer", { callId: "c1", sdp: "a" });
			await vi.waitFor(() => expect(pc().remoteDescription).not.toBeNull(), { interval: 1 });
			pc().rejectCandidates = true;
			socket().serverEmit("call:ice", { callId: "c1", candidate: candidate(5) });
			await Promise.resolve();
			expect(svc.phase()).toBe("connecting");
		});

		it("relays local candidates to the peer with the call id", async () => {
			await outgoingAccepted();
			pc().onicecandidate?.({
				candidate: {
					toJSON: () => ({ candidate: "local-1", sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "uf" }),
				},
			});
			expect(socket().sent("call:ice")).toEqual([
				[
					{
						callId: "c1",
						candidate: { candidate: "local-1", sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "uf" },
					},
				],
			]);
		});

		it("fills in missing candidate fields and ignores the end-of-candidates marker", async () => {
			await outgoingAccepted();
			pc().onicecandidate?.({ candidate: null });
			expect(socket().sent("call:ice")).toHaveLength(0);
			pc().onicecandidate?.({ candidate: { toJSON: () => ({}) } });
			expect(socket().sent("call:ice")).toEqual([
				[
					{
						callId: "c1",
						candidate: { candidate: "", sdpMid: null, sdpMLineIndex: null, usernameFragment: null },
					},
				],
			]);
		});

		it("drops queued candidates when the call ends", async () => {
			await outgoingAccepted();
			socket().serverEmit("call:ice", { callId: "c1", candidate: candidate(1) });
			await Promise.resolve();
			svc.hangup();
			await outgoingAccepted2();
			socket().serverEmit("call:answer", { callId: "c1", sdp: "a" });
			await vi.waitFor(() => expect(pc().remoteDescription).not.toBeNull(), { interval: 1 });
			expect(pc().addedCandidates).toEqual([]);
		});

		async function outgoingAccepted2(): Promise<void> {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:accepted", { callId: "c1" });
			await vi.waitFor(() => expect(FakePC.instances).toHaveLength(2), { interval: 1 });
		}
	});

	describe("media and connection state", () => {
		it("shows the remote stream from the track event", async () => {
			await outgoingAccepted();
			const remote = new FakeStream();
			pc().ontrack?.({ streams: [remote], track: {} });
			expect(svc.remoteStream()).toBe(remote as unknown);
		});

		it("wraps a lone track in a stream when the event carries none", async () => {
			await outgoingAccepted();
			const track = new FakeTrack("audio");
			pc().ontrack?.({ streams: [], track });
			expect((svc.remoteStream() as unknown as FakeStream).tracks).toEqual([track]);
		});

		it("becomes active, with a start time, once connected", async () => {
			await outgoingAccepted();
			const before = Date.now();
			pc().setState("connected");
			expect(svc.phase()).toBe("active");
			expect(svc.startedAt()).toBeGreaterThanOrEqual(before);
			pc().setState("connected");
			expect(svc.phase()).toBe("active");
		});

		it("does not become active for intermediate states", async () => {
			await outgoingAccepted();
			pc().setState("connecting");
			pc().setState("disconnected");
			expect(svc.phase()).toBe("connecting");
		});

		it("hangs up with an explanation when the connection fails", async () => {
			await outgoingAccepted();
			pc().setState("failed");
			expect(svc.phase()).toBe("idle");
			expect(svc.notice()).toMatch(/TURN server is needed/);
			expect(socket().sent("call:hangup")).toEqual([[{ callId: "c1" }]]);
		});

		it("mutes and unmutes the microphone track", async () => {
			await svc.startCall(peer, "video");
			const [audio, video] = streams[0].tracks;
			svc.toggleMute();
			expect(svc.micMuted()).toBe(true);
			expect(audio.enabled).toBe(false);
			expect(video.enabled).toBe(true);
			svc.toggleMute();
			expect(svc.micMuted()).toBe(false);
			expect(audio.enabled).toBe(true);
		});

		it("turns the camera off and on without touching the microphone", async () => {
			await svc.startCall(peer, "video");
			const [audio, video] = streams[0].tracks;
			svc.toggleCamera();
			expect(svc.cameraOff()).toBe(true);
			expect(video.enabled).toBe(false);
			expect(audio.enabled).toBe(true);
			svc.toggleCamera();
			expect(video.enabled).toBe(true);
		});

		it("toggles the flags even with no stream", () => {
			svc.toggleMute();
			svc.toggleCamera();
			expect(svc.micMuted()).toBe(true);
			expect(svc.cameraOff()).toBe(true);
		});
	});

	describe("ending a call", () => {
		it("hang-up tells the server, closes the connection, stops the devices and resets the state", async () => {
			await outgoingAccepted("video");
			svc.toggleMute();
			pc().setState("connected");
			const connection = pc();
			svc.hangup();
			expect(socket().sent("call:hangup")).toEqual([[{ callId: "c1" }]]);
			expect(connection.closed).toBe(true);
			expect(streams[0].tracks.every((t) => t.stopped)).toBe(true);
			expect(connection.onicecandidate).toBeNull();
			expect(svc.phase()).toBe("idle");
			expect(svc.callId()).toBeNull();
			expect(svc.peer()).toBeNull();
			expect(svc.localStream()).toBeNull();
			expect(svc.remoteStream()).toBeNull();
			expect(svc.micMuted()).toBe(false);
			expect(svc.startedAt()).toBeNull();
		});

		it("hang-up while idle sends nothing", () => {
			svc.hangup();
			expect(socket().sent("call:hangup")).toHaveLength(0);
		});

		it("the peer declining ends our outgoing call with a message", async () => {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:ended", { callId: "c1", reason: "declined" });
			expect(svc.phase()).toBe("idle");
			expect(svc.notice()).toBe("Call declined.");
			expect(streams[0].tracks.every((t) => t.stopped)).toBe(true);
		});

		it.each([
			["timeout", "No answer."],
			["hangup", "Call ended."],
			["disconnected", "The other side disconnected."],
			["answered_elsewhere", "Answered on another device."],
		])("explains an end for the reason %s", async (reason, text) => {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:ended", { callId: "c1", reason });
			expect(svc.notice()).toBe(text);
			expect(svc.phase()).toBe("idle");
		});

		it("a ringing incoming call stops when the caller gives up", () => {
			socket().serverEmit("call:incoming", {
				callId: "c9",
				kind: "audio",
				from: { id: "ann", username: "a", first_name: "Ann" },
			});
			socket().serverEmit("call:ended", { callId: "c9", reason: "hangup" });
			expect(svc.phase()).toBe("idle");
		});

		it("ignores the end of a call that is not ours", async () => {
			await svc.startCall(peer, "audio");
			socket().serverEmit("call:ended", { callId: "other", reason: "hangup" });
			expect(svc.phase()).toBe("outgoing");
			expect(svc.notice()).toBeNull();
		});

		it("shows server errors as notices", () => {
			socket().serverEmit("call:error", { error: "X", message: "Not allowed to call" });
			expect(svc.notice()).toBe("Not allowed to call");
		});

		it("resets when the socket drops in the middle of a call", async () => {
			await outgoingAccepted();
			socket().serverEmit("disconnect", "transport close");
			expect(svc.phase()).toBe("idle");
			expect(svc.notice()).toBe("The connection to the server was lost.");
			expect(pc().closed).toBe(true);
		});

		it("stays quiet when the socket drops while idle", () => {
			socket().serverEmit("disconnect", "transport close");
			expect(svc.notice()).toBeNull();
		});

		it("disconnect() ends a call in progress first", async () => {
			await outgoingAccepted();
			const first = socket();
			svc.disconnect();
			expect(first.sent("call:hangup")).toEqual([[{ callId: "c1" }]]);
			expect(first.disconnected).toBe(true);
			expect(svc.phase()).toBe("idle");
		});
	});

	describe("notices", () => {
		beforeEach(() => vi.useFakeTimers());

		it("clear themselves after five seconds", () => {
			socket().serverEmit("call:error", { error: "X", message: "first" });
			vi.advanceTimersByTime(4999);
			expect(svc.notice()).toBe("first");
			vi.advanceTimersByTime(1);
			expect(svc.notice()).toBeNull();
		});

		it("restart the timer when a newer notice replaces an older one", () => {
			socket().serverEmit("call:error", { error: "X", message: "first" });
			vi.advanceTimersByTime(3000);
			socket().serverEmit("call:error", { error: "X", message: "second" });
			vi.advanceTimersByTime(3000);
			expect(svc.notice()).toBe("second");
			vi.advanceTimersByTime(2000);
			expect(svc.notice()).toBeNull();
		});
	});

	it("uses the expected ICE endpoint", async () => {
		await svc.startCall(peer, "audio");
		socket().serverEmit("call:accepted", { callId: "c1" });
		const req = await expectRequest(http, "GET", url("/calls/ice-servers"));
		expect(req.request.withCredentials).toBe(true);
		req.flush({ iceServers: [] });
	});
});
