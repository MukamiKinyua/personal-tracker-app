import { isPhotoType, resolveMimeType } from "./fileRefs";
import { preparePhoto } from "./photo";

export const SORT_LIMIT = 100;
/** Photos per request: Google's free tier counts requests, not pictures. */
export const SORT_BATCH = 10;
/** Requests in flight at once: quick, yet gentle on the free per-minute limit. */
export const SORT_PARALLEL = 2;
/** How long to wait when Google says "too many for now", and how often to try again. */
export const BUSY_WAIT_MS = 20_000;
export const BUSY_RETRIES = 3;
/** Enough to tell what a picture is of, and cheaper to send than full size. */
const SORT_EDGE = 768;

export function choosePhotos(files: File[]) {
  const all = files.filter(file => isPhotoType(resolveMimeType(file.name, file.type)));
  return {
    photos: all.slice(0, SORT_LIMIT),
    notPhotos: files.length - all.length,
    over: Math.max(0, all.length - SORT_LIMIT),
  };
}

/** The small copy that is sent for sorting, or null if it cannot be made safely. */
export async function sortingCopy(file: File) {
  const mimeType = resolveMimeType(file.name, file.type);
  const small = await preparePhoto(file, mimeType, SORT_EDGE);
  // An untouched camera file still says where it was taken. Screenshots (PNG)
  // carry no location.
  if (small === file && mimeType !== "image/png") return null;
  const mediaType = (small === file ? mimeType : small.type) as
    | "image/jpeg"
    | "image/png";
  const bytes = new Uint8Array(await small.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  }
  return { mediaType, data: btoa(binary) };
}

/**
 * "Too many for now" from Google's free per-minute limit: worth waiting for.
 * The server's own daily limit also uses TOO_MANY_REQUESTS, but waiting won't
 * help there, so it is told apart by its message.
 */
export function isBusy(error: unknown): boolean {
  const code = (error as { data?: { code?: string } } | null)?.data?.code;
  const message = error instanceof Error ? error.message : "";
  return code === "TOO_MANY_REQUESTS" && !/today/i.test(message);
}

/** Sends one photo, waiting and trying again while the service is busy. */
export async function sortWithRetry<T>(
  send: () => Promise<T>,
  {
    wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms)),
    onWait,
    stopped = () => false,
  }: { wait?: (ms: number) => Promise<void>; onWait?: () => void; stopped?: () => boolean } = {}
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (!isBusy(error) || attempt >= BUSY_RETRIES) throw error;
      onWait?.();
      await wait(BUSY_WAIT_MS * (attempt + 1));
      // Cancelled while waiting: send nothing more.
      if (stopped()) throw new Error("Sorting was cancelled.");
    }
  }
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Runs each task with at most `limit` in flight; stops starting new ones once `stop()` is true. */
export async function runLimited(tasks: Array<() => Promise<void>>, limit: number, stop: () => boolean = () => false) {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length && !stop()) await tasks[next++]();
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}
