/**
 * Helpers for adding many photos to the Vision Board at once: the small
 * copy sent for sorting, batching, and a concurrency limit.
 */
import { fitWithin } from "./fileRefs";

export const BULK_MAX = 100;
export const SORT_BATCH = 6;
export const SORT_PARALLEL = 3;
export const SORT_EDGE = 512;

const SETTING = "vision-sort-with-claude";

export function readSortSetting(): boolean {
  try {
    return localStorage.getItem(SETTING) !== "off";
  } catch {
    return true;
  }
}
export function writeSortSetting(on: boolean) {
  try {
    localStorage.setItem(SETTING, on ? "on" : "off");
  } catch {
    // Private windows: the choice lasts for this visit only.
  }
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Runs each task with at most `limit` in flight; never rejects. */
export async function runLimited<T>(tasks: Array<() => Promise<T>>, limit: number): Promise<Array<PromiseSettledResult<T>>> {
  const results: Array<PromiseSettledResult<T>> = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await tasks[i]() };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

/** A small JPEG of the photo, as base64 without the data: prefix. */
export async function sortingCopy(blob: Blob): Promise<string | null> {
  if (typeof createImageBitmap === "undefined" || typeof document === "undefined") return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = fitWithin(bitmap.width, bitmap.height, SORT_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const url = canvas.toDataURL("image/jpeg", 0.75);
    const comma = url.indexOf(",");
    return comma > 0 ? url.slice(comma + 1) : null;
  } catch {
    return null;
  }
}
