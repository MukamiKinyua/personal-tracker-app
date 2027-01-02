/**
 * App-wide text size.
 *
 * Almost every size in the app is in rem, so one percentage on the root
 * element scales the text evenly. A percentage (not px) keeps the person's
 * own browser or phone text setting in force: "Smaller" is 90% of whatever
 * they chose, not a fixed size.
 *
 * Kept on this device only. Text size is about this screen, so a phone and
 * a laptop can differ.
 */
export type TextSize = "small" | "standard" | "large";

export const TEXT_SIZE_KEY = "glory-personal-tracker:text-size";
export const DEFAULT_TEXT_SIZE: TextSize = "small";

export const TEXT_SIZES: Array<{ id: TextSize; label: string; percent: number }> = [
  { id: "small", label: "Smaller", percent: 90 },
  { id: "standard", label: "Standard", percent: 100 },
  { id: "large", label: "Larger", percent: 112.5 },
];

export function isTextSize(value: unknown): value is TextSize {
  return TEXT_SIZES.some(size => size.id === value);
}

export function readTextSize(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): TextSize {
  try {
    const saved = storage?.getItem(TEXT_SIZE_KEY);
    return isTextSize(saved) ? saved : DEFAULT_TEXT_SIZE;
  } catch {
    return DEFAULT_TEXT_SIZE;
  }
}

export function textSizePercent(size: TextSize): number {
  return TEXT_SIZES.find(entry => entry.id === size)?.percent ?? 100;
}

/** Applies the saved (or default) size to the page. */
export function applyTextSize(size: TextSize = readTextSize()): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.fontSize = `${textSizePercent(size)}%`;
}

export function saveTextSize(size: TextSize): void {
  try {
    safeStorage()?.setItem(TEXT_SIZE_KEY, size);
  } catch {
    // Private mode: the size still applies until the app is closed.
  }
  applyTextSize(size);
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
