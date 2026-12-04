/** Typed client for the parts of Mailpit's HTTP API the suite reads (https://mailpit.axllent.org/docs/api-v1/). */
import { expect } from "@playwright/test";
import { urls } from "./env.ts";

interface MailpitAddress {
	Name: string;
	Address: string;
}

export interface MailSummary {
	ID: string;
	Subject: string;
	To: MailpitAddress[];
	Created: string;
}

interface SearchResponse {
	messages: MailSummary[];
	messages_count: number;
}

export interface MailMessage {
	ID: string;
	Subject: string;
	To: MailpitAddress[];
	HTML: string;
	Text: string;
}

async function getJson<T>(path: string): Promise<T> {
	const res = await fetch(`${urls.mailpit}${path}`);
	if (!res.ok) throw new Error(`Mailpit ${path}: HTTP ${res.status}`);
	return (await res.json()) as T;
}

export class Mailpit {
	/** Messages sent to `address` whose subject contains `subject`, newest first. */
	async search(address: string, subject: string): Promise<MailSummary[]> {
		const query = encodeURIComponent(`to:"${address}" subject:"${subject}"`);
		const res = await getJson<SearchResponse>(`/api/v1/search?query=${query}`);
		return res.messages;
	}

	async message(id: string): Promise<MailMessage> {
		return getJson<MailMessage>(`/api/v1/message/${encodeURIComponent(id)}`);
	}

	/**
	 * Waits (up to 15 s) for the `nth` (1-based) mail to `address` with that subject and
	 * returns it.
	 */
	async waitFor(address: string, subject: string, nth = 1): Promise<MailMessage> {
		let found: MailSummary | undefined;
		await expect
			.poll(
				async () => {
					const list = await this.search(address, subject);
					found = list.length >= nth ? list[list.length - nth] : undefined;
					return list.length;
				},
				{ message: `mail "${subject}" #${nth} to ${address}`, timeout: 15_000 },
			)
			.toBeGreaterThanOrEqual(nth);
		if (!found) throw new Error("unreachable: poll passed without a message");
		return this.message(found.ID);
	}

	/** The first link in the mail whose URL contains `pathPart`. */
	static link(mail: MailMessage, pathPart: string): string {
		for (const match of mail.HTML.matchAll(/href="([^"]+)"/g)) {
			const href = match[1].replaceAll("&amp;", "&");
			if (href.includes(pathPart)) return href;
		}
		throw new Error(`No link containing ${pathPart} in mail "${mail.Subject}"`);
	}
}
