import { describe, expect, it } from "vitest";
import { distance, findLookAlike, groupLookAlikes, HASH_HEX, hashFromGrey, looksSame } from "./photoDuplicates";

const SIZE = 17 * 17;
/** A made-up picture: a repeatable pattern of grey values for a seed. */
const picture = (seed: number) => {
  let x = seed * 9301 + 49297;
  return Array.from({ length: SIZE }, () => {
    x = (x * 9301 + 49297) % 233280;
    return Math.floor((x / 233280) * 255);
  });
};
/** White page with two dark strokes, like a short quote; `at` moves them. */
const quote = (at: number) => Array.from({ length: SIZE }, (_, i) => ((i % 17 === at || i % 17 === at + 5) && i > 60 && i < 200 ? 40 : 250));
/** A fingerprint with the given leading pattern and a grey average colour. */
const hex = (start: string) => start.padEnd(HASH_HEX, "0") + "808080";

describe("photo fingerprints", () => {
  it("gives 142 hex characters: pattern then colour", () => {
    expect(hashFromGrey(picture(1), [255, 128, 0])).toMatch(new RegExp(`^[0-9a-f]{${HASH_HEX}}ff8000$`));
    expect(HASH_HEX).toBe(136);
  });

  it("matches a copy that is brighter or slightly noisy", () => {
    const original = picture(1);
    const brighter = original.map(v => v + 10);
    const noisy = original.map((v, i) => v + (i % 3) - 1);
    expect(looksSame(hashFromGrey(original), hashFromGrey(brighter))).toBe(true);
    expect(looksSame(hashFromGrey(original), hashFromGrey(noisy))).toBe(true);
  });

  it("keeps plain backgrounds steady, so faint noise doesn't split copies", () => {
    const plain = Array.from({ length: SIZE }, () => 250);
    const speckled = plain.map((v, i) => v - (i % 2) * 2);
    expect(hashFromGrey(speckled)).toBe(hashFromGrey(plain));
  });

  it("tells different pictures apart", () => {
    expect(looksSame(hashFromGrey(picture(1)), hashFromGrey(picture(2)))).toBe(false);
  });

  it("tells apart mostly blank pictures that differ in only a few places", () => {
    const a = hashFromGrey(quote(1));
    const b = hashFromGrey(quote(8));
    expect(distance(a, b)).toBeLessThan(40);
    expect(looksSame(a, b)).toBe(false);
    expect(looksSame(a, hashFromGrey(quote(1).map(v => v - 5)))).toBe(true);
  });

  it("tells apart plain pictures of different colours", () => {
    const flat = Array.from({ length: SIZE }, () => 120);
    expect(looksSame(hashFromGrey(flat, [200, 30, 30]), hashFromGrey(flat, [30, 30, 200]))).toBe(false);
    expect(looksSame(hashFromGrey(flat, [200, 30, 30]), hashFromGrey(flat, [210, 40, 25]))).toBe(true);
  });

  it("judges difference as a share of what's in the picture", () => {
    expect(distance(hex(""), hex("f".repeat(HASH_HEX)))).toBe(544);
    expect(distance(hex(""), hex("31"))).toBe(3);
    // Nearly blank: up to 3 differences allowed.
    expect(looksSame(hex(""), hex("7"))).toBe(true);
    expect(looksSame(hex(""), hex("f"))).toBe(false);
    // 40 busy places, 8 differ (20%): same. 16 differ (40%): not.
    const busy40 = "f".repeat(10);
    expect(looksSame(hex(busy40), hex("00" + "f".repeat(8)))).toBe(true);
    expect(looksSame(hex(busy40), hex("0000" + "f".repeat(6)))).toBe(false);
    expect(looksSame("0000000000000000", "0000000000000000")).toBe(false);
  });
});

describe("grouping look-alikes", () => {
  const a = hex("f".repeat(20));
  const b = hex("0".repeat(20) + "f".repeat(20));
  const nearA = hex("f".repeat(19));
  const nearB = hex("0".repeat(20) + "f".repeat(19));
  it("groups matches in the order given and leaves singles out", () => {
    const items = [
      { id: "a", hash: a },
      { id: "b", hash: b },
      { id: "c", hash: nearA },
      { id: "d", hash: hex("0".repeat(60) + "f".repeat(20)) },
      { id: "e", hash: nearB },
    ];
    expect(groupLookAlikes(items).map(g => g.map(i => i.id))).toEqual([
      ["a", "c"],
      ["b", "e"],
    ]);
  });

  it("joins chains of near matches into one group", () => {
    const items = [
      { id: "a", hash: hex("f".repeat(20)) },
      { id: "b", hash: hex("f".repeat(17)) },
      { id: "c", hash: hex("f".repeat(14)) },
    ];
    expect(groupLookAlikes(items).map(g => g.map(i => i.id))).toEqual([["a", "b", "c"]]);
  });

  it("finds a look-alike among known pictures", () => {
    const known = [{ id: "x", hash: b }, { id: "y", hash: a }];
    expect(findLookAlike(nearA, known)?.id).toBe("y");
    expect(findLookAlike(hex("0".repeat(60) + "f".repeat(20)), known)).toBeUndefined();
  });
});
