import { ChangeDetectionStrategy, Component, input, output, signal } from "@angular/core";
import { form, FormField, FormRoot, max, min, submit, validate } from "@angular/forms/signals";
import type { GeoPoint } from "../../../types/matcha";
import { FieldErrors } from "../forms/field-errors";
import { MAX_AGE, MIN_AGE, normaliseTag, TAG_PATTERN } from "../forms/rules";
import { MapComponent } from "../map/map";
import { Icon } from "../ui/icon";
import { type BrowseCriteria, DEFAULT_ORDER, EMPTY_CRITERIA, parseTags, rangeProblem, SORTS } from "./browse-query";

/**
 * Sort and filter controls shared by Discover and Search. With `withLocation`, it also edits
 * the search origin (a point on the map) and radius.
 */
@Component({
	selector: "app-browse-filters",
	imports: [FormField, FormRoot, FieldErrors, MapComponent, Icon],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<form [formRoot]="filters" novalidate>
			<div class="sort-row">
				<div class="field">
					<label for="sort">Sort by</label>
					<select id="sort" [formField]="filters.sort" (change)="onSortChange()">
						@for (s of sorts; track s.value) {
							<option [value]="s.value">{{ s.label }}</option>
						}
					</select>
				</div>
				<div class="field">
					<label for="order">Order</label>
					<select id="order" [formField]="filters.order" (change)="applyNow()">
						<option value="asc">Ascending</option>
						<option value="desc">Descending</option>
					</select>
				</div>
			</div>

			<details [open]="withLocation() || expanded()">
				<summary><app-icon name="filter" [size]="16" /> {{ withLocation() ? "Criteria" : "Filters" }}</summary>
				<div class="grid">
					<fieldset>
						<legend>Age</legend>
						<div class="pair">
							<input aria-label="Minimum age" type="number" inputmode="numeric" placeholder="From" [formField]="filters.ageMin" />
							<input aria-label="Maximum age" type="number" inputmode="numeric" placeholder="To" [formField]="filters.ageMax" />
						</div>
						<app-field-errors [field]="filters.ageMin" />
						<app-field-errors [field]="filters.ageMax" />
					</fieldset>
					<fieldset>
						<legend>Fame rating (0 to 5)</legend>
						<div class="pair">
							<input aria-label="Minimum fame" type="number" step="0.1" placeholder="From" [formField]="filters.minFame" />
							<input aria-label="Maximum fame" type="number" step="0.1" placeholder="To" [formField]="filters.maxFame" />
						</div>
						<app-field-errors [field]="filters.minFame" />
						<app-field-errors [field]="filters.maxFame" />
					</fieldset>
					@if (!withLocation()) {
						<div class="field">
							<label for="maxDistance">Within (km)</label>
							<input id="maxDistance" type="number" inputmode="numeric" placeholder="Any distance" [formField]="filters.maxDistance" />
							<app-field-errors [field]="filters.maxDistance" />
						</div>
					}
					<div class="field">
						<label for="minCommonTags">Common tags, at least</label>
						<input id="minCommonTags" type="number" inputmode="numeric" placeholder="0" [formField]="filters.minCommonTags" />
						<app-field-errors [field]="filters.minCommonTags" />
					</div>
					<div class="field wide">
						<label for="tags">Interests</label>
						<input id="tags" placeholder="#vegan, #geek" [formField]="filters.tags" />
						<span class="hint">Profiles with at least one of these tags.</span>
						@if (tagList().length) {
							<span class="chips">
								@for (t of tagList(); track t) {
									<span class="chip accent">#{{ t }}</span>
								}
							</span>
						}
						<app-field-errors [field]="filters.tags" />
					</div>
					@if (withLocation()) {
						<div class="field wide">
							<span class="label">Location</span>
							<span class="hint">Click the map to choose the centre of the search.</span>
							<app-map data-testid="search-location-map" [point]="point()" [radiusKm]="filters.radius().value()" height="16rem" (pointChange)="setPoint($event)" />
							<div class="pair">
								<label for="radius">Radius (km)</label>
								<input id="radius" type="number" inputmode="numeric" placeholder="50" [formField]="filters.radius" />
								@if (point()) {
									<button type="button" class="btn ghost small" (click)="setPoint(null)">Clear location</button>
								}
							</div>
							<app-field-errors [field]="filters.radius" />
						</div>
					}
				</div>
				<div class="actions" [class.pinned]="expanded()">
					<button type="submit" class="btn primary">{{ withLocation() ? "Search" : "Apply filters" }}</button>
					<button type="button" class="btn ghost" (click)="reset()">Reset</button>
				</div>
			</details>
		</form>
	`,
	styles: `
		form {
			display: grid;
			gap: var(--space-3);
		}
		.sort-row {
			display: flex;
			flex-wrap: wrap;
			gap: var(--space-3);

			.field {
				flex: 1 1 10rem;
			}
		}
		details {
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface);
		}
		summary {
			display: flex;
			align-items: center;
			gap: var(--space-2);
			padding: var(--space-3) var(--space-4);
			font-weight: 700;
			cursor: pointer;
		}
		.grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
			gap: var(--space-4);
			padding: 0 var(--space-4) var(--space-4);
		}
		.wide {
			grid-column: 1 / -1;
		}
		fieldset {
			display: grid;
			gap: var(--space-1);
			margin: 0;
			padding: 0;
			border: 0;
			min-inline-size: 0;
		}
		legend {
			padding: 0;
			margin-block-end: var(--space-1);
			font-weight: 700;
			font-size: var(--font-size-sm);
		}
		.pair {
			display: flex;
			align-items: center;
			gap: var(--space-2);

			input {
				flex: 1;
				min-inline-size: 0;
			}
		}
		fieldset input,
		.pair input {
			min-block-size: 2.5rem;
			padding: var(--space-2) var(--space-3);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm);
			background: var(--color-surface);
			color: inherit;
			font: inherit;
		}
		.actions {
			display: flex;
			gap: var(--space-2);
			padding: 0 var(--space-4) var(--space-4);
		}
		/* In a sheet the filters scroll; the buttons stay at the bottom, always reachable. */
		.actions.pinned {
			position: sticky;
			inset-block-end: 0;
			z-index: 1;
			padding-block-start: var(--space-3);
			background: var(--color-surface);
			border-block-start: 1px solid var(--color-border);
		}
	`,
})
export class BrowseFilters {
	readonly withLocation = input(false);
	/** "Apply filters" went through (valid criteria); a sort change does not emit it. */
	readonly confirmed = output<void>();
	private sortChanging = false;
	/** Show the filters unfolded, e.g. inside a sheet that exists only to hold them. */
	readonly expanded = input(false);
	readonly applied = output<BrowseCriteria>();

	protected readonly sorts = SORTS;
	protected readonly point = signal<GeoPoint | null>(null);

	private readonly model = signal<BrowseCriteria>({ ...EMPTY_CRITERIA });
	protected readonly tagList = signal<string[]>([]);

	protected readonly filters = form(
		this.model,
		(p) => {
			min(p.ageMin, MIN_AGE, { message: `Members are at least ${MIN_AGE}.` });
			max(p.ageMin, MAX_AGE, { message: `At most ${MAX_AGE}.` });
			min(p.ageMax, MIN_AGE, { message: `Members are at least ${MIN_AGE}.` });
			max(p.ageMax, MAX_AGE, { message: `At most ${MAX_AGE}.` });
			validate(p.ageMax, ({ value, valueOf }) => {
				const problem = rangeProblem(valueOf(p.ageMin), value(), "age");
				return problem ? { kind: "range", message: problem } : undefined;
			});
			min(p.minFame, 0, { message: "Fame goes from 0 to 5." });
			max(p.minFame, 5, { message: "Fame goes from 0 to 5." });
			min(p.maxFame, 0, { message: "Fame goes from 0 to 5." });
			max(p.maxFame, 5, { message: "Fame goes from 0 to 5." });
			validate(p.maxFame, ({ value, valueOf }) => {
				const problem = rangeProblem(valueOf(p.minFame), value(), "fame");
				return problem ? { kind: "range", message: problem } : undefined;
			});
			min(p.maxDistance, 1, { message: "Use at least 1 km." });
			max(p.maxDistance, 20000, { message: "That is further than the other side of the Earth." });
			min(p.minCommonTags, 0, { message: "Use 0 or more." });
			max(p.minCommonTags, 50, { message: "Use 50 or fewer." });
			min(p.radius, 1, { message: "Use at least 1 km." });
			max(p.radius, 20000, { message: "That is further than the other side of the Earth." });
			validate(p.tags, ({ value }) => {
				const invalid = value()
					.split(/[\s,]+/)
					.map(normaliseTag)
					.filter((t) => t !== "" && !TAG_PATTERN.test(t));
				return invalid.length
					? { kind: "tags", message: "Tags use lower-case letters, digits and underscores." }
					: undefined;
			});
		},
		{
			submission: {
				action: async (f) => {
					const criteria = f().value();
					this.tagList.set(parseTags(criteria.tags));
					this.applied.emit(criteria);
					if (!this.sortChanging) this.confirmed.emit();
					return undefined;
				},
			},
		},
	);

	protected onSortChange(): void {
		const sort = this.filters.sort().value();
		this.filters.order().value.set(DEFAULT_ORDER[sort]);
		this.applyNow();
	}

	/** Sorting applies as soon as it changes, without counting as the "Apply filters" press. */
	protected async applyNow(): Promise<void> {
		this.sortChanging = true;
		try {
			await submit(this.filters);
		} finally {
			this.sortChanging = false;
		}
	}

	protected setPoint(point: GeoPoint | null): void {
		this.point.set(point);
		this.model.update((m) => ({
			...m,
			lat: point?.latitude ?? null,
			lng: point?.longitude ?? null,
			radius: point ? (m.radius ?? 50) : m.radius,
		}));
	}

	protected reset(): void {
		this.point.set(null);
		this.filters().reset({ ...EMPTY_CRITERIA });
		this.applyNow();
	}
}
