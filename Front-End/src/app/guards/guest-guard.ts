import { inject } from "@angular/core";
import { type CanActivateFn, Router } from "@angular/router";
import { TokenStore } from "../services/token-store";

/** Pages for visitors who are not signed in. */
export const guestGuard: CanActivateFn = () =>
	!inject(TokenStore).isLoggedIn() || inject(Router).parseUrl("/discover");
