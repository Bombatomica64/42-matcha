import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import type { ChatMessage as Message } from "../../../types/matcha";
import { Api } from "../../services/api";

/** One chat bubble. Text is interpolated, never rendered as HTML. */
@Component({
	selector: "app-chat-message",
	imports: [DatePipe],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { "[class.own]": "own()" },
	template: `
		<div class="bubble">
			@switch (message().message_type) {
				@case ("image") {
					<img [src]="media()" [alt]="message().media_filename ?? 'Image'" loading="lazy" />
				}
				@case ("video") {
					<video [src]="media()" controls preload="metadata"></video>
				}
				@case ("audio") {
					<audio [src]="media()" controls preload="metadata"></audio>
				}
			}
			@if (message().content) {
				<p>{{ message().content }}</p>
			}
			<time [attr.datetime]="message().created_at">{{ message().created_at | date: "short" }}</time>
		</div>
	`,
	styles: `
		:host {
			display: flex;
		}
		:host(.own) {
			justify-content: flex-end;
		}
		.bubble {
			display: grid;
			gap: var(--space-1);
			max-inline-size: min(75%, 36rem);
			padding: var(--space-2) var(--space-3);
			border-radius: var(--radius-lg);
			border-end-start-radius: var(--radius-sm);
			background: var(--color-surface-2);
		}
		:host(.own) .bubble {
			background: var(--color-accent);
			color: var(--color-on-accent);
			border-end-start-radius: var(--radius-lg);
			border-end-end-radius: var(--radius-sm);
		}
		p {
			white-space: pre-wrap;
			overflow-wrap: anywhere;
		}
		time {
			font-size: 0.7rem;
			opacity: 0.75;
			justify-self: end;
		}
		img,
		video {
			border-radius: var(--radius-md);
		}
	`,
})
export class ChatMessage {
	private readonly api = inject(Api);
	readonly message = input.required<Message>();
	readonly own = input(false);
	protected readonly media = computed(() => this.api.mediaUrl(this.message().media_file_path) ?? "");
}
