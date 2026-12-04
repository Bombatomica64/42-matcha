import { ChangeDetectionStrategy, Component } from "@angular/core";
import { RouterLink } from "@angular/router";

/** Placeholder until suggestions land in the next pull request. */
@Component({
	selector: "app-discover",
	imports: [RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="page">
			<h1>Discover</h1>
			<p class="muted">Suggestions are coming soon. Meanwhile, <a routerLink="/profile">complete your profile</a>.</p>
		</section>
	`,
})
export class Discover {}
