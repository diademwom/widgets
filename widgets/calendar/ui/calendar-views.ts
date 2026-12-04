/**
 * Purpose: The calendar's four views (month, week, day, list) and the pieces they share.
 * Responsibilities: Draw a month grid, a week of columns, one day, or an agenda (one compact row per release, grouped
 *                   by day) from loaded entries; draw each entry colour-coded by status with a TV or film icon; draw the colour legend.
 * Public APIs: View, ViewContext, renderView, renderLegend, element
 * Dependencies: ./calendar-data, ./strings
 * Notes: DOM methods and textContent only (never HTML strings). Narrow widgets are handled in CSS with a container
 *        query: the month grid turns into coloured dots (tap a day to open it) and the week stacks its days.
 */
import { addDays, startOfLocalDay, type Entry, type EntryStatus } from "./calendar-data.js";
import type { CalendarStrings } from "./strings.js";

export type View = "month" | "week" | "day" | "list";

export interface ViewContext {
  readonly locale: string;
  readonly text: CalendarStrings;
  /** Whether to say which service an entry came from (only with more than one). */
  readonly showSource: boolean;
  /** Opens the day view on a date (from the month grid). */
  readonly openDay: (day: Date) => void;
}

const SVG = "http://www.w3.org/2000/svg";
const ICONS: Readonly<Record<Entry["kind"], string>> = {
  episode: "M2 3h12v8H2zM5 13h6",
  movie: "M2 2h12v12H2zM5 2v12M11 2v12M2 5h3M2 8h3M2 11h3M11 5h3M11 8h3M11 11h3",
  // A music note.
  album: "M6 12V3l7-1v9M6 12a2 2 0 1 1-2-2 2 2 0 0 1 2 2zM13 11a2 2 0 1 1-2-2 2 2 0 0 1 2 2z",
  // A calendar page.
  event: "M2 4h12v10H2zM2 7h12M5 2v3M11 2v3",
};

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function icon(kind: Entry["kind"]): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", ICONS[kind]);
  svg.append(path);
  return svg;
}

function statusLabel(text: CalendarStrings, status: EntryStatus): string {
  return { downloaded: text.downloaded, missing: text.missing, upcoming: text.upcoming, unmonitored: text.unmonitored, event: text.event }[status];
}

function entryNode(entry: Entry, context: ViewContext, timeFormat: Intl.DateTimeFormat): HTMLElement {
  const node = element("div", `entry ${entry.status}`);
  node.title = `${entry.title} · ${statusLabel(context.text, entry.status)}`;
  const when = element("span", "when");
  when.append(icon(entry.kind), document.createTextNode(entry.allDay ? entry.detail : timeFormat.format(entry.date)));
  node.append(when, element("span", "title", entry.title));
  if (!entry.allDay) {
    node.append(element("span", "detail", entry.detail));
  }
  if (context.showSource) {
    node.append(element("span", "detail source", entry.source));
  }
  node.append(element("span", "sr-only", statusLabel(context.text, entry.status)));
  return node;
}

function byDay(entries: readonly Entry[]): Map<number, Entry[]> {
  const days = new Map<number, Entry[]>();
  for (const entry of entries) {
    const key = startOfLocalDay(entry.date).getTime();
    days.set(key, [...(days.get(key) ?? []), entry]);
  }
  return days;
}

function isToday(day: Date): boolean {
  return day.getTime() === startOfLocalDay(new Date()).getTime();
}

function renderMonth(root: HTMLElement, context: ViewContext, entries: readonly Entry[], gridStart: Date, month: number, weeks: number): void {
  const weekday = new Intl.DateTimeFormat(context.locale, { weekday: "short" });
  const dayLabel = new Intl.DateTimeFormat(context.locale, { weekday: "long", day: "numeric", month: "long" });
  const time = new Intl.DateTimeFormat(context.locale, { hour: "numeric", minute: "2-digit" });
  const days = byDay(entries);
  const grid = element("div", "month");
  grid.setAttribute("role", "grid");
  const head = element("div", "weekdays");
  head.setAttribute("role", "row");
  for (let column = 0; column < 7; column += 1) {
    const name = element("div", "weekday", weekday.format(addDays(gridStart, column)));
    name.setAttribute("role", "columnheader");
    head.append(name);
  }
  grid.append(head);
  for (let week = 0; week < weeks; week += 1) {
    const row = element("div", "week-row");
    row.setAttribute("role", "row");
    for (let column = 0; column < 7; column += 1) {
      const day = addDays(gridStart, week * 7 + column);
      const cell = element("div", `cell${day.getMonth() === month ? "" : " outside"}${isToday(day) ? " today" : ""}`);
      cell.setAttribute("role", "gridcell");
      const here = days.get(day.getTime()) ?? [];
      const number = element("button", "date", String(day.getDate()));
      number.type = "button";
      number.setAttribute("aria-label", `${dayLabel.format(day)}: ${context.text.count(here.length)}`);
      number.addEventListener("click", () => { context.openDay(day); });
      cell.append(number);
      const list = element("div", "entries");
      for (const entry of here) {
        list.append(entryNode(entry, context, time));
      }
      const dots = element("div", "dots");
      dots.setAttribute("aria-hidden", "true");
      for (const entry of here) {
        dots.append(element("span", `dot ${entry.status}`));
      }
      cell.append(list, dots);
      row.append(cell);
    }
    grid.append(row);
  }
  root.append(grid);
}

function renderDays(root: HTMLElement, context: ViewContext, entries: readonly Entry[], from: Date, count: number, className: string): void {
  const heading = new Intl.DateTimeFormat(context.locale, { weekday: "short", day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat(context.locale, { hour: "numeric", minute: "2-digit" });
  const days = byDay(entries);
  const wrap = element("div", className);
  for (let offset = 0; offset < count; offset += 1) {
    const day = addDays(from, offset);
    const here = days.get(day.getTime()) ?? [];
    const column = element("section", `day-column${isToday(day) ? " today" : ""}`);
    column.append(element("h3", undefined, heading.format(day)));
    if (here.length === 0) {
      column.append(element("p", "none", "–"));
    }
    for (const entry of here) {
      column.append(entryNode(entry, context, time));
    }
    wrap.append(column);
  }
  root.append(wrap);
}

/** One agenda row: time (or release kind) on the left, what it is in the middle, its status on the right. */
function agendaRow(entry: Entry, context: ViewContext, timeFormat: Intl.DateTimeFormat): HTMLElement {
  const row = element("li", `agenda-row ${entry.status}`);
  const when = element("span", "when");
  when.append(icon(entry.kind), document.createTextNode(entry.allDay ? context.text.allDay : timeFormat.format(entry.date)));
  const what = element("span", "what");
  what.append(element("span", "title", entry.title), element("span", "detail", context.showSource ? `${entry.detail} · ${entry.source}` : entry.detail));
  row.append(when, what, element("span", "status", statusLabel(context.text, entry.status)));
  return row;
}

function renderList(root: HTMLElement, context: ViewContext, entries: readonly Entry[]): void {
  const heading = new Intl.DateTimeFormat(context.locale, { weekday: "long", day: "numeric", month: "long" });
  const time = new Intl.DateTimeFormat(context.locale, { hour: "numeric", minute: "2-digit" });
  const wrap = element("div", "agenda");
  for (const [key, here] of byDay(entries)) {
    const day = new Date(key);
    const section = element("section", `agenda-day${isToday(day) ? " today" : ""}`);
    section.append(element("h3", undefined, heading.format(day)));
    const list = element("ul");
    for (const entry of here) {
      list.append(agendaRow(entry, context, time));
    }
    section.append(list);
    wrap.append(section);
  }
  root.append(wrap);
}

/** Draws `view` into `root` for the range starting at `from` (`month` is the shown month, for dimming other days). */
export function renderView(root: HTMLElement, view: View, context: ViewContext, entries: readonly Entry[], range: { from: Date; days: number; month: number }): void {
  switch (view) {
    case "month":
      renderMonth(root, context, entries, range.from, range.month, Math.ceil(range.days / 7));
      return;
    case "week":
      renderDays(root, context, entries, range.from, 7, "week");
      return;
    case "day":
      renderDays(root, context, entries, range.from, 1, "single-day");
      return;
    case "list":
      if (entries.length === 0) {
        root.append(element("p", "empty", context.text.nothing));
      }
      renderList(root, context, entries);
  }
}

export function renderLegend(root: HTMLElement, text: CalendarStrings): void {
  const legend = element("ul", "legend");
  legend.setAttribute("aria-label", text.legend);
  for (const status of ["downloaded", "missing", "upcoming", "unmonitored", "event"] as const) {
    const item = element("li");
    item.append(element("span", `dot ${status}`), document.createTextNode(statusLabel(text, status)));
    legend.append(item);
  }
  root.append(legend);
}
