/**
 * "Notifications when the app is closed" for this device (web push).
 *
 * Says plainly what is missing when it cannot work yet: an iPhone that has
 * not added the app to its Home Screen, a browser that blocked notifications,
 * not being signed in, or a server without push set up.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import {
  PUSH_CHANGED_EVENT,
  deviceLabel,
  isIos,
  readPushEndpoint,
  refreshPushFlag,
  subscribe,
  support,
  unsubscribe,
} from "@/lib/webPush";

export function PushNotificationsCard() {
  const auth = useAuth();
  const config = trpc.push.config.useQuery(undefined, { retry: false, staleTime: 5 * 60_000 });
  const subscribeMutation = trpc.push.subscribe.useMutation();
  const unsubscribeMutation = trpc.push.unsubscribe.useMutation();
  const testMutation = trpc.push.test.useMutation();
  const [endpoint, setEndpoint] = useState<string | null>(() => readPushEndpoint());
  const [busy, setBusy] = useState(false);
  const here = support();

  useEffect(() => {
    const onChange = () => setEndpoint(readPushEndpoint());
    window.addEventListener(PUSH_CHANGED_EVENT, onChange);
    void refreshPushFlag().then(setEndpoint).catch(() => undefined);
    return () => window.removeEventListener(PUSH_CHANGED_EVENT, onChange);
  }, []);

  if (!here.ok && here.reason === "native") return null; // Android app: notifications are native.

  const blocked = typeof Notification !== "undefined" && Notification.permission === "denied";

  async function turnOn() {
    if (!config.data?.publicKey) return;
    setBusy(true);
    try {
      const sub = await subscribe(config.data.publicKey);
      await subscribeMutation.mutateAsync({ ...sub, label: deviceLabel() });
      setEndpoint(sub.endpoint);
      toast("Notifications are on for this device");
    } catch (error) {
      const reason = (error as Error).message;
      toast(reason === "denied" ? "Notifications are blocked for this app" : "Notifications were not turned on");
      if (reason !== "denied" && reason !== "dismissed") await unsubscribe().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      const old = await unsubscribe();
      if (old && auth.user) await unsubscribeMutation.mutateAsync({ endpoint: old }).catch(() => undefined);
      setEndpoint(null);
      toast("Notifications are off for this device");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    const result = await testMutation.mutateAsync().catch(() => null);
    toast(result && result.sent > 0 ? "Test sent. It should arrive in a few seconds." : "The test could not be sent");
  }

  let body: React.ReactNode;
  if (!here.ok && here.reason === "ios-not-installed") {
    body = (
      <>
        <p>On iPhone and iPad, notifications only work once the tracker is on your Home Screen:</p>
        <ol className="push-steps">
          <li>Tap the Share button in Safari.</li>
          <li>Choose “Add to Home Screen”, then “Add”.</li>
          <li>Open the tracker from its new Home Screen icon and come back to this page.</li>
        </ol>
      </>
    );
  } else if (!here.ok && here.reason === "ios-too-old") {
    body = <p>This needs iOS 16.4 or later. Update the iPhone in Settings, General, Software Update.</p>;
  } else if (!here.ok) {
    body = <p>This browser can't receive notifications while the app is closed. Chrome, Edge, Firefox and Safari can.</p>;
  } else if (!auth.user) {
    body = <p>Sign in first: reminders are sent from your account, so they arrive even when the app is closed.</p>;
  } else if (config.isLoading) {
    body = <p>Checking…</p>;
  } else if (!config.data?.available) {
    body = <p>Notifications while closed aren't set up on the server yet. Reminders still show while the app is open.</p>;
  } else if (endpoint) {
    body = (
      <>
        <p>On for this device. Reminders arrive even when the tracker is closed.</p>
        <div className="px-row" style={{ marginTop: 10 }}>
          <button type="button" className="px-btn" onClick={sendTest} disabled={testMutation.isPending}>
            {testMutation.isPending ? "Sending…" : "Send a test"}
          </button>
          <button type="button" className="px-btn is-quiet" onClick={turnOff} disabled={busy}>
            Turn off on this device
          </button>
        </div>
      </>
    );
  } else if (blocked) {
    body = (
      <p>
        Notifications are blocked for this app.{" "}
        {isIos() ? "Turn them on in Settings, Notifications, Tracker." : "Allow them in the browser's site settings (the icon left of the address), then come back."}
      </p>
    );
  } else {
    body = (
      <>
        <p>Get your reminders even when the tracker is closed.</p>
        <div className="px-row" style={{ marginTop: 10 }}>
          <button type="button" className="px-btn is-primary" onClick={turnOn} disabled={busy}>
            {busy ? "Turning on…" : "Turn on notifications"}
          </button>
        </div>
      </>
    );
  }

  return (
    <section className="px-card push-card" aria-label="Notifications when the app is closed">
      <h3 className="px-title">When the app is closed</h3>
      {body}
    </section>
  );
}
