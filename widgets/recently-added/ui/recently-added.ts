/**
 * Purpose: The recently-added widget's entry point: what's newest on the configured servers, with posters and covers.
 * Responsibilities: Load each server's newest items every so often (only while the page is visible), merge them newest
 *                   first, and draw a grid of tiles: poster, title, series or artist, and when it was added. Posters are
 *                   fetched once per item and kept.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./sources, ./strings
 * Notes: Runs sandboxed with no network: data and posters come only through host.call(). Reading only, so it works the
 *        same for guests. Built with DOM methods and textContent only; nothing from a server is parsed as HTML.
 */
import { connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { loadRecent, type ArtRequest, type Recent } from "./sources.js";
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
  const count = Math.max(3, Math.min(24, Number(host.init.settings["count"] ?? 12)));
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
    const { items, problems } = await loadRecent(host, text.series);
    const nodes: HTMLElement[] = [];
    if (items.length === 0) {
      nodes.push(element("p", "empty", text.nothing));
    } else {
      const grid = element("div", "grid");
      grid.append(...items.slice(0, count).map((item) => tile(item, text, format, loadArt)));
      nodes.push(grid);
    }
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
