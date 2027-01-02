// Crop a board photo: drag the frame to move it, drag a corner to resize it.
// Square keeps the frame square; Whole picture clears the crop. The photo
// itself is never changed, so a crop can always be undone.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { loadFileBlob } from "@/lib/fileSync";
import { WHOLE, dragCrop, readCrop, saveCrop, squareCrop, type Crop, type Handle, type SavedCrop } from "@/lib/photoCrop";
import type { Pin } from "./VisionBoardPage";

const CORNERS: Array<Exclude<Handle, "move">> = ["nw", "ne", "sw", "se"];
const CORNER_NAMES = { nw: "top left", ne: "top right", sw: "bottom left", se: "bottom right" };
/** Keyboard steps, as shares of the picture. */
const STEP = 0.01;

export function CropPhoto({
  pin,
  onSave,
  onClose,
}: {
  pin: Pin;
  onSave: (crop: SavedCrop | undefined) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [crop, setCrop] = useState<Crop>(() => readCrop(pin.crop) ?? WHOLE);
  const [square, setSquare] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; x: number; y: number; start: Crop } | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    void loadFileBlob({ id: pin.fileId, name: pin.name, mimeType: pin.mimeType, size: pin.size, addedAt: pin.addedAt }).then(blob => {
      if (cancelled) return;
      if (!blob) return setFailed(true);
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pin.fileId, pin.name, pin.mimeType, pin.size, pin.addedAt]);

  useEffect(() => {
    panel.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const aspect = size ? size.width / size.height : 1;

  function begin(handle: Handle, event: PointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    drag.current = { handle, x: event.clientX, y: event.clientY, start: crop };
  }

  function move(event: PointerEvent<HTMLElement>) {
    const d = drag.current;
    const box = stage.current?.getBoundingClientRect();
    if (!d || !box?.width || !box.height) return;
    const dx = (event.clientX - d.x) / box.width;
    const dy = (event.clientY - d.y) / box.height;
    setCrop(dragCrop(d.start, d.handle, dx, dy, square, aspect));
  }

  function end() {
    drag.current = null;
  }

  /** Arrow keys move the frame; with Shift they resize it from the bottom right. */
  function keys(event: KeyboardEvent<HTMLElement>) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    };
    const step = moves[event.key];
    if (!step) return;
    event.preventDefault();
    setCrop(current => dragCrop(current, event.shiftKey ? "se" : "move", step[0], step[1], square, aspect));
  }

  function toggleSquare() {
    const next = !square;
    setSquare(next);
    if (next && size) setCrop(current => squareCrop(current, size.width, size.height));
  }

  function save() {
    onSave(size ? saveCrop(crop, size.width, size.height) : undefined);
    onClose();
  }

  const frame = {
    left: `${crop.x * 100}%`,
    top: `${crop.y * 100}%`,
    width: `${crop.w * 100}%`,
    height: `${crop.h * 100}%`,
  };

  return createPortal(
    <div className="vision-cropper" role="dialog" aria-modal="true" aria-label="Crop photo" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <div className="vision-cropper-panel" ref={panel} tabIndex={-1}>
        <p className="vision-cropper-note">
          Drag the frame to move it, or a corner to resize it. Only the part inside shows on your board; the full photo is kept.
        </p>
        <div className="vision-cropper-stage-wrap">
          {failed ? (
            <p className="vision-cropper-note">This photo couldn't be opened on this device.</p>
          ) : url ? (
            <div className="vision-cropper-stage" ref={stage}>
              <img
                src={url}
                alt={pin.caption || pin.name}
                draggable={false}
                onLoad={event => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
              />
              {size ? (
                <div
                  className="vision-cropper-frame"
                  style={frame}
                  tabIndex={0}
                  role="group"
                  aria-label="Crop frame. Arrow keys move it; Shift and arrow keys resize it."
                  onPointerDown={event => begin("move", event)}
                  onKeyDown={keys}
                >
                  {CORNERS.map(corner => (
                    <span
                      key={corner}
                      className={`vision-cropper-handle vision-cropper-${corner}`}
                      aria-label={`Resize from the ${CORNER_NAMES[corner]} corner`}
                      onPointerDown={event => begin(corner, event)}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="vision-cropper-note">Opening…</p>
          )}
        </div>
        <div className="vision-cropper-actions">
          <button type="button" aria-pressed={square} disabled={!size} onClick={toggleSquare}>
            Square
          </button>
          <button
            type="button"
            disabled={!size}
            onClick={() => {
              setSquare(false);
              setCrop(WHOLE);
            }}
          >
            Whole picture
          </button>
          <button type="button" disabled={!size} onClick={save}>
            Save
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
