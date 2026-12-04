import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterOutlet } from "@angular/router";
import { filter, map } from "rxjs";
import { ChatList } from "../../components/chat-list/chat-list";

/**
 * Two panes on wide screens: conversations and the open room. On small screens only one
 * shows: the list at /chat, the room at /chat/:id.
 */
@Component({
	selector: "app-chat",
	imports: [RouterOutlet, ChatList],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div class="layout" [class.room-open]="roomOpen()">
			<app-chat-list class="list" />
			<section class="room">
				<router-outlet />
			</section>
		</div>
	`,
	styles: `
		.layout {
			display: grid;
			grid-template-columns: minmax(14rem, 18rem) 1fr;
			block-size: calc(100dvh - var(--header-height) - 2 * var(--space-5));
			min-block-size: 24rem;
			inline-size: min(100%, var(--content-width));
			margin-inline: auto;
			background: var(--color-surface);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			overflow: hidden;
		}
		.list {
			border-inline-end: 1px solid var(--color-border);
			overflow-y: auto;
		}
		.room {
			display: flex;
			flex-direction: column;
			min-inline-size: 0;
			min-block-size: 0;
		}
		@media (width < 48rem) {
			.layout {
				grid-template-columns: 1fr;
				block-size: calc(100dvh - var(--header-height) - var(--bottom-nav-height) - 2 * var(--space-4));
			}
			.list {
				border-inline-end: 0;
			}
			.layout.room-open .list,
			.layout:not(.room-open) .room {
				display: none;
			}
		}
	`,
})
export class Chat {
	private readonly router = inject(Router);
	protected readonly roomOpen = toSignal(
		this.router.events.pipe(
			filter((e) => e instanceof NavigationEnd),
			map(() => this.isRoomUrl()),
		),
		{ initialValue: this.isRoomUrl() },
	);

	private isRoomUrl(): boolean {
		return /^\/chat\/[^/?#]+/.test(this.router.url);
	}
}
