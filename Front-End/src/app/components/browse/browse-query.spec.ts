import { toHttpParams } from "../../services/api";
import { buildBrowseQuery, EMPTY_CRITERIA, parseTags, rangeProblem } from "./browse-query";

describe("buildBrowseQuery", () => {
	it("sends only the page and sort for empty criteria", () => {
		expect(buildBrowseQuery(EMPTY_CRITERIA, 1, 24)).toEqual({ page: 1, limit: 24, sort: "score" });
	});

	it("omits the order when it is the sort's default and sends it otherwise", () => {
		expect(buildBrowseQuery({ ...EMPTY_CRITERIA, sort: "distance", order: "asc" }, 1, 24)["order"]).toBeUndefined();
		expect(buildBrowseQuery({ ...EMPTY_CRITERIA, sort: "distance", order: "desc" }, 1, 24)["order"]).toBe("desc");
	});

	it("keeps set filters, including zero, and drops empty ones", () => {
		const q = buildBrowseQuery({ ...EMPTY_CRITERIA, ageMin: 25, ageMax: null, minFame: 0, minCommonTags: 2 }, 2, 24);
		expect(q).toEqual({ page: 2, limit: 24, sort: "score", ageMin: 25, minFame: 0, minCommonTags: 2 });
	});

	it("sends tags comma-separated", () => {
		const q = buildBrowseQuery({ ...EMPTY_CRITERIA, tags: "#Vegan, geek  geek" }, 1, 24);
		expect(toHttpParams(q).get("tags")).toBe("vegan,geek");
	});

	it("sends the location criterion only with both coordinates", () => {
		expect(buildBrowseQuery({ ...EMPTY_CRITERIA, lat: 45.1, lng: null, radius: 10 }, 1, 24)["lat"]).toBeUndefined();
		const q = buildBrowseQuery({ ...EMPTY_CRITERIA, lat: 45.1, lng: 7.6, radius: 10 }, 1, 24);
		expect([q["lat"], q["lng"], q["radius"]]).toEqual([45.1, 7.6, 10]);
	});
});

describe("parseTags", () => {
	it("drops invalid names", () => {
		expect(parseTags("ok, #, Bad-Tag, also_ok")).toEqual(["ok", "also_ok"]);
	});
});

describe("rangeProblem", () => {
	it("flags an inverted range only", () => {
		expect(rangeProblem(30, 20, "age")).toContain("age");
		expect(rangeProblem(20, 30, "age")).toBeNull();
		expect(rangeProblem(null, 30, "age")).toBeNull();
	});
});
