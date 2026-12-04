import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from "@angular/core";
import { debounce, form, FormField, FormRoot, required, submit, validate } from "@angular/forms/signals";
import type { Hashtag } from "../../../types/matcha";
import { apiErrorMessage } from "../../services/api";
import { ProfileService } from "../../services/profile";
import { ToastService } from "../../services/toast";
import { FieldErrors } from "../forms/field-errors";
import { normaliseTag, TAG_PATTERN } from "../forms/rules";
import { Icon } from "../ui/icon";

/** The user's interest tags: #tag chips, autocomplete on existing tags, add and remove. */
@Component({
	selector: "app-tag-editor",
	imports: [FormField, FormRoot, FieldErrors, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<ul class="chips" aria-label="Your tags">
			@for (tag of tags(); track tag) {
				<li class="chip accent">
					#{{ tag }}
					<button
						type="button"
						class="remove"
						[attr.aria-label]="'Remove #' + tag"
						[disabled]="busy()"
						(click)="remove(tag)"
					>
						<app-icon name="x" [size]="14" />
					</button>
				</li>
			} @empty {
				<li class="muted">No tags yet.</li>
			}
		</ul>

		<form class="add" [formRoot]="tagForm" novalidate autocomplete="off">
			<div class="field">
				<label for="new-tag">Add a tag</label>
				<div class="combo">
					<input
						id="new-tag"
						role="combobox"
						aria-autocomplete="list"
						aria-controls="tag-suggestions"
						[attr.aria-expanded]="suggestions().length > 0"
						placeholder="#vegan"
						[formField]="tagForm.name"
						(keydown.escape)="suggestions.set([])"
					/>
					<button type="submit" class="btn" [disabled]="busy()">
						<app-icon name="plus" [size]="16" /> Add
					</button>
				</div>
				@if (suggestions().length) {
					<ul id="tag-suggestions" class="suggestions" role="listbox">
						@for (s of suggestions(); track s.id) {
							<li role="option" [attr.aria-selected]="false">
								<button type="button" (click)="pick(s)">#{{ s.name }}</button>
							</li>
						}
					</ul>
				}
				<span class="hint">Lower-case letters, digits and underscores, up to 30.</span>
				<app-field-errors [field]="tagForm.name" />
			</div>
		</form>
	`,
	styles: `
		:host {
			display: grid;
			gap: var(--space-3);
		}
		.chips {
			margin: 0;
			padding: 0;
			list-style: none;
		}
		.remove {
			display: inline-grid;
			place-items: center;
			padding: 0;
			border: 0;
			background: none;
			color: inherit;
			cursor: pointer;
		}
		.combo {
			display: flex;
			gap: var(--space-2);
		}
		.field {
			position: relative;
		}
		.suggestions {
			position: absolute;
			inset-inline: 0;
			inset-block-start: 4.6rem;
			z-index: 10;
			margin: 0;
			padding: var(--space-1);
			list-style: none;
			background: var(--color-surface);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm);
			box-shadow: var(--shadow-md);

			button {
				inline-size: 100%;
				padding: var(--space-2) var(--space-3);
				border: 0;
				border-radius: var(--radius-sm);
				background: none;
				color: inherit;
				font: inherit;
				text-align: start;
				cursor: pointer;

				&:hover,
				&:focus-visible {
					background: var(--color-surface-2);
				}
			}
		}
	`,
})
export class TagEditor {
	private readonly profile = inject(ProfileService);
	private readonly toasts = inject(ToastService);
	protected readonly tags = computed(() => this.profile.profile()?.hashtags ?? []);
	protected readonly busy = signal(false);
	protected readonly suggestions = signal<Hashtag[]>([]);

	protected readonly tagForm = form(
		signal({ name: "" }),
		(p) => {
			debounce(p.name, 250);
			required(p.name, { message: "Type a tag." });
			validate(p.name, ({ value }) =>
				value() && !TAG_PATTERN.test(normaliseTag(value()))
					? { kind: "tag", message: "Use lower-case letters, digits and underscores (up to 30)." }
					: undefined,
			);
			validate(p.name, ({ value }) =>
				this.tags().includes(normaliseTag(value())) ? { kind: "duplicate", message: "You already have this tag." } : undefined,
			);
		},
		{
			submission: {
				action: async (f) => {
					const name = normaliseTag(f.name().value());
					this.busy.set(true);
					try {
						await this.profile.addTag(name);
						f().reset({ name: "" });
						this.suggestions.set([]);
						return undefined;
					} catch (err) {
						return { kind: "server", message: apiErrorMessage(err), fieldTree: f.name };
					} finally {
						this.busy.set(false);
					}
				},
			},
		},
	);

	constructor() {
		let request = 0;
		effect(() => {
			const prefix = normaliseTag(this.tagForm.name().value());
			const id = ++request;
			if (!prefix || !TAG_PATTERN.test(prefix)) {
				this.suggestions.set([]);
				return;
			}
			this.profile
				.searchTags(prefix)
				.then((found) => {
					if (id !== request) return;
					const mine = new Set(this.tags());
					this.suggestions.set(found.filter((t) => !mine.has(t.name) && t.name !== prefix));
				})
				.catch(() => this.suggestions.set([]));
		});
	}

	protected pick(tag: Hashtag): void {
		this.tagForm.name().value.set(tag.name);
		this.suggestions.set([]);
		void submit(this.tagForm);
	}

	protected async remove(tag: string): Promise<void> {
		this.busy.set(true);
		try {
			await this.profile.removeTag(tag);
		} catch (err) {
			this.toasts.error(apiErrorMessage(err));
		} finally {
			this.busy.set(false);
		}
	}
}
