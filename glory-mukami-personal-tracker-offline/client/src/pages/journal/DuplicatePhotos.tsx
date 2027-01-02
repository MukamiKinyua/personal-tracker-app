// Finds photos on the board that look the same and deletes the extra copies
// you mark. The check runs on this device; nothing is sent anywhere. Nothing
// is deleted until you confirm.
import { useState } from "react";
import { Copy } from "lucide-react";
import { groupLookAlikes } from "@/lib/photoDuplicates";
import { VISION_AREAS } from "@/lib/visionAreas";
import { Photo, type Pin } from "./VisionBoardPage";

type Hashed = { pin: Pin; hash: string };

const areaName = (pin: Pin) => VISION_AREAS.find(area => area.id === pin.concept)?.label ?? "";

export function DuplicatePhotos({
  count,
  fingerprints,
  onDelete,
}: {
  /** How many photos are on the board. */
  count: number;
  /** Fingerprints for every board photo, oldest first, working out any missing ones. */
  fingerprints: (progress: (done: number, total: number) => void) => Promise<Hashed[]>;
  onDelete: (pins: Pin[]) => void;
}) {
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null);
  const [groups, setGroups] = useState<Pin[][] | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");

  async function check() {
    setMessage("");
    setGroups(null);
    setConfirming(false);
    setChecking({ done: 0, total: count });
    const hashed = await fingerprints((done, total) => setChecking({ done, total }));
    setChecking(null);
    const found = groupLookAlikes(hashed.map(({ pin, hash }) => ({ pin, hash }))).map(group => group.map(entry => entry.pin));
    const unread = count - hashed.length;
    const note = unread ? ` ${unread} couldn't be read on this device, so weren't checked.` : "";
    if (!found.length) {
      setMessage(`No duplicates among ${hashed.length} photo${hashed.length === 1 ? "" : "s"}.${note}`);
      return;
    }
    // Keep the oldest of each group; mark the rest for deleting.
    setGone(new Set(found.flatMap(group => group.slice(1).map(pin => pin.id))));
    setGroups(found);
    setMessage(
      `${found.length} group${found.length === 1 ? "" : "s"} of photos that look the same. The oldest of each is kept; tap Keep or Delete under a photo to change it.${note}`
    );
  }

  function toggle(pin: Pin) {
    setConfirming(false);
    setGone(current => {
      const next = new Set(current);
      if (next.has(pin.id)) next.delete(pin.id);
      else next.add(pin.id);
      return next;
    });
  }

  function close() {
    setGroups(null);
    setGone(new Set());
    setConfirming(false);
    setMessage("");
  }

  function remove() {
    if (!groups) return;
    const doomed = groups.flat().filter(pin => gone.has(pin.id));
    onDelete(doomed);
    close();
  }

  return (
    <div className="vision-sort vision-dupes">
      <button type="button" className="vision-sort-button" disabled={!!checking || count < 2} onClick={() => void check()}>
        <Copy size={18} /> {checking ? `Checking ${checking.done} of ${checking.total}…` : "Find duplicates"}
      </button>
      {message ? (
        <p className="vision-sort-note" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
      {groups ? (
        <>
          {groups.map((group, index) => (
            <section key={group[0].id} className="vision-dupe-group" aria-label={`Group ${index + 1}`}>
              <ul className="vision-sort-list">
                {group.map(pin => {
                  const deleting = gone.has(pin.id);
                  return (
                    <li key={pin.id} className={deleting ? "vision-dupe-gone" : undefined}>
                      <Photo pin={pin} />
                      <span className="vision-dupe-area">{areaName(pin)}</span>
                      <button
                        type="button"
                        className="vision-dupe-toggle"
                        aria-pressed={deleting}
                        aria-label={`${deleting ? "Delete" : "Keep"} ${pin.caption || pin.name}; tap to ${deleting ? "keep" : "delete"}`}
                        onClick={() => toggle(pin)}
                      >
                        {deleting ? "Delete" : "Keep"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <div className="vision-sort-actions">
            {confirming ? (
              <>
                <button type="button" onClick={remove}>
                  Yes, delete {gone.size} for good
                </button>
                <button type="button" onClick={() => setConfirming(false)}>
                  Back
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={!gone.size} onClick={() => setConfirming(true)}>
                  Delete {gone.size} duplicate{gone.size === 1 ? "" : "s"}
                </button>
                <button type="button" onClick={close}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
