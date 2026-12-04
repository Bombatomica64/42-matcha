declare global {
	namespace Express {
		/** What our passport strategies hand to the OAuth/SAML callbacks (req.user). */
		interface User {
			id: string;
			username: string;
		}
	}
}

export {};
