import { CdkDrag, type CdkDragDrop, CdkDropList, moveItemInArray } from "@angular/cdk/drag-drop";
import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import type { Photo } from "../../../types/matcha";
import { Api, apiErrorMessage } from "../../services/api";
import { MAX_PHOTOS, ProfileService } from "../../services/profile";
import { ToastService } from "../../services/toast";
import { PhotoEditor } from "../photo-editor/photo-editor";
import { Icon } from "../ui/icon";


/** The user's up to five photos: upload, delete, choose the profile picture, drag to reorder. */
@Component({
	selector: "app-photo-manager",
	imports: [CdkDropList, CdkDrag, Icon, PhotoEditor],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<ul
			class="grid"
			cdkDropList
			cdkDropListOrientation="mixed"
			[cdkDropListDisabled]="busy()"
			(cdkDropListDropped)="drop($event)"
			aria-label="Your photos. Drag to reorder."
		>
			@for (photo of photos(); track photo.id) {
				<li cdkDrag [class.main]="photo.is_main">
					<img [src]="url(photo)" [alt]="photo.is_main ? 'Profile picture' : 'Photo'" loading="lazy" />
					@if (photo.is_main) {
						<span class="chip accent tag">Profile picture</span>
					}
					<div class="tools">
						@if (!photo.is_main) {
							<button
								type="button"
								class="btn small icon-only"
								title="Use as profile picture"
								aria-label="Use as profile picture"
								[disabled]="busy()"
								(click)="setMain(photo)"
							>
								<app-icon name="star" [size]="16" />
							</button>
						}
						<button
							type="button"
							class="btn small icon-only danger"
							title="Delete photo"
							aria-label="Delete photo"
							[disabled]="busy()"
							(click)="remove(photo)"
						>
							<app-icon name="trash" [size]="16" />
						</button>
					</div>
				</li>
			}
		</ul>
		<app-photo-editor [photoCount]="photos().length" [busy]="busy()" (edited)="uploadEdited($event)" />
		<p class="hint muted">
			{{ photos().length }} / {{ max }} photos. JPEG, PNG, GIF or WebP up to 5 MB. Drag photos to reorder them.
		</p>
	`,
	styles: `
		.grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(min(100%, 7rem), 1fr));
			gap: var(--space-3);
			margin: 0;
			padding: 0;
			list-style: none;
		}
		li {
			position: relative;
			aspect-ratio: 3 / 4;
			border-radius: var(--radius-md);
			overflow: hidden;
			background: var(--color-surface-2);
			border: 2px solid transparent;
			cursor: grab;

			&.main {
				border-color: var(--color-accent);
			}
			img {
				inline-size: 100%;
				block-size: 100%;
				object-fit: cover;
			}
		}
		.tag {
			position: absolute;
			inset-block-start: var(--space-2);
			inset-inline-start: var(--space-2);
		}
		.tools {
			position: absolute;
			inset-block-end: var(--space-2);
			inset-inline-end: var(--space-2);
			display: flex;
			gap: var(--space-1);
		}
		app-photo-editor {
			display: block;
			margin-block-start: var(--space-3);
		}
		.cdk-drag-preview {
			border-radius: var(--radius-md);
			box-shadow: var(--shadow-md);
		}
		.cdk-drag-placeholder {
			opacity: 0.3;
		}
		.hint {
			margin-block-start: var(--space-2);
			font-size: var(--font-size-sm);
		}
	`,
})
export class PhotoManager {
	private readonly profile = inject(ProfileService);
	private readonly api = inject(Api);
	private readonly toasts = inject(ToastService);

	protected readonly photos = this.profile.photos;
	protected readonly busy = signal(false);
	protected readonly max = MAX_PHOTOS;

	constructor() {
		this.profile.loadPhotos().catch((err: unknown) => this.toasts.error(apiErrorMessage(err)));
	}

	protected url(photo: Photo): string {
		return this.api.mediaUrl(photo.image_url) ?? "";
	}

	/** The editor already checked type and size; the server checks them again. */
	protected uploadEdited(file: File): Promise<void> {
		return this.run(() => this.profile.uploadPhoto(file), "Photo added.");
	}

	protected setMain(photo: Photo): Promise<void> {
		return this.run(() => this.profile.setMainPhoto(photo.id), "Profile picture updated.");
	}

	protected remove(photo: Photo): Promise<void> {
		return this.run(() => this.profile.deletePhoto(photo.id), "Photo deleted.");
	}

	protected drop(event: CdkDragDrop<Photo[]>): Promise<void> | undefined {
		if (event.previousIndex === event.currentIndex) return undefined;
		const ordered = [...this.photos()];
		moveItemInArray(ordered, event.previousIndex, event.currentIndex);
		return this.run(() => this.profile.reorderPhotos(ordered), null);
	}

	private async run(task: () => Promise<void>, success: string | null): Promise<void> {
		this.busy.set(true);
		try {
			await task();
			if (success) this.toasts.success(success);
		} catch (err) {
			this.toasts.error(apiErrorMessage(err));
			await this.profile.loadPhotos().catch(() => undefined);
		} finally {
			this.busy.set(false);
		}
	}
}
