import { afterNextRender, DestroyRef, Directive, ElementRef, inject, output } from "@angular/core";

/** Emits when the element scrolls into view: the trigger for infinite scroll. */
@Directive({ selector: "[appInView]" })
export class InView {
	readonly appInView = output<void>();

	constructor() {
		const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
		const destroyRef = inject(DestroyRef);
		afterNextRender(() => {
			if (typeof IntersectionObserver === "undefined") return;
			const observer = new IntersectionObserver(
				(entries) => {
					if (entries.some((e) => e.isIntersecting)) this.appInView.emit();
				},
				{ rootMargin: "400px 0px" },
			);
			observer.observe(el);
			destroyRef.onDestroy(() => observer.disconnect());
		});
	}
}
