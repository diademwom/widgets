/**
 * Purpose: The Pi-hole widget's entry point: what each configured Pi-hole (version 6) has blocked today.
 * Responsibilities: Load each Pi-hole's summary, blocking state and (optionally) most blocked domains every so often
 *                   (only while the page is visible), and draw: whether it's blocking, queries today, blocked (count and
 *                   share), the blocklist's size, active clients and the top blocked domains. Viewers who may change
 *                   data can pause blocking for 5 minutes or an hour, and turn it back on.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./strings
 * Notes: Runs sandboxed with no network: data comes only through host.call(). Controls appear only when Calomir says
 *        the viewer may change data, and Calomir refuses them otherwise anyway. Built with DOM methods and textContent
 *        only; nothing from a server is parsed as HTML.
 */
import { CallFailed, connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { strings, type PiholeStrings } from "./strings.js";

interface Summary {
  readonly queries?: { readonly total?: number; readonly blocked?: number; readonly percent_blocked?: number };
  readonly clients?: { readonly active?: number };
  readonly gravity?: { readonly domains_being_blocked?: number };
}
interface Blocking { readonly blocking?: string; readonly timer?: number | null }
interface TopDomains { readonly domains?: readonly { readonly domain?: string; readonly count?: number }[] }

const TOP_COUNT = 5;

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

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function message(error: unknown): string {
  return error instanceof CallFailed || error instanceof Error ? error.message : String(error);
}

function stat(value: string, label: string, className = "stat"): HTMLElement {
  const box = element("div", className);
  box.append(element("span", "value", value), element("span", "label", label));
  return box;
}

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  host.autoResize();
  const text: PiholeStrings = strings(host.init.locale);
  const numbers = new Intl.NumberFormat(host.init.locale);
  const percent = new Intl.NumberFormat(host.init.locale, { maximumFractionDigits: 1 });
  const root = document.getElementById("pihole");
  if (root === null) {
    return;
  }
  if (host.init.services.length === 0) {
    root.replaceChildren(element("p", "empty", text.noServices));
    root.setAttribute("aria-busy", "false");
    return;
  }
  const showTop = host.init.settings["showTopBlocked"] !== false;
  const refreshMs = Math.max(10, Math.min(600, Number(host.init.settings["refreshSeconds"] ?? 30))) * 1000;
  const many = host.init.services.length > 1;
  const canChange = !host.init.readonly;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (number: number | null): string => (number === null ? "–" : numbers.format(number));

  const section = async (service: { readonly id: string; readonly name: string }): Promise<HTMLElement> => {
    const box = element("section", "pihole");
    box.setAttribute("aria-label", service.name);
    if (many) {
      box.append(element("h2", "name", service.name));
    }
    try {
      const [summary, blocking, top] = await Promise.all([
        host.call<Summary>("summary", service.id),
        host.call<Blocking>("blocking", service.id),
        showTop ? host.call<TopDomains>("topBlocked", service.id, { query: { count: TOP_COUNT } }).catch((): TopDomains => ({})) : Promise.resolve<TopDomains>({}),
      ]);
      const on = blocking.blocking !== "disabled";
      const status = element("div", "status");
      const seconds = num(blocking.timer);
      status.append(element("span", on ? "state" : "state off", on ? text.blockingOn : seconds !== null && seconds > 0 ? text.blockingOffFor(text.minutes(Math.max(1, Math.ceil(seconds / 60)))) : text.blockingOff));
      if (canChange) {
        const choices: readonly (readonly [string, Record<string, unknown>])[] = on
          ? [[text.pauseFor(text.minutes(5)), { blocking: false, timer: 300 }], [text.pauseFor(text.hour), { blocking: false, timer: 3600 }]]
          : [[text.resume, { blocking: true }]];
        for (const [label, body] of choices) {
          const button = element("button", undefined, label);
          button.type = "button";
          button.addEventListener("click", () => {
            button.disabled = true;
            void host.call("setBlocking", service.id, { body }).then(() => refresh(), (error: unknown) => {
              box.append(element("p", "problem", text.problem(service.name, message(error))));
              button.disabled = false;
            });
          });
          status.append(button);
        }
      }
      const blockedShare = num(summary.queries?.percent_blocked);
      const stats = element("div", "stats");
      stats.append(
        stat(show(num(summary.queries?.total)), text.queries),
        stat(blockedShare === null ? show(num(summary.queries?.blocked)) : `${percent.format(blockedShare)}%`, `${text.blocked} · ${show(num(summary.queries?.blocked))}`, "stat blocked"),
        stat(show(num(summary.gravity?.domains_being_blocked)), text.blocklist),
        stat(show(num(summary.clients?.active)), text.clients),
      );
      box.append(status, stats);
      const domains = (top.domains ?? []).filter((domain) => typeof domain.domain === "string").slice(0, TOP_COUNT);
      if (showTop && domains.length > 0) {
        const list = element("ul", "top");
        for (const domain of domains) {
          const row = element("li");
          row.append(element("span", "domain", domain.domain ?? ""), element("span", "count", show(num(domain.count))));
          list.append(row);
        }
        box.append(element("h3", "heading", text.topBlocked), list);
      }
    } catch (error: unknown) {
      box.append(element("p", "problem", text.problem(service.name, message(error))));
    }
    return box;
  };

  const refresh = async (): Promise<void> => {
    clearTimeout(timer);
    root.replaceChildren(...(await Promise.all(host.init.services.map(section))));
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
