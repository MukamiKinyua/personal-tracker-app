import { describe, expect, it } from "vitest";
import { cropPlacement, dragCrop, fitCrop, isWhole, MIN_SIDE, readCrop, saveCrop, squareCrop, WHOLE } from "./photoCrop";

describe("crops", () => {
  it("stay inside the picture and at least the smallest size", () => {
    expect(fitCrop({ x: 0.9, y: -0.2, w: 0.5, h: 0.001 })).toEqual({ x: 0.5, y: 0, w: 0.5, h: MIN_SIDE });
    expect(fitCrop({ x: 0, y: 0, w: 2, h: 2 })).toEqual(WHOLE);
  });

  it("are saved with the shape of the part shown, or not at all when whole", () => {
    expect(saveCrop({ x: 0.25, y: 0, w: 0.5, h: 1 }, 4000, 3000)).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1, ratio: 0.6667 });
    expect(saveCrop(WHOLE, 4000, 3000)).toBeUndefined();
    expect(saveCrop({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 0, 0)).toBeUndefined();
  });

  it("read back only when sound", () => {
    expect(readCrop({ x: 0.1, y: 0.2, w: 0.5, h: 0.5, ratio: 1.3333 })).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.5, ratio: 1.3333 });
    expect(readCrop(undefined)).toBeUndefined();
    expect(readCrop({ x: 0.1, y: 0.2, w: 0.5, h: 0.5 })).toBeUndefined();
    expect(readCrop({ x: "0", y: 0, w: 0.5, h: 0.5, ratio: 1 })).toBeUndefined();
    expect(readCrop({ x: 0, y: 0, w: 1, h: 1, ratio: 1.5 })).toBeUndefined();
    expect(readCrop({ x: 0.1, y: 0.1, w: 0.5, h: 0.5, ratio: -1 })).toBeUndefined();
    expect(isWhole(undefined)).toBe(true);
  });

  it("make a true square in pixels, around the middle", () => {
    // A 4000 x 2000 picture: a square is half as wide (as a share) as it is tall.
    expect(squareCrop(WHOLE, 4000, 2000)).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
    expect(squareCrop(WHOLE, 2000, 4000)).toEqual({ x: 0, y: 0.25, w: 1, h: 0.5 });
  });
});

describe("dragging", () => {
  const start = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };

  it("moves the whole frame but not off the picture", () => {
    expect(dragCrop(start, "move", 0.1, -0.05)).toEqual({ x: 0.3, y: 0.15, w: 0.4, h: 0.4 });
    expect(dragCrop(start, "move", 0.9, 0.9)).toEqual({ x: 0.6, y: 0.6, w: 0.4, h: 0.4 });
  });

  it("resizes from a corner, keeping the opposite corner still", () => {
    expect(dragCrop(start, "se", 0.1, 0.2)).toEqual({ x: 0.2, y: 0.2, w: 0.5, h: 0.6 });
    expect(dragCrop(start, "nw", -0.1, 0.1)).toEqual({ x: 0.1, y: 0.3, w: 0.5, h: 0.3 });
    expect(dragCrop(start, "ne", 0.5, -0.5)).toEqual({ x: 0.2, y: 0, w: 0.8, h: 0.6 });
    expect(dragCrop(start, "sw", 0.5, 0)).toEqual({ x: 0.55, y: 0.2, w: MIN_SIDE, h: 0.4 });
  });

  it("keeps a square square while resizing", () => {
    // Picture twice as wide as tall: square means h = 2 * w.
    const sq = { x: 0.1, y: 0.1, w: 0.2, h: 0.4 };
    const out = dragCrop(sq, "se", 0.2, 0.05, true, 2);
    expect(out.h).toBeCloseTo(out.w * 2, 3);
    expect(out.x).toBe(0.1);
    expect(out.y).toBe(0.1);
  });
});

describe("showing a crop", () => {
  it("places the whole picture so only the crop shows", () => {
    expect(cropPlacement({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 })).toEqual({ width: "200%", height: "400%", left: "-50%", top: "-200%" });
  });
});
