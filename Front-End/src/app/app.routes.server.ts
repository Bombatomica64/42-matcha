import { RenderMode, type ServerRoute } from "@angular/ssr";

/**
 * The session lives in the browser (access token in localStorage), so pages for signed-in
 * users render on the client. Public pages render on the server.
 */
export const serverRoutes: ServerRoute[] = [
	{ path: "login", renderMode: RenderMode.Server },
	{ path: "register", renderMode: RenderMode.Server },
	{ path: "forgot-password", renderMode: RenderMode.Server },
	{ path: "reset-password", renderMode: RenderMode.Server },
	{ path: "auth/verifyEmail", renderMode: RenderMode.Server },
	{ path: "**", renderMode: RenderMode.Client },
];
