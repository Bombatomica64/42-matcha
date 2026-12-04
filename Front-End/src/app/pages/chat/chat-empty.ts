import { ChangeDetectionStrategy, Component } from "@angular/core";
import { EmptyState } from "../../components/ui/empty-state";

@Component({
	selector: "app-chat-empty",
	imports: [EmptyState],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<app-empty-state
			motif="pair"
			title="Pick a conversation"
			detail="Select someone from the list to read your messages or plan a date."
		/>
	`,
	styles: `
		:host {
			display: grid;
			place-items: center;
			block-size: 100%;
		}
	`,
})
export class ChatEmpty {}
