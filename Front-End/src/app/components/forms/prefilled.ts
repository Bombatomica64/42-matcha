import { DOCUMENT, inject } from "@angular/core";

/**
 * What is already in a server-rendered input when the page hydrates: text typed before the app
 * booted, or a browser's autofill. Hydration would otherwise overwrite it with the empty form
 * model. Call it from a field initialiser or constructor (injection context): that runs before
 * the template bindings. Returns "" on the server and on client-side navigation.
 */
export function prefilled(id: string): string {
	const el = inject(DOCUMENT).getElementById(id);
	return el instanceof HTMLInputElement ? el.value : "";
}
