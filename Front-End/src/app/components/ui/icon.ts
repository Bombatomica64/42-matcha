import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

const circle = (cx: number, cy: number, r: number): string =>
	`M${cx + r} ${cy}a${r} ${r} 0 1 1-${2 * r} 0 ${r} ${r} 0 0 1 ${2 * r} 0z`;

/** Stroke icons (paths after Feather Icons, MIT licence), 24x24 viewBox. */
const ICONS = {
	compass: [circle(12, 12, 10), "M16.24 7.76l-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12z"],
	search: [circle(11, 11, 8), "M21 21l-4.35-4.35"],
	chat: [
		"M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z",
	],
	user: ["M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2", circle(12, 7, 4)],
	users: [
		"M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2",
		circle(9, 7, 4),
		"M23 21v-2a4 4 0 0 0-3-3.87",
		"M16 3.13a4 4 0 0 1 0 7.75",
	],
	bell: ["M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9", "M13.73 21a2 2 0 0 1-3.46 0"],
	logout: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "M16 17l5-5-5-5", "M21 12H9"],
	heart: [
		"M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z",
	],
	x: ["M18 6L6 18", "M6 6l12 12"],
	check: ["M20 6L9 17l-5-5"],
	pin: ["M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z", circle(12, 10, 3)],
	star: ["M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"],
	flag: ["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"],
	block: [circle(12, 12, 10), "M4.93 4.93l14.14 14.14"],
	map: ["M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z", "M8 2v16", "M16 6v16"],
	calendar: ["M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M16 2v4", "M8 2v4", "M3 10h18"],
	grid: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M14 14h7v7h-7z", "M3 14h7v7H3z"],
	cards: ["M12 2L2 7l10 5 10-5-10-5z", "M2 17l10 5 10-5", "M2 12l10 5 10-5"],
	undo: ["M1 4v6h6", "M3.51 15a9 9 0 1 0 2.13-9.36L1 10"],
	trash: ["M3 6h18", "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6", "M10 11v6", "M14 11v6", "M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"],
	camera: [
		"M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z",
		circle(12, 13, 4),
	],
	eye: ["M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z", circle(12, 12, 3)],
	send: ["M22 2L11 13", "M22 2l-7 20-4-9-9-4 20-7z"],
	plus: ["M12 5v14", "M5 12h14"],
	back: ["M19 12H5", "M12 19l-7-7 7-7"],
	filter: ["M4 21v-7", "M4 10V3", "M12 21v-9", "M12 8V3", "M20 21v-5", "M20 12V3", "M1 14h6", "M9 8h6", "M17 16h6"],
	gps: [circle(12, 12, 10), "M22 12h-4", "M6 12H2", "M12 6V2", "M12 22v-4"],
	sun: [
		circle(12, 12, 5),
		"M12 1v2",
		"M12 21v2",
		"M4.22 4.22l1.42 1.42",
		"M18.36 18.36l1.42 1.42",
		"M1 12h2",
		"M21 12h2",
		"M4.22 19.78l1.42-1.42",
		"M18.36 5.64l1.42-1.42",
	],
	moon: ["M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICONS;

/** Inline SVG icon. Decorative: give the surrounding control an accessible name. */
@Component({
	selector: "app-icon",
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<svg
			viewBox="0 0 24 24"
			[attr.width]="size()"
			[attr.height]="size()"
			[attr.fill]="filled() ? 'currentColor' : 'none'"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
			focusable="false"
		>
			@for (d of paths(); track $index) {
				<path [attr.d]="d" />
			}
		</svg>
	`,
	styles: `
		:host {
			display: inline-flex;
			flex-shrink: 0;
		}
	`,
})
export class Icon {
	readonly name = input.required<IconName>();
	readonly size = input(20);
	readonly filled = input(false);
	protected readonly paths = computed(() => ICONS[this.name()]);
}
