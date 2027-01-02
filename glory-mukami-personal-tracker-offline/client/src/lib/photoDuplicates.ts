// Finds pictures that look the same, on this device only: nothing is sent
// anywhere. Each picture is shrunk to 17 x 17 grey dots and every dot is
// compared with its right-hand and lower neighbours, giving 544 yes/no answers
// (a "difference hash"), plus the picture's average colour. Resized, re-saved
// or re-compressed copies give nearly the same answers; different pictures
// don't. A dot only counts as brighter when it is clearly brighter, so the
// faint noise in a plain background can't make two copies disagree.

const SIDE = 17;
const ACROSS = SIDE * (SIDE - 1); // 272 right-hand comparisons, then 272 downward
const BITS = ACROSS * 2; // 544
export const HASH_HEX = BITS / 4; // 136
/** Brighter by more than this (of 255) counts; less is noise. */
const CLEARLY = 3;
/**
 * Two pictures look the same when they disagree in at most this share of the
 * places where either has something going on. Judging by share rather than a
 * fixed count keeps mostly-blank pictures (quotes on a white page) apart,
 * since they only have a few places to differ in.
 */
export const LOOKS_SAME_SHARE = 0.25;
/** Nearly blank pictures may still differ in this many places. */
const BLANK_ALLOWANCE = 3;
/** Average colours further apart than this, in any of red, green or blue, don't. */
const COLOUR_GAP = 40;

/**
 * Fingerprint from 17 x 17 grey values, row by row, and the average colour:
 * 136 hex characters for the pattern, then 6 for the colour.
 */
export function hashFromGrey(grey: ArrayLike<number>, colour: [number, number, number] = [0, 0, 0]): string {
  const bit = (n: number) => {
    if (n < ACROSS) {
      const row = Math.floor(n / (SIDE - 1));
      const i = row * SIDE + (n % (SIDE - 1));
      return grey[i] - grey[i + 1] > CLEARLY ? 1 : 0;
    }
    const i = n - ACROSS; // dots 0 .. 271, each compared with the one below
    return grey[i] - grey[i + SIDE] > CLEARLY ? 1 : 0;
  };
  let hex = "";
  for (let start = 0; start < BITS; start += 4) {
    hex += ((bit(start) << 3) | (bit(start + 1) << 2) | (bit(start + 2) << 1) | bit(start + 3)).toString(16);
  }
  return hex + colour.map(c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("");
}

const ones = (x: number) => {
  let count = 0;
  while (x) {
    count += x & 1;
    x >>= 1;
  }
  return count;
};

/** In how many of the 544 places two fingerprints' patterns differ. */
export function distance(a: string, b: string): number {
  let count = 0;
  for (let i = 0; i < HASH_HEX; i++) count += ones(parseInt(a[i], 16) ^ parseInt(b[i], 16));
  return count;
}

/** How many places in either fingerprint have something going on. */
function busy(a: string, b: string): number {
  let count = 0;
  for (let i = 0; i < HASH_HEX; i++) count += ones(parseInt(a[i], 16) | parseInt(b[i], 16));
  return count;
}

function colourClose(a: string, b: string): boolean {
  for (let i = HASH_HEX; i < HASH_HEX + 6; i += 2) {
    if (Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) > COLOUR_GAP) return false;
  }
  return true;
}

const isFingerprint = (hash: string) => hash.length === HASH_HEX + 6 && /^[0-9a-f]+$/.test(hash);

export function looksSame(a: string, b: string): boolean {
  if (!isFingerprint(a) || !isFingerprint(b) || !colourClose(a, b)) return false;
  return distance(a, b) <= Math.max(BLANK_ALLOWANCE, LOOKS_SAME_SHARE * busy(a, b));
}

/** Fingerprint of a picture file, or null when it can't be read. */
export async function fingerprint(blob: Blob): Promise<string | null> {
  try {
    // Shrinking while decoding keeps big camera photos light on a phone.
    const bitmap = await createImageBitmap(blob, { resizeWidth: SIDE * 4, resizeHeight: SIDE * 4, resizeQuality: "high" }).catch(() =>
      createImageBitmap(blob)
    );
    const canvas = document.createElement("canvas");
    canvas.width = SIDE;
    canvas.height = SIDE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, SIDE, SIDE);
    bitmap.close?.();
    const { data } = context.getImageData(0, 0, SIDE, SIDE);
    const grey = new Array<number>(SIDE * SIDE);
    const sum: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < SIDE * SIDE; i++) {
      const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
      grey[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      sum[0] += r;
      sum[1] += g;
      sum[2] += b;
    }
    return hashFromGrey(grey, sum.map(c => c / (SIDE * SIDE)) as [number, number, number]);
  } catch {
    return null;
  }
}

/**
 * Groups of pictures that look the same, each in the order given (so the
 * first one is the one to keep when the list is oldest first). Pictures with
 * no look-alike are left out.
 */
export function groupLookAlikes<T extends { hash: string }>(items: T[]): T[][] {
  const parent = items.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (looksSame(items[i].hash, items[j].hash)) {
        const a = root(i);
        const b = root(j);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
  }
  const groups = new Map<number, T[]>();
  items.forEach((item, i) => {
    const r = root(i);
    groups.set(r, [...(groups.get(r) ?? []), item]);
  });
  return Array.from(groups.values()).filter(group => group.length > 1);
}

/** The first of `known` that looks the same as `hash`, if any. */
export function findLookAlike<T extends { hash: string }>(hash: string, known: T[]): T | undefined {
  return known.find(entry => looksSame(hash, entry.hash));
}
