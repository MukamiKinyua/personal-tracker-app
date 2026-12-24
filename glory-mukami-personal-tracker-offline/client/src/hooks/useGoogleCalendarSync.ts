import { useEffect, useMemo, useRef } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { calendarItemsFrom, deviceTimeZone } from "@/lib/calendarItems";
import { onAppResume } from "@/lib/native";
import { trpc } from "@/lib/trpc";
import { useUpcomingSnapshot } from "@/lib/upcoming";

/**
 * Keeps the "Personal Tracker" Google calendar matching the journal's dates.
 *
 * Runs only when signed in and connected. Changes are gathered for a few
 * seconds before sending, so editing an assignment's date doesn't fire a
 * sync per keystroke; it also re-syncs when the app comes back to the
 * foreground, which picks up anything changed on another device.
 */
export function useGoogleCalendarSync(privateMode: boolean) {
  const auth = useAuth();
  const signedIn = Boolean(auth.user);
  const status = trpc.calendar.status.useQuery(undefined, {
    enabled: signedIn,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const connected = Boolean(status.data?.connected);
  const utils = trpc.useUtils();
  const sync = trpc.calendar.sync.useMutation({
    onSettled: () => void utils.calendar.status.invalidate(),
  });

  const upcoming = useUpcomingSnapshot();
  const items = useMemo(
    () =>
      calendarItemsFrom({
        items: upcoming.items,
        previewMode: upcoming.settings?.previewMode,
        privateMode,
        timeZone: deviceTimeZone(),
      }),
    [upcoming.items, upcoming.settings?.previewMode, privateMode]
  );
  const key = JSON.stringify(items);
  const lastSent = useRef<string | null>(null);
  const latest = useRef({ items, key });
  latest.current = { items, key };

  useEffect(() => {
    if (!connected) {
      lastSent.current = null;
      return;
    }
    if (lastSent.current === key) return;
    const timer = window.setTimeout(() => {
      lastSent.current = key;
      sync.mutate({ items });
    }, 3000);
    return () => window.clearTimeout(timer);
    // `key` stands for `items`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, key]);

  useEffect(() => {
    if (!connected) return;
    return onAppResume(() => {
      lastSent.current = latest.current.key;
      sync.mutate({ items: latest.current.items });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);
}
