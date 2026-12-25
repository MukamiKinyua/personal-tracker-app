import { useCallback, useEffect, useRef, useState } from "react";
import { EXTRAS_CHANGED_EVENT } from "@/lib/extraReminders";
import { useMongoJournalScope } from "./useMongoJournalScope";

/**
 * State for features added on top of an existing page. It lives in its own
 * scope (never the page's), so the page's saved data is untouched, and it is
 * saved the same way every page saves: on this device, and to the account's
 * database when signed in.
 */
export function useExtraScope<T extends Record<string, unknown>>(scope: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const hydrate = useCallback(
    (payload: Partial<T>) => setValue(current => ({ ...current, ...payload })),
    []
  );
  useMongoJournalScope({ scope, payload: value, hydrate });

  // Tell listeners (the reminder planner) once the save has landed. The
  // scope saves after a short debounce, so the signal waits a little longer.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = window.setTimeout(
      () => window.dispatchEvent(new CustomEvent(EXTRAS_CHANGED_EVENT, { detail: scope })),
      800
    );
    return () => window.clearTimeout(t);
  }, [scope, value]);

  return [value, setValue] as const;
}
