import { isPlatformBrowser } from "@angular/common";
import { Injectable, inject, PLATFORM_ID } from "@angular/core";
import { io, type Socket } from "socket.io-client";
import { environment } from "../../environments/environment";
import { TokenStore } from "./token-store";

/** "/" carries notifications and presence, "/chat" carries chat rooms. */
export type SocketNamespace = "/" | "/chat";

/**
 * One Socket.IO connection per namespace, shared by the whole app. Sockets exist only in
 * the browser and only while signed in.
 */
@Injectable({ providedIn: "root" })
export class SocketService {
	private readonly tokens = inject(TokenStore);
	private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly sockets = new Map<SocketNamespace, Socket>();

	/** The socket for a namespace, connecting it on first use. Null on the server or when signed out. */
	connect(namespace: SocketNamespace): Socket | null {
		if (!this.browser) return null;
		const existing = this.sockets.get(namespace);
		if (existing) return existing;
		if (!this.tokens.accessToken()) return null;

		const path = namespace === "/" ? "" : namespace;
		const socket = io(`${environment.socketUrl}${path}`, {
			withCredentials: true,
			// Read on every (re)connection, so a refreshed token is used.
			auth: (cb) => cb({ token: this.tokens.accessToken() }),
			reconnectionDelayMax: 10_000,
		});
		this.sockets.set(namespace, socket);
		return socket;
	}

	disconnectAll(): void {
		for (const socket of this.sockets.values()) {
			socket.removeAllListeners();
			socket.disconnect();
		}
		this.sockets.clear();
	}
}
