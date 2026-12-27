// The dashboard's layout choices (which cards, in what order, how wide) and the
// scheduled things drawn on its day line. Pure functions; the dashboard keeps
// the choices in its synced "dashboard" scope.
import { CATEGORY_BY_KEY, type CalItem } from "./unifiedCalendar";

export const DASHBOARD_CARDS = [
  { id: "day", label: "Your day across every page" },
  { id: "rings", label: "Today's rings" },
  { id: "timeline", label: "Your day line" },
  { id: "top3", label: "Top 3 today" },
  { id: "habits", label: "Habits" },
  { id: "water", label: "Water" },
  { id: "checkin", label: "Check-in" },
  { id: "focus", label: "Focus" },
  { id: "attention", label: "Needs attention" },
  { id: "coming-up", label: "Coming up" },
  { id: "goals", label: "Toward your goals" },
  { id: "changing", label: "What's changing" },
  { id: "quick-log", label: "Quick log" },
] as const;
export type DashboardCardId = (typeof DASHBOARD_CARDS)[number]["id"];
export const CARD_IDS = DASHBOARD_CARDS.map(card => card.id) as DashboardCardId[];
const KNOWN = new Set<string>(CARD_IDS);

export type DashboardDensity = "comfortable" | "compact";
export type DashboardLayout = {
  hidden: string[];
  order: string[];
  wide: string[];
  pinned: string[];
  collapsed: string[];
  density: DashboardDensity;
};
export const DEFAULT_LAYOUT: DashboardLayout = { hidden: [], order: [], wide: [], pinned: [], collapsed: [], density: "comfortable" };

/** Reads whatever was saved (possibly by an older version) into a whole layout. */
export function normaliseLayout(saved: Partial<Record<keyof DashboardLayout, unknown>> | null | undefined): DashboardLayout {
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && KNOWN.has(id)) : []);
  return {
    hidden: list(saved?.hidden),
    order: list(saved?.order),
    wide: list(saved?.wide),
    pinned: list(saved?.pinned),
    collapsed: list(saved?.collapsed),
    density: saved?.density === "compact" ? "compact" : "comfortable",
  };
}

/** Every card in its chosen place: saved order first, any card it does not mention (a new one) in its default spot. */
export function fullOrder(layout: DashboardLayout): DashboardCardId[] {
  const saved = layout.order.filter((id, index, all) => all.indexOf(id) === index) as DashboardCardId[];
  const out = [...saved];
  CARD_IDS.forEach((id, index) => {
    if (out.includes(id)) return;
    // Put a card the saved order does not know right after its default predecessor.
    const before = CARD_IDS.slice(0, index).reverse().find(prev => out.includes(prev));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  });
  return out;
}

/** What the dashboard shows, top to bottom: pinned cards first, hidden ones left out. */
export function arrangeCards(layout: DashboardLayout): DashboardCardId[] {
  const order = fullOrder(layout);
  const hidden = new Set(layout.hidden);
  const pinned = new Set(layout.pinned);
  return [...order.filter(id => pinned.has(id)), ...order.filter(id => !pinned.has(id))].filter(id => !hidden.has(id));
}

/** Moves a card one place up or down among the cards that are shown. */
export function moveCard(layout: DashboardLayout, id: DashboardCardId, direction: -1 | 1): DashboardLayout {
  const shown = arrangeCards(layout);
  const at = shown.indexOf(id);
  const swapWith = shown[at + direction];
  if (at < 0 || !swapWith) return layout;
  // Pinned cards stay above the rest; moving across that line changes nothing.
  if (layout.pinned.includes(id) !== layout.pinned.includes(swapWith)) return layout;
  const order = fullOrder(layout);
  const a = order.indexOf(id);
  const b = order.indexOf(swapWith);
  [order[a], order[b]] = [order[b], order[a]];
  return { ...layout, order };
}

export function toggleIn(layout: DashboardLayout, key: "hidden" | "wide" | "pinned" | "collapsed", id: DashboardCardId): DashboardLayout {
  const list = layout[key];
  return { ...layout, [key]: list.includes(id) ? list.filter(card => card !== id) : [...list, id] };
}

/* ---------- Day line ---------- */

export type TimelineItem = {
  id: string;
  title: string;
  source: string;
  start: number;
  end?: number;
  color: string;
  done: boolean;
};

const hours = (time: string | undefined) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? "");
  if (!match) return null;
  const value = Number(match[1]) + Number(match[2]) / 60;
  return value >= 0 && value <= 24 ? value : null;
};

/**
 * Today's things with a time from every page (events, plans, time blocks,
 * classes, deadlines), for the day line. Tasks are left out because the line
 * already draws them, and so are logged records, which are history.
 */
export function timelineItems(calendar: CalItem[], today: string): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const item of calendar) {
    if (item.day !== today || item.kind === "logged" || item.continues) continue;
    if (item.id.startsWith("task:")) continue;
    const start = hours(item.start);
    if (start === null) continue;
    let end = hours(item.end) ?? undefined;
    if (end !== undefined && end <= start) end = 24; // runs past midnight: draw it to the end of the day
    out.push({
      id: item.id,
      title: item.title,
      source: item.source,
      start,
      end,
      color: CATEGORY_BY_KEY[item.category]?.color ?? "#ffffff",
      done: Boolean(item.done),
    });
  }
  return out.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
}

/** Lanes so overlapping bars sit one under another instead of on top of each other. */
export function laneOf(items: TimelineItem[]): Map<string, number> {
  const lanes: number[] = [];
  const out = new Map<string, number>();
  for (const item of items) {
    const end = item.end ?? item.start + 0.25;
    let lane = lanes.findIndex(free => free <= item.start);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = end;
    out.set(item.id, lane);
  }
  return out;
}
