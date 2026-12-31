import { isPhotoType, resolveMimeType } from "./fileRefs";
import { preparePhoto } from "./photo";

export const SORT_LIMIT = 30;
/** Enough to tell what a picture is of, and cheaper to send than full size. */
const SORT_EDGE = 1024;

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
