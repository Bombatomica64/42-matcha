import {
	applyMatrix,
	centeredAspectCrop,
	fitWithin,
	moveCrop,
	orientationMatrix,
	orientedSize,
	resizeCrop,
	rotateBy,
} from "./photo-geometry";

describe("photo-geometry", () => {
	const src = { width: 400, height: 200 };

	it("swaps width and height for quarter turns", () => {
		expect(orientedSize(src, 90)).toEqual({ width: 200, height: 400 });
		expect(orientedSize(src, 180)).toEqual(src);
		expect(rotateBy(0, -90)).toBe(270);
		expect(rotateBy(270, 90)).toBe(0);
	});

	it("maps source corners onto the rotated and flipped canvas", () => {
		const cw = orientationMatrix(src, { rotation: 90, flipH: false, flipV: false });
		// Clockwise: the top-left corner ends up top-right, the bottom-left top-left.
		expect(applyMatrix(cw, 0, 0)).toEqual({ x: 200, y: 0 });
		expect(applyMatrix(cw, 0, 200)).toEqual({ x: 0, y: 0 });
		expect(applyMatrix(cw, 400, 200)).toEqual({ x: 0, y: 400 });

		const mirrored = orientationMatrix(src, { rotation: 0, flipH: true, flipV: false });
		expect(applyMatrix(mirrored, 0, 0)).toEqual({ x: 400, y: 0 });

		const half = orientationMatrix(src, { rotation: 180, flipH: false, flipV: false });
		expect(applyMatrix(half, 0, 0)).toEqual({ x: 400, y: 200 });
	});

	it("keeps the crop inside the image and at the chosen aspect", () => {
		const square = centeredAspectCrop(src, 1);
		expect(square).toEqual({ x: 100, y: 0, width: 200, height: 200 });

		expect(moveCrop(square, 500, -50, src)).toEqual({ x: 200, y: 0, width: 200, height: 200 });

		const grown = resizeCrop({ x: 0, y: 0, width: 100, height: 100 }, 1000, 10, src, 1);
		expect(grown).toEqual({ x: 0, y: 0, width: 200, height: 200 });

		const shrunk = resizeCrop({ x: 0, y: 0, width: 100, height: 100 }, -500, -500, src, null, 32);
		expect(shrunk).toEqual({ x: 0, y: 0, width: 32, height: 32 });
	});

	it("only scales exports down", () => {
		expect(fitWithin({ width: 4000, height: 2000 }, 2000)).toEqual({ width: 2000, height: 1000 });
		expect(fitWithin({ width: 300, height: 100 }, 2000)).toEqual({ width: 300, height: 100 });
	});
});
