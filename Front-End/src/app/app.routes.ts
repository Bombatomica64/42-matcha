import type { Routes } from "@angular/router";
import { authGuard } from "./guards/auth-guard";
import { guestGuard } from "./guards/guest-guard";

export const routes: Routes = [
	{ path: "", pathMatch: "full", redirectTo: "discover" },

	// Visitors
	{
		path: "login",
		title: "Log in – Matcha",
		canActivate: [guestGuard],
		loadComponent: () => import("./pages/login/login").then((m) => m.Login),
	},
	{
		path: "register",
		title: "Sign up – Matcha",
		canActivate: [guestGuard],
		loadComponent: () => import("./pages/register/register").then((m) => m.Register),
	},
	{
		path: "forgot-password",
		title: "Forgot password – Matcha",
		canActivate: [guestGuard],
		loadComponent: () => import("./pages/forgot-password/forgot-password").then((m) => m.ForgotPassword),
	},
	{
		path: "reset-password",
		title: "New password – Matcha",
		loadComponent: () => import("./pages/reset-password/reset-password").then((m) => m.ResetPassword),
	},
	{
		path: "oauth/callback",
		title: "Signing in – Matcha",
		loadComponent: () => import("./pages/oauth-callback/oauth-callback").then((m) => m.OAuthCallback),
	},
	{
		path: "auth/verifyEmail",
		title: "Email confirmation – Matcha",
		loadComponent: () => import("./pages/verify-email/verify-email").then((m) => m.VerifyEmail),
	},

	// Signed-in users
	{
		path: "discover",
		title: "Discover – Matcha",
		canActivate: [authGuard],
		loadComponent: () => import("./pages/discover/discover").then((m) => m.Discover),
	},
	{
		path: "search",
		title: "Search – Matcha",
		canActivate: [authGuard],
		loadComponent: () => import("./pages/search/search").then((m) => m.Search),
	},
	{
		path: "profile",
		title: "Your profile – Matcha",
		canActivate: [authGuard],
		loadComponent: () => import("./pages/profile/profile").then((m) => m.Profile),
	},
	{
		path: "users/:id",
		title: "Profile – Matcha",
		canActivate: [authGuard],
		loadComponent: () => import("./pages/user-profile/user-profile").then((m) => m.UserProfile),
	},
	{
		path: "me/visitors",
		title: "Visitors – Matcha",
		canActivate: [authGuard],
		data: { kind: "visitors" },
		loadComponent: () => import("./pages/people/people").then((m) => m.People),
	},
	{
		path: "me/likers",
		title: "Likes – Matcha",
		canActivate: [authGuard],
		data: { kind: "likers" },
		loadComponent: () => import("./pages/people/people").then((m) => m.People),
	},
	{
		path: "map",
		title: "Map – Matcha",
		canActivate: [authGuard],
		loadComponent: () => import("./pages/users-map/users-map").then((m) => m.UsersMap),
	},
	{
		path: "dates",
		title: "Dates – Matcha",
		canActivate: [authGuard],
		loadComponent: () => import("./pages/dates/dates").then((m) => m.Dates),
	},
	{
		path: "chat",
		title: "Chat – Matcha",
		canActivate: [authGuard],
		loadComponent: () => import("./pages/chat/chat").then((m) => m.Chat),
		children: [
			{ path: "", loadComponent: () => import("./pages/chat/chat-empty").then((m) => m.ChatEmpty) },
			{ path: ":id", loadComponent: () => import("./pages/chat/chat-room").then((m) => m.ChatRoom) },
		],
	},

	// Old paths
	{ path: "home", redirectTo: "discover" },
	{ path: "home/profile", redirectTo: "profile" },
	{ path: "home/chat/:id", redirectTo: "chat/:id" },

	{
		path: "**",
		title: "Page not found – Matcha",
		loadComponent: () => import("./pages/not-found/not-found").then((m) => m.NotFound),
	},
];
