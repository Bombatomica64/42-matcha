import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from "@angular/core";

/** A single brushed ensō, the same path as public/favicon.svg. */
export const ENSO_PATH =
	"M62.7 11.0L61.3 9.9L59.9 8.8L58.3 7.8L56.8 6.8L55.1 5.9L53.4 5.1L51.7 4.3L49.9 3.6L48.0 3.2L46.1 3.1L44.3 3.1L42.4 3.2L40.5 3.3L38.6 3.5L36.7 3.8L34.8 4.2L33.0 4.7L31.1 5.2L29.3 5.9L27.5 6.6L25.7 7.4L23.9 8.3L22.2 9.2L20.6 10.2L18.9 11.4L17.4 12.5L15.9 13.8L14.4 15.1L13.0 16.5L11.6 18.0L10.4 19.5L9.2 21.1L8.0 22.7L7.0 24.4L6.0 26.1L5.1 27.9L4.3 29.7L3.6 31.5L2.9 33.4L2.4 35.3L1.9 37.2L1.5 39.2L1.2 41.1L1.0 43.1L0.9 45.0L0.9 47.0L1.0 48.9L1.1 50.9L1.4 52.8L1.7 54.7L2.1 56.6L2.6 58.5L3.1 60.3L3.8 62.1L4.5 63.9L5.3 65.6L6.1 67.3L7.0 68.9L8.0 70.5L9.1 72.0L10.2 73.5L11.3 75.0L12.5 76.3L13.8 77.7L15.1 78.9L16.5 80.1L17.9 81.2L19.3 82.3L20.8 83.3L22.3 84.2L23.8 85.1L25.4 85.9L27.0 86.6L28.5 87.3L30.1 87.9L31.8 88.5L33.4 88.9L35.0 89.4L36.7 89.7L38.3 90.0L40.0 90.3L41.6 90.4L43.2 90.5L44.9 90.6L46.5 90.6L48.1 90.5L49.7 90.4L51.3 90.2L52.9 90.0L54.5 89.7L56.0 89.3L57.5 88.9L59.0 88.4L60.5 87.9L62.0 87.4L63.4 86.8L64.8 86.1L66.2 85.4L67.5 84.6L68.9 83.8L70.1 83.0L71.4 82.1L72.6 81.1L73.8 80.2L74.9 79.1L76.0 78.1L77.0 77.0L78.1 75.9L79.0 74.7L79.9 73.5L80.8 72.3L81.7 71.0L82.4 69.8L83.2 68.4L83.9 67.1L84.5 65.7L85.1 64.4L85.6 62.9L86.1 61.5L86.5 60.1L86.9 58.6L87.2 57.2L87.5 55.7L87.7 54.2L87.8 52.7L87.9 51.2L88.0 49.7L87.9 48.2L87.8 46.7L87.7 45.2L87.6 43.7L87.3 42.2L87.1 40.7L86.7 39.2L86.3 37.7L85.9 36.3L85.4 34.8L84.8 33.4L84.2 32.0L83.5 30.7L82.9 31.0L83.5 32.4L84.2 33.7L84.7 35.1L85.2 36.5L85.7 38.0L86.1 39.4L86.4 40.9L86.7 42.3L86.9 43.8L87.0 45.3L87.0 46.7L87.0 48.2L86.9 49.7L86.7 51.2L86.5 52.6L86.2 54.0L85.9 55.4L85.5 56.8L85.0 58.2L84.5 59.5L84.0 60.8L83.3 62.1L82.7 63.4L82.0 64.6L81.2 65.8L80.4 66.9L79.6 68.0L78.7 69.1L77.8 70.1L76.8 71.1L75.8 72.0L74.8 72.9L73.8 73.7L72.7 74.5L71.6 75.3L70.5 76.0L69.3 76.6L68.2 77.2L67.0 77.8L65.8 78.3L64.6 78.8L63.4 79.2L62.1 79.5L60.9 79.8L59.7 80.1L58.4 80.3L57.2 80.5L55.9 80.6L54.7 80.7L53.5 80.7L52.2 80.7L51.0 80.6L49.8 80.5L48.6 80.3L47.4 80.1L46.2 79.9L45.1 79.6L43.9 79.2L42.8 78.9L41.7 78.4L40.6 78.0L39.5 77.5L38.5 76.9L37.5 76.4L36.5 75.8L35.6 75.1L34.6 74.4L33.7 73.7L32.9 73.0L32.0 72.2L31.2 71.4L30.5 70.5L29.8 69.7L29.1 68.8L28.4 67.9L27.8 67.0L27.2 66.0L26.7 65.1L26.1 64.1L25.7 63.1L25.2 62.1L24.8 61.1L24.4 60.1L24.1 59.0L23.8 58.0L23.6 56.9L23.4 55.8L23.2 54.8L23.1 53.7L23.0 52.6L22.9 51.6L22.9 50.5L22.9 49.4L23.0 48.3L23.1 47.3L23.3 46.2L23.4 45.2L23.7 44.1L23.9 43.1L24.2 42.0L24.5 41.0L24.9 40.0L25.3 39.0L25.7 38.1L26.2 37.1L26.7 36.1L27.3 35.2L27.8 34.3L28.5 33.4L29.1 32.5L29.8 31.7L30.5 30.9L31.2 30.1L32.0 29.3L32.8 28.6L33.6 27.9L34.5 27.2L35.3 26.5L36.2 25.9L37.2 25.3L38.1 24.7L39.1 24.2L40.1 23.8L41.2 23.3L42.2 22.9L43.3 22.5L44.3 22.2L45.4 22.0L46.5 21.7L47.7 21.5L48.8 21.4L49.9 21.1L51.1 20.6L52.3 20.2L53.5 19.8L54.8 19.4L56.1 19.1L57.4 18.9L58.8 18.7L60.2 18.6Z";

let nextMaskId = 0;

/**
 * The Matcha mark (ensō) with the wordmark in Mincho. Decorative: label the surrounding link.
 * The ensō is brushed in once when the page loads, and again whenever the pointer comes back to
 * it, like a calligrapher redrawing the circle. A mask traces the stroke along the brush's path.
 */
@Component({
	selector: "app-brand",
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { "(mouseenter)": "rebrush()" },
	template: `
		<svg class="enso" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
			<defs>
				<mask [attr.id]="maskId" maskUnits="userSpaceOnUse">
					<circle
						#brush
						class="brush"
						cx="50"
						cy="50"
						r="37"
						pathLength="1"
						transform="rotate(-72 50 50) scale(1 -1) translate(0 -100)"
					/>
				</mask>
			</defs>
			<path [attr.d]="enso" [attr.mask]="'url(#' + maskId + ')'" />
		</svg>
		@if (wordmark()) {
			<span class="wordmark">Matcha</span>
		}
	`,
	styles: `
		:host {
			display: inline-flex;
			align-items: center;
			gap: 0.5em;
		}
		.enso {
			inline-size: 1.6em;
			block-size: 1.6em;
			fill: var(--color-accent);
		}
		.brush {
			fill: none;
			stroke: #fff;
			stroke-width: 28;
			stroke-dasharray: 1 1;
			stroke-dashoffset: 1;
			animation: brush 0.9s var(--ease-brush) 0.1s forwards;
		}
		@keyframes brush {
			to {
				stroke-dashoffset: 0;
			}
		}
		.wordmark {
			font-family: var(--font-display);
			font-weight: 500;
			letter-spacing: 0.02em;
			line-height: 1;
		}
		@media (prefers-reduced-motion: reduce) {
			.brush {
				animation: none;
				stroke-dashoffset: 0;
			}
		}
	`,
})
export class Brand {
	readonly wordmark = input(true);
	protected readonly enso = ENSO_PATH;
	/** Unique per instance: two masks with one id would make every ensō use the first. */
	protected readonly maskId = `brand-brush-${nextMaskId++}`;
	private readonly brush = viewChild.required<ElementRef<SVGCircleElement>>("brush");
	private stroke: Animation | null = null;

	/** Redraw the ensō, unless it is still being drawn or the visitor prefers less motion. */
	protected rebrush(): void {
		const circle = this.brush().nativeElement;
		if (typeof circle.animate !== "function") return;
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		if (circle.getAnimations().some((a) => a.playState === "running")) return;
		this.stroke?.cancel();
		this.stroke = circle.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
			duration: 700,
			easing: "cubic-bezier(0.55, 0.1, 0.35, 1)",
			fill: "forwards",
		});
	}
}
