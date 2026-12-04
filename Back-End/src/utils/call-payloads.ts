/**
 * Shape checks for the call signalling events. The server relays SDP and ICE blobs it does not
 * interpret, so it only enforces types and sizes to keep a peer from flooding the other one.
 */

export type CallKind = "audio" | "video";

export const MAX_SDP_LENGTH = 100_000;
export const MAX_CANDIDATE_LENGTH = 2_048;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
	return typeof value === "string" && UUID.test(value);
}

export interface InvitePayload {
	to: string;
	kind: CallKind;
}

export interface CallIdPayload {
	callId: string;
}

export interface SdpPayload {
	callId: string;
	sdp: string;
}

export interface IceCandidatePayload {
	candidate: string;
	sdpMid: string | null;
	sdpMLineIndex: number | null;
	usernameFragment?: string | null;
}

export interface IcePayload {
	callId: string;
	candidate: IceCandidatePayload;
}

type Result<T> = { ok: true; value: T } | { ok: false; message: string };

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

export function parseInvite(raw: unknown): Result<InvitePayload> {
	const p = asRecord(raw);
	if (!p) return { ok: false, message: "Payload must be an object" };
	if (!isUuid(p.to)) return { ok: false, message: "'to' must be a user id" };
	if (p.kind !== "audio" && p.kind !== "video") {
		return { ok: false, message: "'kind' must be 'audio' or 'video'" };
	}
	return { ok: true, value: { to: p.to, kind: p.kind } };
}

export function parseCallId(raw: unknown): Result<CallIdPayload> {
	const p = asRecord(raw);
	if (!p || !isUuid(p.callId)) return { ok: false, message: "'callId' is required" };
	return { ok: true, value: { callId: p.callId } };
}

export function parseSdp(raw: unknown): Result<SdpPayload> {
	const base = parseCallId(raw);
	if (!base.ok) return base;
	const { sdp } = raw as Record<string, unknown>;
	if (typeof sdp !== "string" || sdp.length === 0 || sdp.length > MAX_SDP_LENGTH) {
		return { ok: false, message: `'sdp' must be a string of 1..${MAX_SDP_LENGTH} characters` };
	}
	return { ok: true, value: { callId: base.value.callId, sdp } };
}

export function parseIce(raw: unknown): Result<IcePayload> {
	const base = parseCallId(raw);
	if (!base.ok) return base;
	const c = asRecord((raw as Record<string, unknown>).candidate);
	if (!c) return { ok: false, message: "'candidate' must be an object" };
	const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = c;
	if (typeof candidate !== "string" || candidate.length > MAX_CANDIDATE_LENGTH) {
		return { ok: false, message: "'candidate.candidate' must be a short string" };
	}
	if (
		sdpMid !== null &&
		sdpMid !== undefined &&
		(typeof sdpMid !== "string" || sdpMid.length > 64)
	) {
		return { ok: false, message: "'candidate.sdpMid' is invalid" };
	}
	if (
		sdpMLineIndex !== null &&
		sdpMLineIndex !== undefined &&
		(!Number.isInteger(sdpMLineIndex) ||
			(sdpMLineIndex as number) < 0 ||
			(sdpMLineIndex as number) > 64)
	) {
		return { ok: false, message: "'candidate.sdpMLineIndex' is invalid" };
	}
	if (
		usernameFragment !== null &&
		usernameFragment !== undefined &&
		(typeof usernameFragment !== "string" || usernameFragment.length > 256)
	) {
		return { ok: false, message: "'candidate.usernameFragment' is invalid" };
	}
	return {
		ok: true,
		value: {
			callId: base.value.callId,
			candidate: {
				candidate,
				sdpMid: (sdpMid as string | null | undefined) ?? null,
				sdpMLineIndex: (sdpMLineIndex as number | null | undefined) ?? null,
				...(usernameFragment !== undefined
					? { usernameFragment: usernameFragment as string | null }
					: {}),
			},
		},
	};
}
