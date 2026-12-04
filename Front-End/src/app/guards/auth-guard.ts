import { inject } from "@angular/core";
import { type CanActivateFn, Router } from "@angular/router";
import { TokenStore } from "../services/token-store";

/** Pages for signed-in users. */
export const authGuard: CanActivateFn = () =>
	inject(TokenStore).isLoggedIn() || inject(Router).parseUrl("/login");
