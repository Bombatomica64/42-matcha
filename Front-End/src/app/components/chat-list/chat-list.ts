import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { RouterLink, RouterLinkActive } from "@angular/router";
import type { ChatParticipant, ChatRoom } from "../../../types/matcha";
import { Api } from "../../services/api";
import { ChatService } from "../../services/chat";
import { NotificationService } from "../../services/notification";
import { EmptyState } from "../ui/empty-state";
import { Icon } from "../ui/icon";

interface ChatListItem {
	room: ChatRoom;
	other: ChatParticipant;
	photo: string | null;
	unread: number;
}

/** Conversations with the users you are connected to. */
@Component({
	selector: "app-chat-list",
	imports: [RouterLink, RouterLinkActive, EmptyState, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<h2 class="title">Conversations</h2>
		@if (items().length) {
			<ul>
				@for (item of items(); track item.room.id) {
					<li>
						<a [routerLink]="['/chat', item.room.id]" routerLinkActive="active" ariaCurrentWhenActive="page">
							<span class="avatar-wrap">
								@if (item.photo) {
									<img class="avatar" [src]="item.photo" alt="" width="40" height="40" />
								} @else {
									<span class="avatar placeholder"><app-icon name="user" /></span>
								}
								<span class="dot" [class.online]="item.other.online_status"></span>
							</span>
							<span class="name">{{ item.other.first_name }} {{ item.other.last_name }}</span>
							<span class="visually-hidden">{{ item.other.online_status ? "online" : "offline" }}</span>
							@if (item.unread) {
								<span class="badge" [attr.aria-label]="item.unread + ' unread'">{{ item.unread }}</span>
							}
						</a>
					</li>
				}
			</ul>
		} @else if (chat.loaded()) {
			<app-empty-state
				motif="pair"
				[compact]="true"
				title="No conversations yet"
				detail="When you and someone both like each other, your conversation opens here."
			>
				<a class="btn small" routerLink="/discover">Browse Discover</a>
			</app-empty-state>
		}
	`,
	styles: `
		:host {
			display: block;
		}
		.title {
			padding: var(--space-3) var(--space-4);
			font-size: var(--font-size-md);
			border-block-end: 1px solid var(--color-border);
		}
		ul {
			margin: 0;
			padding: var(--space-2);
			list-style: none;
			display: grid;
			gap: var(--space-1);
		}
		a {
			display: flex;
			align-items: center;
			gap: var(--space-3);
			padding: var(--space-2) var(--space-3);
			border-radius: var(--radius-sm);
			color: inherit;
			text-decoration: none;

			&:hover {
				background: var(--color-surface-2);
			}
			&.active {
				background: var(--color-accent-soft);
			}
		}
		.avatar-wrap {
			position: relative;
		}
		.placeholder {
			display: grid;
			place-items: center;
			color: var(--color-text-muted);
		}
		.dot {
			position: absolute;
			inset-block-end: 0;
			inset-inline-end: 0;
			inline-size: 0.75rem;
			block-size: 0.75rem;
			border-radius: 50%;
			border: 2px solid var(--color-surface);
			background: var(--color-text-muted);

			&.online {
				background: var(--color-online);
			}
		}
		.name {
			flex: 1;
			min-inline-size: 0;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
			font-weight: 700;
		}
	`,
})
export class ChatList {
	protected readonly chat = inject(ChatService);
	private readonly api = inject(Api);
	private readonly notifications = inject(NotificationService);

	protected readonly items = computed<ChatListItem[]>(() => {
		const unread = this.notifications.unreadMessagesByActor();
		return this.chat.rooms().map((room) => {
			const other = this.chat.other(room);
			return {
				room,
				other,
				photo: this.api.mediaUrl(other.main_photo?.image_url),
				unread: unread.get(other.id) ?? 0,
			};
		});
	});

	constructor() {
		this.chat.loadRooms().catch(() => this.chat.loaded.set(true));
	}
}
