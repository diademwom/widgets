/**
 * Purpose: The calendar widget's entry point: upcoming episodes and movie releases by month, week, day or as a list.
 * Responsibilities: Keep the chosen view and date, work out each view's date range (a month grid starts on the
 *                   locale's first day of the week), draw the toolbar (previous/next, today, title, view switch) and,
 *                   with several sources, which to show (the viewer's own marked); remember the last view and the
 *                   hidden sources in the viewer's storage; load that range's entries and draw the view with its legend.
 *                   In a narrow frame (a phone, one column) it offers only the day and the list, showing the list in
 *                   place of a month or week grid until there's room again.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./calendar-data, ./calendar-views, ./strings
 * Notes: Runs sandboxed with no network: data comes only through host.call(), already filtered by Calomir for the
 *        viewer's groups. Reading only, so it works the same for guests. The admin picks the view it opens on; a
 *        viewer's switch and hidden sources are kept in their per-person storage (Calomir 1.1.0-alpha.5), or last
 *        until the page reloads for guests and without storage.
 */
import { connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { addDays, loadEntries, startOfLocalDay } from "./calendar-data.js";
import { element, renderLegend, renderView, type View } from "./calendar-views.js";
import { strings, type CalendarStrings } from "./strings.js";

const VIEWS: readonly View[] = ["month", "week", "day", "list"];
/** The views a narrow frame offers: a month or week grid doesn't fit. */
const NARROW_VIEWS: readonly View[] = ["day", "list"];
/** Narrower than this (CSS px of the frame), grids don't fit: the SDK's "narrow" band. */
const NARROW_WIDTH = 480;

function isNarrow(): boolean {
  return window.innerWidth < NARROW_WIDTH;
}

/** The locale's first day of the week, as Date.getDay() numbers it (0 = Sunday). */
function firstDayOfWeek(locale: string): number {
  try {
    const info: unknown = new Intl.Locale(locale);
    const holder = info as { getWeekInfo?: () => { firstDay?: number }; weekInfo?: { firstDay?: number } };
    const firstDay = (typeof holder.getWeekInfo === "function" ? holder.getWeekInfo() : holder.weekInfo)?.firstDay;
    if (typeof firstDay === "number") {
      return firstDay % 7;
    }
  } catch {
    // Unknown locale or no week data: fall through.
  }
  return /^en(-us)?$/i.test(locale) ? 0 : 1;
}

function startOfWeek(day: Date, firstDay: number): Date {
  return addDays(day, -((day.getDay() - firstDay + 7) % 7));
}

interface Range {
  readonly from: Date;
  readonly days: number;
  readonly month: number;
}

function rangeOf(view: View, anchor: Date, firstDay: number, listDays: number): Range {
  switch (view) {
    case "month": {
      const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      const from = startOfWeek(first, firstDay);
      // Whole weeks, through the week that holds the month's last day.
      const end = addDays(startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0), firstDay), 7);
      return { from, days: Math.round((end.getTime() - from.getTime()) / 86_400_000), month: anchor.getMonth() };
    }
    case "week":
      return { from: startOfWeek(anchor, firstDay), days: 7, month: anchor.getMonth() };
    case "day":
      return { from: anchor, days: 1, month: anchor.getMonth() };
    case "list":
      return { from: anchor, days: listDays, month: anchor.getMonth() };
  }
}

function step(view: View, anchor: Date, direction: 1 | -1, listDays: number): Date {
  switch (view) {
    case "month":
      return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
    case "week":
      return addDays(anchor, 7 * direction);
    case "day":
      return addDays(anchor, direction);
    case "list":
      return addDays(anchor, listDays * direction);
  }
}

function titleOf(view: View, range: Range, anchor: Date, locale: string): string {
  if (view === "month") {
    return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(anchor);
  }
  if (view === "day") {
    return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(anchor);
  }
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
  return format.formatRange(range.from, addDays(range.from, range.days - 1));
}

function viewLabel(text: CalendarStrings, view: View): string {
  return { month: text.month, week: text.week, day: text.day, list: text.list }[view];
}

function button(label: string, onClick: () => void, className?: string): HTMLButtonElement {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  const text = strings(host.init.locale);
  const root = document.getElementById("calendar");
  if (root === null) {
    return;
  }
  const locale = host.init.locale;
  const firstDay = firstDayOfWeek(locale);
  const listDays = Math.max(1, Math.min(31, Number(host.init.settings["days"] ?? 7)));
  // The viewer's own choices, kept in their storage where the admin gave the calendar some: the view they last
  // used and the sources they hide. Without storage they last until the page reloads.
  const storage = host.storage;
  const read = async <T>(key: string): Promise<T | undefined> => (storage.available ? storage.get<T>(key).catch(() => undefined) : undefined);
  const save = (key: string, value: unknown): void => {
    if (storage.available) {
      storage.set(key, value).catch(() => { /* Full or unavailable: the choice lasts for this visit. */ });
    }
  };
  const chosen = (await read<string>("view")) ?? host.init.settings["view"];
  let view: View = VIEWS.find((candidate) => candidate === chosen) ?? "month";
  const hidden = new Set((await read<string[]>("hidden")) ?? []);
  let anchor = startOfLocalDay(new Date());
  let shown = 0;
  let narrow = isNarrow();
  const showing = (): typeof host.init.services => host.init.services.filter((service) => !hidden.has(service.id));

  const show = async (): Promise<void> => {
    const ticket = (shown += 1);
    // A narrow frame (a phone, or one column) has no room for a month or week grid: it shows the list instead, and
    // offers only the day and the list. The viewer's choice comes back once there's room.
    narrow = isNarrow();
    const offered = narrow ? NARROW_VIEWS : VIEWS;
    const current: View = offered.includes(view) ? view : "list";
    const range = rangeOf(current, anchor, firstDay, listDays);
    root.setAttribute("aria-busy", "true");
    const data = await loadEntries(host, showing(), text, range.from, addDays(range.from, range.days));
    if (ticket !== shown) {
      return; // A newer view or date was chosen while this one loaded.
    }
    root.replaceChildren();
    const toolbar = element("div", "toolbar");
    const nav = element("div", "nav");
    const previous = button("‹", () => { anchor = step(current, anchor, -1, listDays); void show(); });
    previous.setAttribute("aria-label", text.previous);
    const next = button("›", () => { anchor = step(current, anchor, 1, listDays); void show(); });
    next.setAttribute("aria-label", text.next);
    nav.append(previous, next, button(text.today, () => { anchor = startOfLocalDay(new Date()); void show(); }));
    const title = element("h2", "heading", titleOf(current, range, anchor, locale));
    title.setAttribute("aria-live", "polite");
    const views = element("div", "views");
    views.setAttribute("role", "group");
    views.setAttribute("aria-label", text.view);
    for (const candidate of offered) {
      const choice = button(viewLabel(text, candidate), () => { view = candidate; save("view", candidate); void show(); }, candidate === current ? "active" : undefined);
      choice.setAttribute("aria-pressed", String(candidate === current));
      views.append(choice);
    }
    toolbar.append(nav, title, views);
    root.append(toolbar);
    if (host.init.services.length > 1) {
      const sources = element("div", "sources");
      sources.setAttribute("role", "group");
      sources.setAttribute("aria-label", text.sources);
      for (const service of host.init.services) {
        const on = !hidden.has(service.id);
        const toggle = button(service.personal === true ? text.yours(service.name) : service.name, () => {
          if (hidden.has(service.id)) {
            hidden.delete(service.id);
          } else {
            hidden.add(service.id);
          }
          save("hidden", [...hidden]);
          void show();
        }, on ? "active" : undefined);
        toggle.setAttribute("aria-pressed", String(on));
        sources.append(toggle);
      }
      root.append(sources);
    }
    for (const problem of data.problems) {
      root.append(element("p", "problem", problem));
    }
    if (host.init.services.length === 0) {
      root.append(element("p", "empty", text.noServices));
    }
    renderView(root, current, {
      locale, text, showSource: showing().length > 1,
      openDay: (day) => { view = "day"; anchor = day; void show(); },
    }, data.entries, range);
    renderLegend(root, text);
    root.setAttribute("aria-busy", "false");
  };
  host.autoResize();
  // Redraw when the frame crosses the narrow width (a phone turning, the admin changing the widget's width).
  window.addEventListener("resize", () => {
    if (isNarrow() !== narrow) {
      void show();
    }
  });
  await show();
}

void main();
