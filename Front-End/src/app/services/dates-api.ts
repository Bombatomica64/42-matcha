import { Injectable, inject } from "@angular/core";
import { Api } from "./api";

export type DateStatus = "pending" | "accepted" | "declined" | "cancelled";
export type DateScope = "upcoming" | "pending" | "past";
export type DateAction = "accept" | "decline" | "cancel";

export interface DateParticipant {
	id: string;
	name: string;
	main_photo_url: string | null;
}

export interface DateProposal {
	id: string;
	status: DateStatus;
	starts_at: string;
	place: string;
	note: string | null;
	created_at: string;
	responded_at: string | null;
	direction: "outgoing" | "incoming";
	proposer: DateParticipant;
	recipient: DateParticipant;
}

/** Exactly one of userId / chatRoomId identifies the other person. */
export type NewDateProposal = ({ userId: string } | { chatRoomId: string }) & {
	startsAt: string;
	place: string;
	note?: string;
};

/** Date proposals (bonus): list, propose, answer. */
@Injectable({ providedIn: "root" })
export class DatesApi {
	private readonly api = inject(Api);

	async list(scope: DateScope): Promise<DateProposal[]> {
		const body = await this.api.get<{ data: DateProposal[] }>("/dates", { scope });
		return body.data;
	}

	propose(input: NewDateProposal): Promise<DateProposal> {
		return this.api.post<DateProposal>("/dates", input);
	}

	act(id: string, action: DateAction): Promise<DateProposal> {
		return this.api.post<DateProposal>(`/dates/${encodeURIComponent(id)}/${action}`);
	}
}
