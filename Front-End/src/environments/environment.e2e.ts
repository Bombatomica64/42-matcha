/**
 * End-to-end runs (../e2e). The API origin is injected at build time, so the suite can run the
 * API on any port:
 *   ng serve --configuration=e2e --define MATCHA_API_URL='"http://localhost:3100"'
 * angular.json gives it a default for a plain `ng serve --configuration=e2e`.
 */
declare const MATCHA_API_URL: string;

export const environment = {
	production: false,
	apiUrl: MATCHA_API_URL,
	socketUrl: MATCHA_API_URL,
	serverApiUrl: MATCHA_API_URL,
	serverSocketUrl: MATCHA_API_URL,
};
