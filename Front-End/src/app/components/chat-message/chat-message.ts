import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import type { ChatMessage as Message } from "../../../types/matcha";
import { Api } from "../../services/api";

/** One chat bubble. Text is interpolated, never rendered as HTML. */
@Component({
	selector: "app-chat-message",
	imports: [DatePipe],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		"[class.own]": "own()",
		"[class.fresh]": "fresh()",
		"[class.first]": "first()",
		"[class.grouped-prev]": "groupedPrev()",
		"[class.grouped-next]": "groupedNext()",
	},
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
			<time [attr.datetime]="message().created_at" [attr.title]="message().created_at | date: 'medium'">
				<span aria-hidden="true">{{ message().created_at | date: "HH:mm" }}</span>
				<span class="visually-hidden">{{ message().created_at | date: "fullDate" }}, {{ message().created_at | date: "shortTime" }}</span>
			</time>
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
		:host(.grouped-prev) {
			margin-block-start: calc(-1 * var(--space-1));
		}
		:host(.grouped-prev) .bubble {
			border-start-start-radius: var(--radius-sm);
		}
		:host(.own.grouped-prev) .bubble {
			border-start-start-radius: var(--radius-lg);
			border-start-end-radius: var(--radius-sm);
		}
		:host(.grouped-next) .bubble {
			border-end-start-radius: var(--radius-sm);
		}
		:host(.own.grouped-next) .bubble {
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
		:host(.fresh) .bubble {
			animation: bubble-in 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
		}
		:host(.first) .bubble {
			animation:
				bubble-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both,
				first-glow 760ms ease-out both;
		}
		@keyframes bubble-in {
			from {
				opacity: 0;
				transform: translateY(0.5rem) scale(0.985);
			}
		}
		@keyframes first-glow {
			0% {
				box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-love) 40%, transparent);
			}
			100% {
				box-shadow: 0 0 0 12px transparent;
			}
		}
		@media (prefers-reduced-motion: reduce) {
			:host(.fresh) .bubble,
			:host(.first) .bubble {
				animation: none;
			}
		}
	`,
})
export class ChatMessage {
	private readonly api = inject(Api);
	readonly message = input.required<Message>();
	readonly own = input(false);
	readonly fresh = input(false);
	readonly first = input(false);
	readonly groupedPrev = input(false);
	readonly groupedNext = input(false);
	protected readonly media = computed(() => this.api.mediaUrl(this.message().media_file_path) ?? "");
}
