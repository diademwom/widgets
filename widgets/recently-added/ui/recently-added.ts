/**
 * Purpose: The recently-added widget's entry point: what's newest on the configured servers, with posters and covers.
 * Responsibilities: Load each server's newest items every so often (only while the page is visible) and draw a row of
 *                   tiles per server, per library or for everything (the admin's choice): poster, title, series or
 *                   artist, and when it was added. Rows scroll sideways (swipe, or the arrows on screens with a mouse);
 *                   in a narrow frame each row folds, and rows after the second start folded. Scroll positions and
 *                   folds survive a refresh. Posters are fetched once per item and kept.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./sources, ./strings
 * Notes: Runs sandboxed with no network: data and posters come only through host.call(). Reading only, so it works the
 *        same for guests. Built with DOM methods and textContent only; nothing from a server is parsed as HTML.
 */
import { connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { loadRecent, type ArtRequest, type Grouping, type Recent, type Shelf } from "./sources.js";
import { strings, type RecentStrings } from "./strings.js";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, content?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (content !== undefined) {
    node.textContent = content;
  }
  return node;
}

function subtitle(item: Recent, text: RecentStrings): string | null {
  switch (item.kind) {
    case "episode":
      return `${text.episode(item.season, item.episode)} · ${item.title}`;
    case "season":
      return item.context;
    case "album":
    case "book":
      return item.context;
    case "movie":
      return item.year === null ? null : String(item.year);
    default:
      return null;
  }
}

/** "3 hours ago", in the viewer's language. */
function ago(at: number, format: Intl.RelativeTimeFormat): string {
  const seconds = Math.round((at - Date.now()) / 1000);
  const units: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [["day", 86_400], ["hour", 3600], ["minute", 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) {
      return format.format(Math.round(seconds / size), unit);
    }
  }
  return format.format(0, "minute");
}

type ArtLoader = (art: ArtRequest) => Promise<string | null>;

function tile(item: Recent, text: RecentStrings, format: Intl.RelativeTimeFormat, loadArt: ArtLoader): HTMLElement {
  const box = element("article", "item");
  const title = item.kind === "season" ? text.season(item.season) : item.title;
  const poster = element("div", item.kind === "album" ? "poster square" : "poster");
  poster.append(element("span", "initial", (item.context ?? title).slice(0, 1).toUpperCase()));
  if (item.art !== null) {
    void loadArt(item.art).then((url) => {
      if (url !== null) {
        const image = document.createElement("img");
        image.alt = "";
        image.src = url;
        poster.replaceChildren(image);
      }
    });
  }
  // A season or an episode is headed by its show; the season or episode goes underneath.
  box.append(poster, element("span", "title", (item.kind === "season" || item.kind === "episode") && item.context !== null ? item.context : title));
  const sub = item.kind === "season" ? title : subtitle(item, text);
  if (sub !== null && sub !== "") {
    box.append(element("span", "subtitle", sub));
  }
  if (item.addedAt !== null) {
    box.append(element("span", "when", ago(item.addedAt, format)));
  }
  box.title = item.server;
  return box;
}

/** Narrower than this (CSS px of the frame), rows fold: the SDK's "narrow" band. */
const NARROW_WIDTH = 560;
/** In a narrow frame, this many rows start unfolded. */
const OPEN_WHEN_NARROW = 2;

/** What a row's title says: its library, server, or both when there are several servers. */
function shelfTitle(shelf: Shelf, servers: number, text: RecentStrings): string {
  if (shelf.library === null) {
    return shelf.server === "" ? "" : shelf.server;
  }
  return servers > 1 ? text.libraryOn(shelf.library, shelf.server) : shelf.library;
}

/** A row's state kept across refreshes: whether it's folded and how far it's scrolled. */
interface ShelfState { open: boolean; scroll: number }

/** A row; `lone` is the only row with nothing to name it by: no title, and it doesn't fold. */
function shelfNode(title: string, lone: boolean, state: ShelfState, text: RecentStrings, tiles: HTMLElement[]): HTMLElement {
  const box = element("details", lone ? "shelf lone" : "shelf");
  box.open = lone || state.open;
  box.addEventListener("toggle", () => {
    if (lone && !box.open) {
      box.open = true;
    }
    state.open = box.open;
  });
  const head = element("summary", "shelf-head");
  if (lone) {
    head.tabIndex = -1;
    head.addEventListener("click", (event) => { event.preventDefault(); });
  } else {
    head.append(element("h2", "shelf-title", title));
  }
  const row = element("div", "row");
  row.setAttribute("role", "list");
  row.tabIndex = 0;
  row.setAttribute("aria-label", title);
  for (const tile of tiles) {
    tile.setAttribute("role", "listitem");
  }
  row.append(...tiles);
  // Arrows for screens with a mouse (styles hide them on touch screens): a page of posters at a time.
  const arrows = element("div", "arrows");
  const arrow = (label: string, direction: 1 | -1, glyph: string): HTMLButtonElement => {
    const button = element("button", "arrow", glyph);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      row.scrollBy({ left: direction * Math.max(120, row.clientWidth - 120), behavior: "smooth" });
    });
    return button;
  };
  const back = arrow(text.back, -1, "‹");
  const forward = arrow(text.forward, 1, "›");
  const update = (): void => {
    state.scroll = row.scrollLeft;
    back.disabled = row.scrollLeft <= 1;
    forward.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
  };
  row.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(row);
  arrows.append(back, forward);
  head.append(arrows);
  box.append(head, row);
  requestAnimationFrame(() => { row.scrollLeft = state.scroll; update(); });
  return box;
}

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  host.autoResize();
  const text = strings(host.init.locale);
  const format = new Intl.RelativeTimeFormat(host.init.locale, { numeric: "auto" });
  const root = document.getElementById("recently-added");
  if (root === null) {
    return;
  }
  if (host.init.services.length === 0) {
    root.replaceChildren(element("p", "empty", text.noServices));
    root.setAttribute("aria-busy", "false");
    return;
  }
  const count = Math.max(3, Math.min(30, Number(host.init.settings["count"] ?? 12)));
  const grouping: Grouping = (["server", "library", "none"] as const).find((choice) => choice === host.init.settings["group"]) ?? "server";
  const states = new Map<string, ShelfState>();
  const refreshMs = Math.max(5, Math.min(240, Number(host.init.settings["refreshMinutes"] ?? 15))) * 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Posters are fetched once per item and kept, so refreshing doesn't fetch them again.
  const posters = new Map<string, Promise<string | null>>();
  const loadArt: ArtLoader = (art) => {
    const key = `${art.action}|${art.service}|${JSON.stringify(art.path)}`;
    let poster = posters.get(key);
    if (poster === undefined) {
      poster = host.call<string>(art.action, art.service, { path: art.path }).then((url) => (typeof url === "string" ? url : null), () => null);
      posters.set(key, poster);
    }
    return poster;
  };

  const refresh = async (): Promise<void> => {
    clearTimeout(timer);
    const { shelves, problems } = await loadRecent(host, grouping, text.series);
    const nodes: HTMLElement[] = [];
    const narrow = window.innerWidth < NARROW_WIDTH;
    if (shelves.length === 0) {
      nodes.push(element("p", "empty", text.nothing));
    }
    shelves.forEach((shelf, index) => {
      const title = shelfTitle(shelf, host.init.services.length, text);
      let state = states.get(shelf.key);
      if (state === undefined) {
        state = { open: !narrow || index < OPEN_WHEN_NARROW, scroll: 0 };
        states.set(shelf.key, state);
      }
      const tiles = shelf.items.slice(0, count).map((item) => tile(item, text, format, loadArt));
      // The only row, of everything or of the only server: nothing to name it by.
      const lone = shelves.length === 1 && grouping !== "library";
      nodes.push(shelfNode(lone ? text.recent : title, lone, state, text, tiles));
    });
    for (const problem of problems) {
      nodes.push(element("p", "problem", text.problem(problem.server, problem.message)));
    }
    root.replaceChildren(...nodes);
    root.setAttribute("aria-busy", "false");
    if (document.visibilityState === "visible") {
      timer = setTimeout(() => void refresh(), refreshMs);
    }
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refresh();
    } else {
      clearTimeout(timer);
    }
  });
  await refresh();
}

void main();
