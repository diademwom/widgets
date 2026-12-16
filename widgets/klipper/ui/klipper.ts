/**
 * Purpose: The Klipper widget's entry point: what each configured printer (Klipper, through Moonraker) is doing.
 * Responsibilities: For each printer, redrawn when Moonraker says something changed (a live stream) and every few
 *                   seconds besides, while the page is visible: its state (or why Klipper isn't ready), the print's
 *                   file, preview, progress, layer, time elapsed and left (the slicer's estimate when the file has one,
 *                   else from progress) and when it'll be done, hotend and bed temperatures and (optionally) every
 *                   other temperature sensor Klipper reports, and (optionally) its first webcam, live or as snapshots.
 *                   Viewers who may change data get pause, resume and cancel, a firmware restart after an error and,
 *                   when the admin turns it on, an emergency stop; the cancel and the emergency stop ask once more
 *                   before they're sent.
 * Public APIs: none (entry point)
 * Dependencies: @diademwom/calomir-widget-sdk, ./strings
 * Notes: Runs sandboxed with no network: data and images come only through Calomir. Previews are read from the
 *        gcodes folder by relative path (Calomir checks and encodes it). A webcam is shown when its snapshot is a
 *        "/<name>/?action=snapshot" address on the printer's own web server; live, Calomir relays its
 *        "/<name>/?action=stream". Built with DOM methods and textContent only; nothing from a server is parsed as HTML.
 */
import { CallFailed, connect, type WidgetHost } from "@diademwom/calomir-widget-sdk";
import { strings, type KlipperStrings, type PrinterState } from "./strings.js";

interface Status {
  readonly result?: {
    readonly status?: {
      readonly webhooks?: { readonly state?: string; readonly state_message?: string };
      readonly print_stats?: {
        readonly filename?: string; readonly state?: string; readonly print_duration?: number; readonly total_duration?: number;
        readonly filament_used?: number; readonly message?: string; readonly info?: { readonly current_layer?: number | null; readonly total_layer?: number | null };
      };
      readonly virtual_sdcard?: { readonly progress?: number; readonly is_active?: boolean };
      readonly display_status?: { readonly progress?: number; readonly message?: string | null };
      readonly extruder?: { readonly temperature?: number; readonly target?: number };
      readonly heater_bed?: { readonly temperature?: number; readonly target?: number };
      readonly heaters?: { readonly available_sensors?: readonly string[] };
    };
  };
}
interface Sensors { readonly result?: { readonly status?: Readonly<Record<string, { readonly temperature?: number; readonly target?: number }>> } }
interface Thumbnail { readonly width?: number; readonly height?: number; readonly relative_path?: string }
interface Metadata { readonly result?: { readonly estimated_time?: number; readonly layer_count?: number; readonly filament_total?: number; readonly thumbnails?: readonly Thumbnail[] } }
interface Webcam { readonly name?: string; readonly enabled?: boolean; readonly snapshot_url?: string; readonly flip_horizontal?: boolean; readonly flip_vertical?: boolean; readonly rotation?: number }
interface Webcams { readonly result?: { readonly webcams?: readonly Webcam[] } }
interface Camera { readonly id: string; readonly name: string; readonly transform: string }
interface Service { readonly id: string; readonly name: string }

/** Sensors the status already shows. */
const MAIN_SENSORS = new Set(["extruder", "heater_bed"]);

/** A sensor's name as people say it: "temperature_sensor chamber_temp" → "Chamber temp". */
function sensorLabel(object: string): string {
  const name = object.includes(" ") ? object.slice(object.indexOf(" ") + 1) : object;
  const words = name.replaceAll("_", " ").trim();
  return words === "" ? object : words.charAt(0).toUpperCase() + words.slice(1);
}

const PRINT_STATES: readonly PrinterState[] = ["printing", "paused", "complete", "cancelled", "error", "standby"];
const SHOWS_JOB: readonly PrinterState[] = ["printing", "paused", "complete", "cancelled", "error"];
/** A snapshot on the printer's own web server, as Mainsail and Fluidd set up crowsnest: "/webcam/?action=snapshot". */
const SNAPSHOT = /^\/([A-Za-z0-9_-]{1,32})\/\?action=snapshot$/;
/** How often a live webcam's address is renewed (Calomir's last at most 15 minutes), and how soon after it stops. */
const LIVE_RENEW_MS = 10 * 60_000;
const LIVE_RETRY_MS = 5000;
/** How long a cancel or emergency stop waits for its second click. */
const ARM_MS = 5000;
const WEBCAMS_MS = 60_000;
/** The preview size wanted: the smallest thumbnail at least this wide, else the largest. */
const THUMB_WIDTH = 140;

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

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function message(error: unknown): string {
  return error instanceof CallFailed || error instanceof Error ? error.message : String(error);
}

/** The printer's state: Klipper's own when it isn't ready, else the print's. */
function stateOf(status: Status): PrinterState {
  const klipper = status.result?.status?.webhooks?.state;
  if (klipper === "startup") {
    return "startup";
  }
  if (klipper === "shutdown") {
    return "shutdown";
  }
  if (klipper !== "ready") {
    return "klipperError";
  }
  const print = status.result?.status?.print_stats?.state;
  return PRINT_STATES.find((state) => state === print) ?? "standby";
}

/** The preview's path under the gcodes folder: Moonraker gives it relative to the file's own folder. */
function thumbnailPath(filename: string, thumbnails: readonly Thumbnail[]): string | null {
  const folder = filename.includes("/") ? filename.slice(0, filename.lastIndexOf("/") + 1) : "";
  const usable = thumbnails
    .map((thumb) => ({ width: num(thumb.width) ?? 0, path: text(thumb.relative_path) }))
    .filter((thumb): thumb is { width: number; path: string } => thumb.path !== null && `${folder}${thumb.path}`.length <= 1000)
    .sort((a, b) => a.width - b.width);
  const chosen = usable.find((thumb) => thumb.width >= THUMB_WIDTH) ?? usable.at(-1);
  return chosen === undefined ? null : `${folder}${chosen.path}`;
}

function cameraOf(answer: Webcams): Camera | null {
  for (const webcam of answer.result?.webcams ?? []) {
    const match = SNAPSHOT.exec(text(webcam.snapshot_url) ?? "");
    if (webcam.enabled !== false && match !== null) {
      const turns = [num(webcam.rotation) ?? 0 ? `rotate(${String(num(webcam.rotation))}deg)` : "", webcam.flip_horizontal === true ? "scaleX(-1)" : "", webcam.flip_vertical === true ? "scaleY(-1)" : ""];
      return { id: match[1] ?? "", name: text(webcam.name) ?? match[1] ?? "", transform: turns.filter((part) => part !== "").join(" ") };
    }
  }
  return null;
}

async function main(): Promise<void> {
  const host: WidgetHost = await connect();
  host.autoResize();
  const t: KlipperStrings = strings(host.init.locale);
  const numbers = new Intl.NumberFormat(host.init.locale, { maximumFractionDigits: 0 });
  const decimal = new Intl.NumberFormat(host.init.locale, { maximumFractionDigits: 1 });
  const clock = new Intl.DateTimeFormat(host.init.locale, { hour: "numeric", minute: "2-digit" });
  const dayClock = new Intl.DateTimeFormat(host.init.locale, { weekday: "short", hour: "numeric", minute: "2-digit" });
  const root = document.getElementById("klipper");
  if (root === null) {
    return;
  }
  if (host.init.services.length === 0) {
    root.replaceChildren(element("p", "empty", t.noServices));
    root.setAttribute("aria-busy", "false");
    return;
  }
  const showWebcam = host.init.settings["showWebcam"] !== false;
  const liveWebcam = host.init.settings["liveWebcam"] !== false;
  const showStop = host.init.settings["showEmergencyStop"] === true;
  const showSensors = host.init.settings["showSensors"] !== false;
  const refreshMs = Math.max(5, Math.min(300, Number(host.init.settings["refreshSeconds"] ?? 10) || 10)) * 1000;
  const many = host.init.services.length > 1;
  const canChange = !host.init.readonly;
  const metadata = new Map<string, Promise<Metadata>>();
  const thumbnails = new Map<string, Promise<string | null>>();
  const cameras = new Map<string, { readonly at: number; readonly camera: Promise<Camera | null> }>();
  const snapshots = new Map<string, string>();
  /** Each printer's live webcam, kept across refreshes so its stream doesn't restart; dropped while the page is hidden. */
  const liveCameras = new Map<string, { readonly camera: string; readonly figure: HTMLElement; readonly image: HTMLImageElement; renew: ReturnType<typeof setTimeout> | undefined }>();
  /** Printers whose live webcam couldn't be had: they show snapshots instead. */
  const snapshotsOnly = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** While a second click is awaited, refreshes wait so the button isn't redrawn under the pointer. */
  let holdUntil = 0;

  const duration = (seconds: number): string => {
    const minutes = Math.max(0, Math.round(seconds / 60));
    const hours = Math.floor(minutes / 60);
    return hours > 0 ? `${numbers.format(hours)} h ${String(minutes % 60).padStart(2, "0")} min` : `${numbers.format(minutes)} min`;
  };

  const doneAt = (seconds: number): string => {
    const at = new Date(Date.now() + seconds * 1000);
    return (at.toDateString() === new Date().toDateString() ? clock : dayClock).format(at);
  };

  const fileMetadata = (serviceId: string, filename: string): Promise<Metadata> => {
    const key = `${serviceId}|${filename}`;
    let found = metadata.get(key);
    if (found === undefined) {
      found = host.call<Metadata>("metadata", serviceId, { query: { filename } }).catch((): Metadata => ({}));
      metadata.set(key, found);
    }
    return found;
  };

  const thumbnail = (serviceId: string, file: string): Promise<string | null> => {
    const key = `${serviceId}|${file}`;
    let found = thumbnails.get(key);
    if (found === undefined) {
      found = host.call<string>("thumbnail", serviceId, { path: { file } }).then((url) => (typeof url === "string" ? url : null), () => null);
      thumbnails.set(key, found);
    }
    return found;
  };

  const camera = (serviceId: string): Promise<Camera | null> => {
    const known = cameras.get(serviceId);
    if (known !== undefined && Date.now() - known.at < WEBCAMS_MS) {
      return known.camera;
    }
    const found = host.call<Webcams>("webcams", serviceId).then(cameraOf, () => null);
    cameras.set(serviceId, { at: Date.now(), camera: found });
    return found;
  };

  const cameraFigure = (found: Camera, image: HTMLImageElement): HTMLElement => {
    const figure = element("figure", "camera");
    image.alt = t.webcam(found.name);
    if (found.transform !== "") {
      image.style.transform = found.transform;
    }
    figure.append(image);
    if (many || found.name !== "") {
      figure.append(element("figcaption", undefined, t.webcam(found.name)));
    }
    return figure;
  };

  /**
   * The printer's webcam, live: Calomir relays its stream to an address that works for a while, so a new one is asked
   * for every 10 minutes and a few seconds after the stream stops. If none can be had, the printer shows snapshots.
   */
  const liveCamera = async (serviceId: string): Promise<HTMLElement | null> => {
    const found = await camera(serviceId);
    if (found === null) {
      return null;
    }
    const known = liveCameras.get(serviceId);
    if (known?.camera === found.id) {
      return known.figure;
    }
    if (known !== undefined) {
      clearTimeout(known.renew);
      known.image.removeAttribute("src");
    }
    const image = element("img");
    const entry: { readonly camera: string; readonly figure: HTMLElement; readonly image: HTMLImageElement; renew: ReturnType<typeof setTimeout> | undefined } = { camera: found.id, figure: cameraFigure(found, image), image, renew: undefined };
    const start = async (): Promise<void> => {
      clearTimeout(entry.renew);
      const url = await host.call<string>("webcam", serviceId, { path: { camera: found.id } }).then((answer) => (typeof answer === "string" ? answer : null), () => null);
      if (liveCameras.get(serviceId) !== entry) {
        return;
      }
      if (url === null) {
        liveCameras.delete(serviceId);
        snapshotsOnly.add(serviceId);
        void refresh();
        return;
      }
      image.src = url;
      entry.renew = setTimeout(() => void start(), LIVE_RENEW_MS);
    };
    image.addEventListener("error", () => {
      clearTimeout(entry.renew);
      entry.renew = setTimeout(() => void start(), LIVE_RETRY_MS);
    });
    liveCameras.set(serviceId, entry);
    void start();
    return entry.figure;
  };

  /** The latest snapshot, or the one before when this one failed (so a slow camera doesn't blink). */
  const snapshot = async (serviceId: string): Promise<{ readonly camera: Camera; readonly url: string } | null> => {
    const found = await camera(serviceId);
    if (found === null) {
      return null;
    }
    const url = await host.call<string>("snapshot", serviceId, { path: { camera: found.id } }).then((answer) => (typeof answer === "string" ? answer : null), () => null);
    if (url !== null) {
      snapshots.set(serviceId, url);
    }
    const shown = url ?? snapshots.get(serviceId) ?? null;
    return shown === null ? null : { camera: found, url: shown };
  };

  const button = (service: Service, box: HTMLElement, label: string, action: string, sure?: string): HTMLButtonElement => {
    const node = element("button", sure === undefined ? undefined : "danger", label);
    node.type = "button";
    let armed: ReturnType<typeof setTimeout> | undefined;
    node.addEventListener("click", () => {
      if (sure !== undefined && armed === undefined) {
        node.textContent = sure;
        node.classList.add("sure");
        holdUntil = Date.now() + ARM_MS;
        armed = setTimeout(() => {
          armed = undefined;
          node.textContent = label;
          node.classList.remove("sure");
        }, ARM_MS);
        return;
      }
      clearTimeout(armed);
      holdUntil = 0;
      node.disabled = true;
      void host.call(action, service.id).then(() => refresh(), (error: unknown) => {
        box.append(element("p", "problem", t.problem(service.name, message(error))));
        node.disabled = false;
      });
    });
    return node;
  };

  const temperature = (label: string, current: number | null, target: number | null): HTMLElement => {
    const box = element("div", target !== null && target > 0 ? "temp heating" : "temp");
    const value = element("span", "value", current === null ? "–" : `${numbers.format(current)}°`);
    if (target !== null && target > 0) {
      value.append(" ", element("span", "target", `/ ${numbers.format(target)}°`));
    }
    box.append(value, element("span", "label", label));
    return box;
  };

  const section = async (service: Service): Promise<HTMLElement> => {
    const box = element("section", "printer");
    box.setAttribute("aria-label", service.name);
    if (many) {
      box.append(element("h2", "name", service.name));
    }
    const webcam = !showWebcam ? Promise.resolve(null)
      : liveWebcam && !snapshotsOnly.has(service.id) ? liveCamera(service.id)
        : snapshot(service.id).then((shot) => {
          if (shot === null) {
            return null;
          }
          const image = element("img");
          image.src = shot.url;
          return cameraFigure(shot.camera, image);
        });
    const [answer, figure] = await Promise.all([
      host.call<Status>("status", service.id).then((status) => ({ status }), (error: unknown) => ({ error })),
      webcam,
    ]);
    const status = "status" in answer ? answer.status : null;
    const state: PrinterState = status === null ? "offline" : stateOf(status);
    const objects = status?.result?.status;
    const print = objects?.print_stats;

    const head = element("div", "status");
    const tone = state === "printing" ? "busy" : state === "paused" || state === "startup" ? "wait" : state === "error" || state === "shutdown" || state === "klipperError" || state === "offline" ? "bad" : "";
    head.append(element("span", `state ${tone}`.trim(), t.states[state]));
    box.append(head);
    if ("error" in answer) {
      box.append(element("p", "problem", t.problem(service.name, message(answer.error))));
    }
    const note = state === "shutdown" || state === "klipperError" || state === "startup" ? text(objects?.webhooks?.state_message) : text(print?.message) ?? text(objects?.display_status?.message);
    if (note !== null) {
      box.append(element("p", "message", note));
    }

    if (figure !== null) {
      box.append(figure);
    }

    const filename = text(print?.filename);
    if (filename !== null && SHOWS_JOB.includes(state)) {
      const meta = (await fileMetadata(service.id, filename)).result;
      const thumbFile = thumbnailPath(filename, meta?.thumbnails ?? []);
      const thumbUrl = thumbFile === null ? null : await thumbnail(service.id, thumbFile);
      const job = element("div", thumbUrl === null ? "job" : "job has-thumb");
      if (thumbUrl !== null) {
        const image = element("img", "thumb");
        image.src = thumbUrl;
        image.alt = t.preview;
        job.append(image);
      }
      const details = element("div", "details");
      details.append(element("span", "file", filename.replace(/^.*\//, "").replace(/\.gcode$/i, "")));
      const sliced = num(objects?.display_status?.progress) ?? 0;
      const progress = Math.min(1, Math.max(0, state === "complete" ? 1 : sliced > 0 ? sliced : num(objects?.virtual_sdcard?.progress) ?? 0));
      const facts = element("div", "facts");
      // Klipper resets the file position when a print is cancelled or fails, so progress means nothing then.
      if (state === "printing" || state === "paused" || state === "complete") {
        const bar = element("div", "bar");
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
        const fill = element("span");
        fill.style.width = `${String(progress * 100)}%`;
        bar.append(fill);
        details.append(bar);
        facts.append(element("span", undefined, `${numbers.format(Math.floor(progress * 100))}%`));
      }
      const elapsed = num(print?.print_duration) ?? 0;
      if (elapsed > 0) {
        facts.append(element("span", undefined, `${t.elapsed} ${duration(elapsed)}`));
      }
      if (state === "printing" || state === "paused") {
        const estimate = num(meta?.estimated_time);
        const left = estimate !== null && estimate > 0 ? Math.max(0, estimate - elapsed) : progress > 0.01 ? elapsed / progress - elapsed : null;
        if (left !== null) {
          facts.append(element("span", undefined, `${t.left} ${duration(left)} · ${t.done(doneAt(left))}`));
        }
      }
      const layer = num(print?.info?.current_layer);
      const layers = num(print?.info?.total_layer) ?? num(meta?.layer_count);
      if (layer !== null && layers !== null && layers > 0) {
        facts.append(element("span", undefined, t.layer(numbers.format(layer), numbers.format(layers))));
      }
      const filament = num(print?.filament_used) ?? 0;
      if (filament > 0) {
        facts.append(element("span", undefined, t.filament(decimal.format(filament / 1000))));
      }
      details.append(facts);
      job.append(details);
      box.append(job);
    }

    if (status !== null && state !== "klipperError" && state !== "shutdown" && state !== "startup") {
      const temps = element("div", "temps");
      temps.append(
        temperature(t.hotend, num(objects?.extruder?.temperature), num(objects?.extruder?.target)),
        temperature(t.bed, num(objects?.heater_bed?.temperature), num(objects?.heater_bed?.target)),
      );
      // Every other sensor Klipper reports (chamber, toolhead and main boards, host), read by name.
      const others = showSensors ? (objects?.heaters?.available_sensors ?? []).filter((name) => typeof name === "string" && !MAIN_SENSORS.has(name)) : [];
      if (others.length > 0) {
        const read = await host.call<Sensors>("sensors", service.id, { query: { objects: others } }).catch((): Sensors => ({}));
        for (const name of others) {
          const sensor = read.result?.status?.[name];
          if (sensor !== undefined) {
            temps.append(temperature(sensorLabel(name), num(sensor.temperature), num(sensor.target)));
          }
        }
      }
      box.append(temps);
    }

    if (canChange && status !== null) {
      const controls = element("div", "controls");
      if (state === "printing") {
        controls.append(button(service, box, t.pause, "pause"));
      }
      if (state === "paused") {
        controls.append(button(service, box, t.resume, "resume"));
      }
      if (state === "printing" || state === "paused") {
        controls.append(button(service, box, t.cancel, "cancel", t.cancelSure));
      }
      if (state === "shutdown" || state === "klipperError") {
        controls.append(button(service, box, t.firmwareRestart, "firmwareRestart"));
      }
      if (showStop && state !== "shutdown" && state !== "klipperError") {
        controls.append(button(service, box, t.emergencyStop, "emergencyStop", t.emergencyStopSure));
      }
      if (controls.childElementCount > 0) {
        box.append(controls);
      }
    }
    return box;
  };

  /** Redraws once at a time: a change arriving while one runs asks for another after it. */
  let running: Promise<void> | undefined;
  let again = false;
  const refresh = async (): Promise<void> => {
    if (running !== undefined) {
      again = true;
      return running;
    }
    running = draw().finally(() => {
      running = undefined;
      if (again) {
        again = false;
        void refresh();
      }
    });
    return running;
  };

  const draw = async (): Promise<void> => {
    clearTimeout(timer);
    if (Date.now() < holdUntil) {
      timer = setTimeout(() => void refresh(), holdUntil - Date.now() + 50);
      return;
    }
    const sections = await Promise.all(host.init.services.map(section));
    if (Date.now() < holdUntil) {
      timer = setTimeout(() => void refresh(), holdUntil - Date.now() + 50);
      return;
    }
    root.replaceChildren(...sections);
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
      // No stream while nobody can see it; a new one starts when the page shows again.
      liveCameras.forEach((live) => { clearTimeout(live.renew); live.image.removeAttribute("src"); });
      liveCameras.clear();
    }
  });
  await refresh();
  // Moonraker says when the printer's state changes: redraw then, rather than only every few seconds.
  for (const service of host.init.services) {
    void host.live("printer", service.id, () => { if (document.visibilityState === "visible") { void refresh(); } }).catch(() => undefined);
  }
}

void main();
