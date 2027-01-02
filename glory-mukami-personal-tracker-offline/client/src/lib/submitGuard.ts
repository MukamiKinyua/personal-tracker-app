/**
 * One guard for every form in the app: a double-tap, a double-click or a
 * repeated Enter submits the same form with the same values again before the
 * page has cleared it, which used to save the same task, block or entry two
 * or three times (often with the same id, as ids come from the clock).
 *
 * Installed once on window in the capture phase, so it runs before React's
 * own listener and can stop the repeat from reaching any form handler.
 * A different value, a different form, or the same form after the window has
 * passed all go through as normal.
 */

export const REPEAT_WINDOW_MS = 800;

type Last = { form: unknown; values: string; at: number };

/** The decision on its own, so it can be tested without a browser. */
export function isRepeatSubmit(last: Last | null, form: unknown, values: string, now: number): boolean {
  return !!last && last.form === form && last.values === values && now - last.at < REPEAT_WINDOW_MS;
}

function valuesOf(form: HTMLFormElement): string {
  return Array.from(form.querySelectorAll("input, select, textarea"))
    .map(el => {
      const field = el as HTMLInputElement;
      return field.type === "checkbox" || field.type === "radio" ? String(field.checked) : field.value;
    })
    .join("\u0000");
}

export function installSubmitGuard(target: Window = window): () => void {
  let last: Last | null = null;
  const onSubmit = (event: Event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const values = valuesOf(form);
    const now = Date.now();
    if (isRepeatSubmit(last, form, values, now)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    last = { form, values, at: now };
  };
  target.addEventListener("submit", onSubmit, true);
  return () => target.removeEventListener("submit", onSubmit, true);
}
