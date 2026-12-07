/**
 * Purpose: The now-playing widget's entry point: shows what's playing on the configured Jellyfin and Plex servers.
 * Responsibilities: Load the sessions every few seconds (only while the page is visible), and draw one card per
 *                   playing item: its poster, title, series or artist, a progress bar, paused or playing, and optionally who and
 *                   where. Posters are fetched once per item and kept.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./sessions, ./strings
 * Notes: Runs sandboxed with no network: data comes only through host.call(). Reading only, so it works the same for
 *        guests. Built with DOM methods and textContent only; nothing from a server is parsed as HTML.
 */
import { connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { loadPlaying, type Playing } from "./sessions.js";
import { strings, type NowPlayingStrings } from "./strings.js";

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

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

function subtitle(item: Playing, text: NowPlayingStrings): string | null {
  switch (item.kind) {
    case "episode":
      return [item.context, item.season !== null || item.episode !== null ? text.episode(item.season, item.episode) : null].filter((part) => part !== null).join(" · ") || null;
    case "track":
      return item.context;
    case "movie":
      return item.year === null ? null : String(item.year);
    default:
      return null;
  }
}

/** A poster's data: URL, or null when it couldn't be had. */
type ArtLoader = (art: NonNullable<Playing["art"]>) => Promise<string | null>;

function card(item: Playing, text: NowPlayingStrings, showUsers: boolean, manyServers: boolean, loadArt: ArtLoader): HTMLElement {
  const article = element("article", item.paused ? "item paused" : "item");
  // The poster sits beside the text; it appears once loaded, and the card stays as it is if there's none.
  const root = element("div", "body");
  if (item.art !== null) {
    const art = document.createElement("img");
    art.className = "art";
    art.alt = "";
    art.hidden = true;
    void loadArt(item.art).then((url) => {
      if (url !== null) {
        art.src = url;
        art.hidden = false;
        article.classList.add("has-art");
      }
    });
    article.append(art);
  }
  article.append(root);
  const head = element("div", "head");
  const state = element("span", "state", item.paused ? "❚❚" : "▶");
  state.setAttribute("role", "img");
  state.setAttribute("aria-label", item.paused ? text.paused : text.playing);
  head.append(state, element("span", "title", item.title));
  root.append(head);
  const sub = subtitle(item, text);
  if (sub !== null) {
    root.append(element("div", "subtitle", sub));
  }
  if (item.positionMs !== null && item.durationMs !== null && item.durationMs > 0) {
    const bar = element("div", "bar");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    const percent = Math.min(100, Math.max(0, (item.positionMs / item.durationMs) * 100));
    bar.setAttribute("aria-valuenow", String(Math.round(percent)));
    const fill = element("div", "fill");
    fill.style.width = `${percent}%`;
    bar.append(fill);
    root.append(bar);
  }
  const meta = element("div", "meta");
  if (item.positionMs !== null && item.durationMs !== null && item.durationMs > 0) {
    meta.append(element("span", undefined, text.progress(clock(item.positionMs), clock(item.durationMs))));
  }
  if (showUsers) {
    const who = [item.user, item.device].filter((part) => part !== null).join(" · ");
    if (who !== "") {
      meta.append(element("span", undefined, who));
    }
  }
  if (item.transcoding) {
    meta.append(element("span", "tag", text.transcoding));
  }
  if (manyServers) {
    meta.append(element("span", "server", item.server));
  }
  if (meta.childElementCount > 0) {
    root.append(meta);
  }
  return article;
}

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  host.autoResize();
  const text = strings(host.init.locale);
  const root = document.getElementById("now-playing");
  if (root === null) {
    return;
  }
  if (host.init.services.length === 0) {
    root.replaceChildren(element("p", "empty", text.noServices));
    root.setAttribute("aria-busy", "false");
    return;
  }
  const showUsers = host.init.settings["showUsers"] === true;
  const refreshMs = Math.max(5, Math.min(300, Number(host.init.settings["refreshSeconds"] ?? 15))) * 1000;
  const manyServers = host.init.services.length > 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Posters are fetched once per item and kept, so refreshing doesn't fetch them again.
  const posters = new Map<string, Promise<string | null>>();
  const loadArt: ArtLoader = (art) => {
    const key = `${art.action}|${art.service}|${art.item}|${art.version ?? ""}`;
    let poster = posters.get(key);
    if (poster === undefined) {
      poster = host.call<string>(art.action, art.service, { path: art.version === undefined ? { item: art.item } : { item: art.item, version: art.version } }).then((url) => (typeof url === "string" ? url : null), () => null);
      posters.set(key, poster);
    }
    return poster;
  };

  const refresh = async (): Promise<void> => {
    clearTimeout(timer);
    const { playing, problems } = await loadPlaying(host);
    const nodes: HTMLElement[] = playing.map((item) => card(item, text, showUsers, manyServers, loadArt));
    if (playing.length === 0) {
      nodes.push(element("p", "empty", text.nothing));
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
