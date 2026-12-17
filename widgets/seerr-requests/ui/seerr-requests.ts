/**
 * Purpose: The Seerr requests widget's entry point: requests in Seerr, as each viewer's own Seerr account sees them.
 * Responsibilities: Load the requests every so often (only while the page is visible) and draw one card per request:
 *                   its poster, title and year, movie or series (and seasons), who asked and when, and its status. Viewers
 *                   whose Seerr account may manage requests, and who may change data here, get Approve and Decline on
 *                   requests waiting for approval. Viewers not signed in to Seerr are told to sign in.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./requests, ./strings
 * Notes: Runs sandboxed with no network: data and posters come only through host.call(). Posters come from Seerr's
 *        image cache, or from TMDB's image server when that fails and the admin added it. Built with DOM methods and
 *        textContent only; nothing from a server is parsed as HTML.
 */
import { connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { decide, loadRequests, posterOf, seerrServices, type SeerrRequest } from "./requests.js";
import { strings, type SeerrStrings } from "./strings.js";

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

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  host.autoResize();
  const t: SeerrStrings = strings(host.init.locale);
  const dates = new Intl.DateTimeFormat(host.init.locale, { dateStyle: "medium" });
  const root = document.getElementById("seerr-requests");
  if (root === null) {
    return;
  }
  if (seerrServices(host).length === 0) {
    root.replaceChildren(element("p", "empty", t.noServices));
    root.setAttribute("aria-busy", "false");
    return;
  }
  const filter = String(host.init.settings["filter"] ?? "all");
  const take = Math.max(3, Math.min(50, Number(host.init.settings["count"] ?? 15)));
  const refreshMs = Math.max(30, Math.min(900, Number(host.init.settings["refreshSeconds"] ?? 60))) * 1000;
  const many = seerrServices(host).length > 1;
  const posters = new Map<string, Promise<string | null>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failure: string | undefined;

  const card = (request: SeerrRequest, canManage: boolean): HTMLElement => {
    const box = element("article", `item ${request.state}`);
    // A placeholder the poster fills once it's loaded.
    const poster = element("div", "poster");
    if (request.posterFile !== null) {
      const key = `${request.serviceId}|${request.posterFile}`;
      let found = posters.get(key);
      if (found === undefined) {
        found = posterOf(host, request.serviceId, request.suffix, request.posterFile);
        posters.set(key, found);
      }
      void found.then((url) => {
        if (url !== null) {
          const image = element("img");
          image.alt = "";
          image.src = url;
          poster.replaceChildren(image);
        }
      });
    }
    const body = element("div", "body");
    const title = element("span", "title", request.title ?? (request.kind === "tv" ? t.series : t.movie));
    if (request.year !== null) {
      title.append(" ", element("span", "year", `(${request.year})`));
    }
    const meta = element("div", "meta");
    meta.append(element("span", "status", t.states[request.state]));
    meta.append(element("span", undefined, `${request.kind === "tv" ? (request.seasons.length > 0 ? t.seasons(request.seasons.join(", ")) : t.series) : t.movie}${request.is4k ? " · 4K" : ""}`));
    if (request.requester !== null) {
      meta.append(element("span", undefined, t.by(request.requester)));
    }
    if (request.createdAt !== null) {
      meta.append(element("span", undefined, dates.format(request.createdAt)));
    }
    body.append(title, meta);
    if (canManage && request.state === "pending") {
      const actions = element("div", "actions");
      for (const [label, aria, approve] of [[t.approve, t.approveLabel, true], [t.decline, t.declineLabel, false]] as const) {
        const button = element("button", approve ? "approve" : "decline", label);
        button.type = "button";
        button.setAttribute("aria-label", aria(request.title ?? label));
        button.addEventListener("click", () => {
          for (const other of actions.querySelectorAll("button")) {
            other.disabled = true;
          }
          void decide(host, request, approve).catch((error: unknown) => { failure = error instanceof Error ? error.message : String(error); }).then(() => refresh());
        });
        actions.append(button);
      }
      body.append(actions);
    }
    box.append(poster, body);
    return box;
  };

  const refresh = async (): Promise<void> => {
    clearTimeout(timer);
    const services = await loadRequests(host, filter, take);
    const nodes: HTMLElement[] = [];
    for (const service of services) {
      if (many) {
        nodes.push(element("h2", "server", service.server));
      }
      if (service.signInNeeded) {
        nodes.push(element("p", "hint", t.signIn(service.server)));
      } else if (service.problem !== undefined) {
        nodes.push(element("p", "problem", t.problem(service.server, service.problem)));
      } else if (service.requests.length === 0) {
        nodes.push(element("p", "empty", t.nothing));
      } else {
        nodes.push(...service.requests.map((request) => card(request, service.canManage && !host.init.readonly)));
      }
    }
    if (failure !== undefined) {
      nodes.push(element("p", "problem", failure));
      failure = undefined;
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
