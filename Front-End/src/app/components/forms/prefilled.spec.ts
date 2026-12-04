import { DOCUMENT } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { prefilled } from "./prefilled";

describe("prefilled", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	function read(id: string): string {
		return TestBed.runInInjectionContext(() => prefilled(id));
	}

	it("returns what is already typed in the server-rendered input", () => {
		document.body.innerHTML = '<input id="email" value="ada@example.com">';
		expect(read("email")).toBe("ada@example.com");
	});

	it("returns an empty string when there is no such element", () => {
		expect(read("nope")).toBe("");
	});

	it("ignores elements that are not inputs", () => {
		document.body.innerHTML = '<div id="email">text</div>';
		expect(read("email")).toBe("");
	});

	it("reads from the injected document", () => {
		const doc = TestBed.inject(DOCUMENT);
		const input = doc.createElement("input");
		input.id = "x";
		input.value = "typed";
		doc.body.appendChild(input);
		expect(read("x")).toBe("typed");
	});
});
