/**
 * Purpose: The media-stats widget's entry point: what's been watched (Plex, through Tautulli) and how big the
 *          libraries are (Tautulli and Jellyfin).
 * Responsibilities: For each Tautulli: the most watched movies and shows (with posters), most played music, who
 *                   watched most and what was last watched (if shown), the most used apps, and library sizes, over the
 *                   chosen days. For each Jellyfin: its library counts. Refreshes every 15 minutes while visible.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./strings
 * Notes: Runs sandboxed with no network: data and posters come only through host.call(). People's names are as each
 *        group's People view under Data filters says: Calomir replaces other people's with made-up names before they
 *        reach the widget. Built with DOM methods and textContent only; nothing from a server is parsed as HTML.
 */
import { CallFailed, connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { strings, type StatsStrings } from "./strings.js";

interface StatRow {
  readonly title?: string; readonly grandparent_title?: string; readonly total_plays?: number; readonly year?: number; readonly platform?: string;
  readonly user?: string; readonly friendly_name?: string; readonly thumb?: string; readonly grandparent_thumb?: string; readonly last_watch?: number;
}
interface StatGroup { readonly stat_id?: string; readonly rows?: readonly StatRow[] }
interface Library { readonly section_name?: string; readonly section_type?: string; readonly count?: string | number; readonly parent_count?: string | number; readonly child_count?: string | number }
type JellyfinCounts = Partial<Record<keyof StatsStrings["counts"], number>>;

const REFRESH_MS = 15 * 60_000;
const ROWS = 5;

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

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function num(value: unknown): number | null {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

function message(error: unknown): string {
  return error instanceof CallFailed || error instanceof Error ? error.message : String(error);
}

interface Line {
  readonly label: string;
  readonly sub?: string | null;
  readonly count: string;
  /** Tautulli's image path for a poster. */
  readonly art?: string | null;
}

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  host.autoResize();
  const t: StatsStrings = strings(host.init.locale);
  const numbers = new Intl.NumberFormat(host.init.locale);
  const ago = new Intl.RelativeTimeFormat(host.init.locale, { numeric: "auto" });
  const root = document.getElementById("media-stats");
  if (root === null) {
    return;
  }
  if (host.init.services.length === 0) {
    root.replaceChildren(element("p", "empty", t.noServices));
    root.setAttribute("aria-busy", "false");
    return;
  }
  const days = Number(host.init.settings["days"] ?? "30") || 30;
  const showPeople = host.init.settings["showPeople"] !== false;
  const many = host.init.services.length > 1;
  const posters = new Map<string, Promise<string | null>>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const poster = (serviceId: string, path: string): Promise<string | null> => {
    const key = `${serviceId}|${path}`;
    let found = posters.get(key);
    if (found === undefined) {
      found = host.call<string>("poster", serviceId, { query: { img: path } }).then((url) => (typeof url === "string" ? url : null), () => null);
      posters.set(key, found);
    }
    return found;
  };

  const when = (seconds: number): string => {
    const delta = Math.round(seconds - Date.now() / 1000);
    const [unit, size]: readonly [Intl.RelativeTimeFormatUnit, number] = Math.abs(delta) >= 86_400 ? ["day", 86_400] : Math.abs(delta) >= 3600 ? ["hour", 3600] : ["minute", 60];
    return ago.format(Math.round(delta / size), unit);
  };

  /** A list under a heading: ranked (a top list) unless `ranked` is false; with posters when a service is given. */
  const block = (heading: string, lines: readonly Line[], serviceId?: string, ranked = true): HTMLElement | null => {
    if (lines.length === 0) {
      return null;
    }
    const box = element("section", "block");
    const list = element("ol", "rows");
    lines.forEach((line, index) => {
      const row = element("li", "row");
      if (serviceId !== undefined && line.art !== undefined) {
        row.classList.add("has-art");
        const image = element("img", "art");
        image.alt = "";
        if (line.art !== null) {
          void poster(serviceId, line.art).then((url) => {
            if (url !== null) {
              image.src = url;
            }
          });
        }
        row.append(image);
      } else if (ranked) {
        row.append(element("span", "rank", String(index + 1)));
      } else {
        row.classList.add("plain");
      }
      const label = element("span", "label", line.label);
      if (line.sub !== undefined && line.sub !== null) {
        label.append(" ", element("span", "sub", line.sub));
      }
      row.append(label, element("span", "count", line.count));
      list.append(row);
    });
    box.append(element("h3", "heading", heading), list);
    return box;
  };

  const tautulli = async (service: { readonly id: string; readonly name: string }): Promise<HTMLElement[]> => {
    const [stats, libraries] = await Promise.all([
      host.call<{ response?: { data?: readonly StatGroup[] } }>("homeStats", service.id, { query: { time_range: days } }),
      host.call<{ response?: { data?: readonly Library[] } }>("libraries", service.id).catch((): { response?: { data?: readonly Library[] } } => ({})),
    ]);
    const group = (id: string): readonly StatRow[] => (stats.response?.data ?? []).find((candidate) => candidate.stat_id === id)?.rows?.slice(0, ROWS) ?? [];
    const plays = (row: StatRow): string => t.plays(num(row.total_plays) ?? 0);
    const person = (row: StatRow): string => text(row.friendly_name) ?? text(row.user) ?? "?";
    const blocks = [
      block(t.topMovies, group("top_movies").map((row) => ({ label: text(row.title) ?? "?", sub: num(row.year) === null ? null : String(row.year), count: plays(row), art: text(row.thumb) })), service.id),
      block(t.topShows, group("top_tv").map((row) => ({ label: text(row.grandparent_title) ?? text(row.title) ?? "?", count: plays(row), art: text(row.grandparent_thumb) ?? text(row.thumb) })), service.id),
      block(t.topMusic, group("top_music").map((row) => ({ label: text(row.grandparent_title) ?? text(row.title) ?? "?", count: plays(row) }))),
      showPeople ? block(t.topPeople, group("top_users").map((row) => ({ label: person(row), count: plays(row) }))) : null,
      block(t.topPlatforms, group("top_platforms").map((row) => ({ label: text(row.platform) ?? "?", count: plays(row) }))),
      showPeople ? block(t.lastWatched, group("last_watched").map((row) => ({ label: text(row.grandparent_title) ?? text(row.title) ?? "?", sub: person(row), count: num(row.last_watch) === null ? "" : when(num(row.last_watch) ?? 0) }))) : null,
      block(t.libraries, (libraries.response?.data ?? []).map((library) => {
        const count = numbers.format(num(library.count) ?? 0);
        const parent = numbers.format(num(library.parent_count) ?? 0);
        const child = numbers.format(num(library.child_count) ?? 0);
        return { label: text(library.section_name) ?? "?", count: library.section_type === "show" ? t.showsEpisodes(count, child) : library.section_type === "artist" ? t.artistsTracks(count, child) : library.section_type === "photo" ? `${count} · ${parent}` : t.items(count) };
      }), undefined, false),
    ].filter((node): node is HTMLElement => node !== null);
    return blocks.length === 0 ? [element("p", "empty", t.nothing)] : blocks;
  };

  const jellyfin = async (service: { readonly id: string }): Promise<HTMLElement[]> => {
    const counts = await host.call<JellyfinCounts>("jellyfinCounts", service.id);
    const grid = element("div", "counts");
    for (const key of Object.keys(t.counts) as (keyof StatsStrings["counts"])[]) {
      const value = num(counts[key]);
      if (value !== null && value > 0) {
        const stat = element("div", "stat");
        stat.append(element("span", "value", numbers.format(value)), element("span", "name", t.counts[key]));
        grid.append(stat);
      }
    }
    const box = element("section", "block");
    box.append(element("h3", "heading", t.libraries), grid);
    return [box];
  };

  const refresh = async (): Promise<void> => {
    clearTimeout(timer);
    const sections = await Promise.all(host.init.services.map(async (service) => {
      const box = element("section", "server");
      box.setAttribute("aria-label", service.name);
      if (many) {
        box.append(element("h2", "server-name", service.name));
      }
      try {
        box.append(...(service.kind === "tautulli" ? await tautulli(service) : service.kind === "jellyfin" ? await jellyfin(service) : []));
      } catch (error: unknown) {
        box.append(element("p", "problem", t.problem(service.name, message(error))));
      }
      return box;
    }));
    root.replaceChildren(...sections);
    root.setAttribute("aria-busy", "false");
    if (document.visibilityState === "visible") {
      timer = setTimeout(() => void refresh(), REFRESH_MS);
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
