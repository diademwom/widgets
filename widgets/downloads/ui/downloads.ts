/**
 * Purpose: The downloads widget's entry point: what the configured download clients are doing.
 * Responsibilities: Load every client's queue every few seconds (only while the page is visible) and draw one card per
 *                   download: its name, progress, state, speed, time left and category; total speeds; pause and resume
 *                   per download and for all shown, for viewers who may change data; optionally hide finished ones.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./clients, ./strings
 * Notes: Runs sandboxed with no network: data comes only through host.call(). Controls appear only when Calomir says
 *        the viewer may change data (init.readonly), and Calomir refuses them otherwise anyway. Built with DOM methods
 *        and textContent only; nothing from a server is parsed as HTML.
 */
import { connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { loadDownloads, setPaused, type Download } from "./clients.js";
import { strings, type DownloadsStrings } from "./strings.js";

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

function bytes(value: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 100 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit] ?? "B"}`;
}

function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) {
    return "<1 min";
  }
  if (minutes < 60) {
    return `${String(minutes)} min`;
  }
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${String(hours)} h ${String(minutes % 60)} min` : `${String(Math.round(hours / 24))} d`;
}

/** Whether a download can be paused (true), resumed (false), or neither (undefined). */
function pausable(item: Download): boolean | undefined {
  if (item.state === "paused" || item.state === "finished") {
    return false;
  }
  return item.state === "error" ? undefined : true;
}

function card(item: Download, text: DownloadsStrings, manyServers: boolean, control: ((item: Download, pause: boolean) => Promise<void>) | undefined): HTMLElement {
  const article = element("article", `item ${item.state}`);
  const head = element("div", "head");
  head.append(element("span", "name", item.name));
  const canPause = pausable(item);
  if (control !== undefined && canPause !== undefined) {
    const button = element("button", undefined, canPause ? "❚❚" : "▶");
    button.type = "button";
    button.setAttribute("aria-label", canPause ? text.pause(item.name) : text.resume(item.name));
    button.addEventListener("click", () => {
      button.disabled = true;
      void control(item, canPause);
    });
    head.append(button);
  }
  article.append(head);
  if (item.progress !== null) {
    const percent = Math.min(100, Math.max(0, item.progress * 100));
    const bar = element("div", "bar");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(Math.round(percent)));
    bar.setAttribute("aria-label", item.name);
    const fill = element("div", "fill");
    fill.style.width = `${String(percent)}%`;
    bar.append(fill);
    article.append(bar);
  }
  const meta = element("div", "meta");
  meta.append(element("span", "state", item.progress === null || item.state === "seeding" || item.state === "finished" ? text.states[item.state] : `${text.states[item.state]} · ${String(Math.floor(item.progress * 100))}%`));
  if (item.state === "downloading" && item.down !== null && item.down > 0) {
    meta.append(element("span", undefined, `↓ ${bytes(item.down)}/s`));
  }
  if (item.state === "seeding" && item.up !== null && item.up > 0) {
    meta.append(element("span", undefined, `↑ ${bytes(item.up)}/s`));
  }
  if (item.state === "downloading" && item.etaSeconds !== null) {
    meta.append(element("span", undefined, text.left(duration(item.etaSeconds))));
  }
  if (item.sizeBytes !== null && item.sizeBytes > 0) {
    meta.append(element("span", undefined, bytes(item.sizeBytes)));
  }
  if (item.category !== null) {
    meta.append(element("span", undefined, item.category));
  }
  if (manyServers) {
    meta.append(element("span", "server", item.server));
  }
  article.append(meta);
  return article;
}

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  host.autoResize();
  const text = strings(host.init.locale);
  const root = document.getElementById("downloads");
  if (root === null) {
    return;
  }
  if (host.init.services.length === 0) {
    root.replaceChildren(element("p", "empty", text.noServices));
    root.setAttribute("aria-busy", "false");
    return;
  }
  const hideFinished = host.init.settings["hideFinished"] !== false;
  const refreshMs = Math.max(5, Math.min(300, Number(host.init.settings["refreshSeconds"] ?? 10))) * 1000;
  const manyServers = host.init.services.length > 1;
  const canChange = !host.init.readonly;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let problems: { server: string; message: string }[] = [];

  /** Pauses or resumes downloads, grouped by client, then shows the result. */
  const apply = async (items: readonly Download[], pause: boolean): Promise<void> => {
    const byClient = new Map<string, Download[]>();
    for (const item of items) {
      byClient.set(item.serviceId, [...(byClient.get(item.serviceId) ?? []), item]);
    }
    const failures: { server: string; message: string }[] = [];
    await Promise.all([...byClient.values()].map(async (group) => {
      const first = group[0];
      if (first !== undefined) {
        await setPaused(host, first.kind, first.serviceId, group.map((item) => item.id), pause).catch((error: unknown) => {
          failures.push({ server: first.server, message: error instanceof Error ? error.message : String(error) });
        });
      }
    }));
    problems = failures;
    await refresh();
  };

  const refresh = async (): Promise<void> => {
    clearTimeout(timer);
    const result = await loadDownloads(host);
    const finished = (item: Download): boolean => item.state === "finished" || item.state === "seeding";
    const shown = hideFinished ? result.downloads.filter((item) => !finished(item)) : result.downloads;
    const nodes: HTMLElement[] = [];
    const down = result.downloads.reduce((sum, item) => sum + (item.down ?? 0), 0) + result.speeds.reduce((sum, speed) => sum + speed, 0);
    const up = result.downloads.reduce((sum, item) => sum + (item.up ?? 0), 0);
    if (result.downloads.length > 0) {
      const toolbar = element("div", "toolbar");
      toolbar.append(element("span", "totals", text.totals(`${bytes(down)}/s`, result.downloads.some((item) => item.up !== null) ? `${bytes(up)}/s` : null)));
      if (canChange) {
        const running = shown.filter((item) => pausable(item) === true);
        const stopped = shown.filter((item) => item.state === "paused");
        for (const [label, items, pause] of [[text.pauseAll, running, true], [text.resumeAll, stopped, false]] as const) {
          if (items.length > 0) {
            const button = element("button", undefined, label);
            button.type = "button";
            button.addEventListener("click", () => {
              button.disabled = true;
              void apply(items, pause);
            });
            toolbar.append(button);
          }
        }
      }
      nodes.push(toolbar);
    }
    nodes.push(...shown.map((item) => card(item, text, manyServers, canChange ? async (one, pause) => apply([one], pause) : undefined)));
    if (shown.length === 0) {
      nodes.push(element("p", "empty", text.nothing));
    }
    const hidden = result.downloads.length - shown.length;
    if (hidden > 0) {
      nodes.push(element("p", "note", text.hidden(hidden)));
    }
    for (const problem of [...result.problems, ...problems]) {
      nodes.push(element("p", "problem", text.problem(problem.server, problem.message)));
    }
    problems = [];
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
