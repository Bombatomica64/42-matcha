import { provideHttpClient, withFetch, withInterceptors } from "@angular/common/http";
import {
	type ApplicationConfig,
	provideBrowserGlobalErrorListeners,
	provideZonelessChangeDetection,
} from "@angular/core";
import {
	provideClientHydration,
	withEventReplay,
	withNoIncrementalHydration,
} from "@angular/platform-browser";
import {
	provideRouter,
	withComponentInputBinding,
	withInMemoryScrolling,
	withViewTransitions,
} from "@angular/router";
import { routes } from "./app.routes";
import { authInterceptor } from "./interceptors/auth-interceptor";

export const appConfig: ApplicationConfig = {
	providers: [
		provideBrowserGlobalErrorListeners(),
		provideZonelessChangeDetection(),
		provideRouter(
			routes,
			withComponentInputBinding(),
			withInMemoryScrolling({ scrollPositionRestoration: "enabled", anchorScrolling: "enabled" }),
			// Pages hand over with a short cross-fade; the header and bottom bar stay put.
			withViewTransitions({ skipInitialTransition: true }),
		),
		provideClientHydration(withEventReplay(), withNoIncrementalHydration()),
		provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
	],
};
