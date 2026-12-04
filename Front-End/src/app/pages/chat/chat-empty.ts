import { ChangeDetectionStrategy, Component } from "@angular/core";

@Component({
	selector: "app-chat-empty",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `<p class="empty">Pick a conversation to start chatting.</p>`,
	styles: `
		:host {
			display: grid;
			place-items: center;
			block-size: 100%;
		}
	`,
})
export class ChatEmpty {}
