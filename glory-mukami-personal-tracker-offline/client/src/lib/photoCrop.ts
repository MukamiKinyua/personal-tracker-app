// A crop is the part of a picture to show, as shares of its width and height
// (0 to 1), so it fits the picture at any size. The picture itself is never
// changed; clearing the crop shows it whole again.

export type Crop = { x: number; y: number; w: number; h: number };
/** A crop as saved on a photo, with the width-to-height shape of the part shown. */
export type SavedCrop = Crop & { ratio: number };

/** Smallest crop side, as a share of the picture. */
export const MIN_SIDE = 0.05;

export const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 };

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const round = (n: number) => Math.round(n * 10000) / 10000;

/** Keeps a crop inside the picture and at least the smallest size. */
export function fitCrop(crop: Crop): Crop {
  const w = clamp(crop.w, MIN_SIDE, 1);
  const h = clamp(crop.h, MIN_SIDE, 1);
  return { x: round(clamp(crop.x, 0, 1 - w)), y: round(clamp(crop.y, 0, 1 - h)), w: round(w), h: round(h) };
}

/** True when a crop shows (almost) the whole picture. */
export const isWhole = (crop: Crop | undefined) =>
  !crop || (crop.x <= 0.001 && crop.y <= 0.001 && crop.w >= 0.999 && crop.h >= 0.999);

/** A saved crop, or undefined when it's missing, broken or whole. */
export function readCrop(value: unknown): SavedCrop | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { x, y, w, h, ratio } = value as Record<string, unknown>;
  if (![x, y, w, h, ratio].every(n => typeof n === "number" && Number.isFinite(n))) return undefined;
  if ((ratio as number) <= 0) return undefined;
  const crop = fitCrop({ x: x as number, y: y as number, w: w as number, h: h as number });
  return isWhole(crop) ? undefined : { ...crop, ratio: round(ratio as number) };
}

/** The crop to save for a picture of this size, or undefined to show it whole. */
export function saveCrop(crop: Crop, width: number, height: number): SavedCrop | undefined {
  const fitted = fitCrop(crop);
  if (isWhole(fitted) || !width || !height) return undefined;
  return { ...fitted, ratio: round((fitted.w * width) / (fitted.h * height)) };
}

/** The largest square (in real pixels) inside the crop, kept around its middle. */
export function squareCrop(crop: Crop, width: number, height: number): Crop {
  const side = Math.min(crop.w * width, crop.h * height);
  const w = side / width;
  const h = side / height;
  return fitCrop({ x: crop.x + (crop.w - w) / 2, y: crop.y + (crop.h - h) / 2, w, h });
}

export type Handle = "move" | "nw" | "ne" | "sw" | "se";

/**
 * The crop after dragging a corner (or the whole frame) by dx, dy, as shares
 * of the picture. With `square`, corners keep the crop square in real pixels.
 */
export function dragCrop(start: Crop, handle: Handle, dx: number, dy: number, square = false, aspect = 1): Crop {
  if (handle === "move") {
    return fitCrop({ ...start, x: start.x + dx, y: start.y + dy });
  }
  const right = start.x + start.w;
  const bottom = start.y + start.h;
  const west = handle === "nw" || handle === "sw";
  const north = handle === "nw" || handle === "ne";
  // The corner opposite the one dragged stays put.
  let w = clamp(west ? start.w - dx : start.w + dx, MIN_SIDE, west ? right : 1 - start.x);
  let h = clamp(north ? start.h - dy : start.h + dy, MIN_SIDE, north ? bottom : 1 - start.y);
  if (square) {
    // aspect = picture width / height; a square needs w * aspect === h.
    const side = Math.min(w * aspect, h);
    w = side / aspect;
    h = side;
    if (w < MIN_SIDE || h < MIN_SIDE) return start;
  }
  return fitCrop({ x: west ? right - w : start.x, y: north ? bottom - h : start.y, w, h });
}

/** How to place a whole picture inside a window so only the crop shows. */
export function cropPlacement(crop: Crop) {
  return {
    width: `${100 / crop.w}%`,
    height: `${100 / crop.h}%`,
    left: `${(-crop.x / crop.w) * 100}%`,
    top: `${(-crop.y / crop.h) * 100}%`,
  };
}
