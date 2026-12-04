import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	type ElementRef,
	effect,
	Injector,
	inject,
	input,
	type OnDestroy,
	signal,
	untracked,
	viewChild,
} from "@angular/core";
import { form, FormField, FormRoot, maxLength, required, submit, validate } from "@angular/forms/signals";
import { RouterLink } from "@angular/router";
import type { ChatMessage as Message } from "../../../types/matcha";
import { CallButtons } from "../../components/call-buttons/call-buttons";
import { ChatMessage } from "../../components/chat-message/chat-message";
import { DateProposalButton } from "../../components/date-proposal-button/date-proposal-button";
import { FieldErrors } from "../../components/forms/field-errors";
import { ENSO_PATH } from "../../components/ui/brand";
import { Icon } from "../../components/ui/icon";
import { Api, apiErrorMessage } from "../../services/api";
import { type ChatSocketError, ChatService, MESSAGE_MAX } from "../../services/chat";
import { NotificationService } from "../../services/notification";
import { TokenStore } from "../../services/token-store";
import { dayDividerLabel, dayKey, msUntilNextMidnight } from "../../utils/relative-date";
import { isGroupedWith, pickIcebreakers } from "./icebreakers";

function prefersReducedMotion(): boolean {
	return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

@Component({
	selector: "app-chat-room",
	imports: [CallButtons, ChatMessage, DateProposalButton, FormField, FormRoot, FieldErrors, Icon, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<header class="room-header">
			<a class="btn ghost icon-only back" routerLink="/chat" aria-label="Back to conversations">
				<app-icon name="back" />
			</a>
			@if (other(); as other) {
				<a class="who" [routerLink]="['/users', other.id]">
					@if (otherPhoto(); as src) {
						<img class="avatar" [src]="src" alt="" width="36" height="36" />
					}
					<span>
						<strong>{{ other.first_name }} {{ other.last_name }}</strong>
						<span class="muted status" [class.online]="other.online_status">
							{{ other.online_status ? "Online" : "Offline" }}
						</span>
					</span>
				</a>
				<app-call-buttons [peerId]="other.id" [peerName]="other.first_name" />
				<app-date-proposal-button [chatRoomId]="id()" [partnerName]="other.first_name" />
			}
		</header>

		<div #scroller class="messages" role="log" aria-live="polite" aria-label="Messages">
			@if (hasOlder()) {
				<button type="button" class="btn small older" [disabled]="loading()" (click)="loadOlder()">
					Load earlier messages
				</button>
			}
			@for (item of decoratedMessages(); track item.message.id) {
				@if (item.dayLabel; as day) {
					<p class="day-divider"><span>{{ day }}</span></p>
				}
				<app-chat-message
					[message]="item.message"
					[own]="item.message.sender_id === me()"
					[fresh]="freshIds().has(item.message.id)"
					[first]="messages().length === 1 && freshIds().has(item.message.id)"
					[groupedPrev]="item.groupedPrev"
					[groupedNext]="item.groupedNext"
				/>
			} @empty {
				@if (!loading()) {
					<div class="room-empty">
						<svg class="pair-mark" viewBox="0 0 144 100" aria-hidden="true" focusable="false">
							<path class="ring-accent" [attr.d]="enso" />
							<g transform="translate(46 4) scale(0.92)">
								<path class="ring-love" [attr.d]="enso" />
							</g>
						</svg>
						<p class="room-empty-title">No messages yet. Say hello!</p>
						@if (other(); as o) {
							<p class="muted room-empty-detail">
								Break the ice with {{ o.first_name }} — or propose a date once you've chatted.
							</p>
						}
						<div class="starters" role="group" aria-label="Conversation starters">
							@for (prompt of starters(); track prompt) {
								<button type="button" class="starter" (click)="useStarter(prompt)">
									{{ prompt }}
								</button>
							}
						</div>
						<button type="button" class="btn ghost small shuffle" (click)="shuffleStarters()">
							More ideas
						</button>
					</div>
				}
			}
		</div>

		@if (error()) {
			<p class="alert error" role="alert">{{ error() }}</p>
		}

		<form class="composer" [formRoot]="composer" novalidate autocomplete="off">
			<label for="message" class="visually-hidden">Message</label>
			<textarea
				#messageInput
				id="message"
				rows="1"
				placeholder="Write a message…"
				[formField]="composer.content"
				(keydown.enter)="onEnter($event)"
			></textarea>
			<button
				type="submit"
				class="btn primary icon-only send-btn"
				[class.launching]="sending()"
				aria-label="Send"
				[disabled]="composer().submitting()"
				(animationend)="sending.set(false)"
			>
				<app-icon name="send" [size]="18" />
			</button>
			<app-field-errors class="composer-errors" [field]="composer.content" />
		</form>
	`,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			block-size: 100%;
			min-block-size: 0;
		}
		.room-header {
			display: flex;
			align-items: center;
			gap: var(--space-2);
			padding: var(--space-2) var(--space-3);
			border-block-end: 1px solid var(--color-border);
		}
		.room-header app-call-buttons {
			margin-inline-start: auto;
		}
		.who {
			display: flex;
			align-items: center;
			gap: var(--space-2);
			color: inherit;
			text-decoration: none;
			min-inline-size: 0;

			> span {
				display: grid;
				min-inline-size: 0;
			}
		}
		.status {
			display: flex;
			align-items: center;
			gap: var(--space-1);
			font-size: var(--font-size-sm);

			&::before {
				content: "";
				inline-size: 0.5rem;
				block-size: 0.5rem;
				border-radius: 50%;
				background: var(--color-border);
			}
			&.online::before {
				background: var(--color-online);
			}
		}
		.back {
			display: none;
		}
		.messages {
			flex: 1;
			display: flex;
			flex-direction: column;
			gap: var(--space-2);
			padding: var(--space-3);
			overflow-y: auto;
			overscroll-behavior: contain;
		}
		.older {
			align-self: center;
		}
		.room-empty {
			margin: auto;
			display: grid;
			justify-items: center;
			gap: var(--space-2);
			padding: var(--space-4) var(--space-3);
			text-align: center;
		}
		.pair-mark {
			block-size: 3rem;
			inline-size: auto;
			margin-block-end: var(--space-1);

			.ring-accent {
				fill: color-mix(in srgb, var(--color-accent) 42%, transparent);
			}
			.ring-love {
				fill: color-mix(in srgb, var(--color-love) 38%, transparent);
			}
		}
		.room-empty-title {
			font-family: var(--font-display);
			font-weight: 500;
			font-size: var(--font-size-lg);
			color: var(--color-text);
		}
		.day-divider {
			display: flex;
			align-items: center;
			gap: var(--space-3);
			margin-block: var(--space-2);
			color: var(--color-text-muted);
			font-size: 0.78rem;

			&::before,
			&::after {
				content: "";
				flex: 1;
				block-size: 1px;
				background: var(--color-border);
			}
		}
		.room-empty-detail {
			max-inline-size: 34ch;
			font-size: var(--font-size-sm);
		}
		.starters {
			display: flex;
			flex-wrap: wrap;
			justify-content: center;
			gap: var(--space-2);
			max-inline-size: 34rem;
			margin-block-start: var(--space-2);
		}
		.starter {
			padding: var(--space-2) var(--space-3);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-full);
			background: var(--color-bg);
			color: var(--color-text);
			font: inherit;
			font-size: var(--font-size-sm);
			text-align: start;
			cursor: pointer;
			transition: border-color 0.16s, background-color 0.16s, transform 0.16s var(--ease-out);

			&:hover {
				border-color: var(--color-accent);
				background: var(--color-accent-soft);
				transform: translateY(-1px);
			}
		}
		.shuffle {
			color: var(--color-text-muted);
		}
		.send-btn.launching app-icon {
			animation: send-launch 280ms var(--ease-out);
		}
		@keyframes send-launch {
			0% {
				transform: translate(0, 0) scale(1);
			}
			45% {
				transform: translate(3px, -3px) scale(0.92);
			}
			100% {
				transform: translate(0, 0) scale(1);
			}
		}
		@media (prefers-reduced-motion: reduce) {
			.starter {
				transition: none;
			}
			.starter:hover {
				transform: none;
			}
			.send-btn.launching app-icon {
				animation: none;
			}
		}
		.alert {
			margin: 0 var(--space-3) var(--space-2);
		}
		.composer {
			display: grid;
			grid-template-columns: 1fr auto;
			align-items: end;
			gap: var(--space-2);
			padding: var(--space-3);
			border-block-start: 1px solid var(--color-border);

			textarea {
				min-block-size: 2.5rem;
				max-block-size: 8rem;
				padding: var(--space-2) var(--space-3);
				border: 1px solid var(--color-border);
				border-radius: var(--radius-lg);
				background: var(--color-surface);
				color: inherit;
				font: inherit;
				resize: none;
				field-sizing: content;
			}
		}
		.composer-errors {
			grid-column: 1 / -1;
		}
		@media (width < 48rem) {
			.back {
				display: inline-flex;
			}
			.pair-mark {
				block-size: 2.25rem;
			}
			.starter {
				padding: var(--space-1) var(--space-3);
				font-size: 0.82rem;
			}
		}
	`,
})
export class ChatRoom implements OnDestroy {
	/** Route parameter /chat/:id */
	readonly id = input.required<string>();

	private readonly chat = inject(ChatService);
	private readonly api = inject(Api);
	private readonly notifications = inject(NotificationService);
	private readonly injector = inject(Injector);
	protected readonly me = inject(TokenStore).userId;

	private readonly scroller = viewChild.required<ElementRef<HTMLElement>>("scroller");
	private readonly messageInput = viewChild<ElementRef<HTMLTextAreaElement>>("messageInput");

	protected readonly enso = ENSO_PATH;
	protected readonly messages = signal<Message[]>([]);
	protected readonly freshIds = signal<ReadonlySet<string>>(new Set());
	protected readonly loading = signal(false);
	protected readonly hasOlder = signal(false);
	protected readonly error = signal<string | null>(null);
	protected readonly sending = signal(false);
	private readonly starterOffset = signal(0);
	/** Current local date; advanced at each midnight so "Today"/"Yesterday" labels stay correct. */
	private readonly today = signal(new Date());
	private midnightTimer: ReturnType<typeof setTimeout> | undefined;
	private page = 1;

	protected readonly starters = computed(() => pickIcebreakers(this.starterOffset(), 3));
	protected readonly decoratedMessages = computed(() => {
		const list = this.messages();
		const now = this.today();
		return list.map((message, i) => {
			const prev = list[i - 1];
			const next = list[i + 1];
			const showDay = !prev || dayKey(prev.created_at) !== dayKey(message.created_at);
			return {
				message,
				dayLabel: showDay ? dayDividerLabel(message.created_at, now) : null,
				groupedPrev: isGroupedWith(prev, message),
				groupedNext: next ? isGroupedWith(message, next) : false,
			};
		});
	});

	protected readonly room = computed(() => this.chat.rooms().find((r) => r.id === this.id()) ?? null);
	protected readonly other = computed(() => {
		const room = this.room();
		return room ? this.chat.other(room) : null;
	});
	protected readonly otherPhoto = computed(() => this.api.mediaUrl(this.other()?.main_photo?.image_url));

	protected readonly composer = form(
		signal({ content: "" }),
		(p) => {
			required(p.content, { message: "Write something first." });
			validate(p.content, ({ value }) =>
				value() && !value().trim() ? { kind: "blank", message: "Write something first." } : undefined,
			);
			maxLength(p.content, MESSAGE_MAX, { message: `At most ${MESSAGE_MAX} characters.` });
		},
		{
			submission: {
				action: async (f) => {
					// With reduced motion there is no animation, so animationend would never clear it.
					if (!prefersReducedMotion()) this.sending.set(true);
					this.chat.send(this.id(), f.content().value().trim());
					f().reset({ content: "" });
					return undefined;
				},
			},
		},
	);

	private readonly onMessage = (m: Message): void => {
		if (m.chat_room_id !== this.id()) return;
		if (this.messages().some((x) => x.id === m.id)) return;
		this.freshIds.update((set) => new Set([...set, m.id]));
		this.messages.update((list) => [...list, m]);
		this.scrollToBottom();
	};

	private readonly onError = (e: ChatSocketError): void => {
		this.error.set(e.message);
	};

	private readonly onReconnect = (): void => {
		this.chat.join(this.id());
	};

	constructor() {
		const socket = this.chat.socket();
		socket?.on("newMessage", this.onMessage);
		socket?.on("error", this.onError);
		socket?.on("connect", this.onReconnect);

		effect(() => {
			const id = this.id();
			untracked(() => void this.open(id));
		});
		effect(() => {
			const other = this.other();
			untracked(() => this.notifications.setActiveChat(other?.id ?? null));
		});
		afterNextRender(() => this.scheduleMidnight());
	}

	private scheduleMidnight(): void {
		this.midnightTimer = setTimeout(() => {
			this.today.set(new Date());
			this.scheduleMidnight();
		}, msUntilNextMidnight() + 1000);
	}

	ngOnDestroy(): void {
		clearTimeout(this.midnightTimer);
		const socket = this.chat.socket();
		socket?.off("newMessage", this.onMessage);
		socket?.off("error", this.onError);
		socket?.off("connect", this.onReconnect);
		this.chat.leave(this.id());
		this.notifications.setActiveChat(null);
	}

	private async open(id: string): Promise<void> {
		this.messages.set([]);
		this.freshIds.set(new Set());
		this.error.set(null);
		this.page = 1;
		this.chat.join(id);
		if (!this.chat.loaded()) await this.chat.loadRooms().catch(() => undefined);
		await this.loadPage(id, 1);
		this.scrollToBottom();
	}

	protected async loadOlder(): Promise<void> {
		const el = this.scroller().nativeElement;
		const fromBottom = el.scrollHeight - el.scrollTop;
		await this.loadPage(this.id(), this.page + 1);
		afterNextRender(() => (el.scrollTop = el.scrollHeight - fromBottom), { injector: this.injector });
	}

	private async loadPage(id: string, page: number): Promise<void> {
		this.loading.set(true);
		try {
			const res = await this.chat.messages(id, page);
			if (id !== this.id()) return;
			const older = [...res.data].reverse();
			const known = new Set(this.messages().map((m) => m.id));
			this.messages.update((list) => [...older.filter((m) => !known.has(m.id)), ...list]);
			this.page = page;
			this.hasOlder.set(res.meta.has_next);
		} catch (err) {
			this.error.set(apiErrorMessage(err, "Messages couldn't be loaded right now. Refresh or reopen this chat to try again."));
		} finally {
			this.loading.set(false);
		}
	}

	protected useStarter(text: string): void {
		this.composer.content().value.set(text);
		this.messageInput()?.nativeElement.focus();
	}

	protected shuffleStarters(): void {
		this.starterOffset.update((n) => n + 3);
	}

	protected onEnter(event: Event): void {
		if (event instanceof KeyboardEvent && (event.shiftKey || event.isComposing)) return;
		event.preventDefault();
		void submit(this.composer);
	}

	private scrollToBottom(): void {
		afterNextRender(
			() => {
				const el = this.scroller().nativeElement;
				el.scrollTop = el.scrollHeight;
			},
			{ injector: this.injector },
		);
	}
}
