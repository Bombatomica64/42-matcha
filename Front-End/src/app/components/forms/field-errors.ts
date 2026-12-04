import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";
import type { ReadonlyFieldState } from "@angular/forms/signals";

/**
 * Error messages of one Signal Forms field, shown once the user has touched it (submitting
 * touches every field). Server errors returned by a submit action land here too.
 */
@Component({
	selector: "app-field-errors",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (messages().length) {
			<ul class="field-errors" [id]="errorId()" role="alert">
				@for (message of messages(); track message) {
					<li>{{ message }}</li>
				}
			</ul>
		}
	`,
	styles: `
		.field-errors {
			margin: 0;
			padding: 0;
			list-style: none;
			color: var(--color-danger);
			font-size: var(--font-size-sm);
		}
	`,
})
export class FieldErrors {
	/** The field, e.g. `[field]="loginForm.password"`. */
	readonly field = input.required<() => ReadonlyFieldState<unknown>>();
	readonly errorId = input<string | null>(null);

	protected readonly messages = computed(() => {
		const state = this.field()();
		if (!state.touched()) return [];
		return [...new Set(state.errors().map((e) => e.message ?? "This value is not valid."))];
	});
}
