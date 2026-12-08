/**
 * Purpose: Loads the queue from each configured download client into one shape, and pauses or resumes items.
 * Public APIs: Download, DownloadState, loadDownloads, setPaused
 * Dependencies: @diademwom/calomir-widget-sdk
 * Notes: Calomir keeps only the fields the manifest declares and filters items per group, so every field may be
 *        missing and some items never arrive. A failing client adds a problem line; the others still show. Pausing
 *        "all" sends the ids this viewer can see, never a client-wide "all", so a group never touches items hidden
 *        from it. qBittorrent 5 renamed pause and resume to stop and start: the new names are tried first.
 */
import { CallFailed, type WidgetHost } from "@diademwom/calomir-widget-sdk";

export type DownloadState = "downloading" | "seeding" | "paused" | "queued" | "checking" | "finished" | "error";

export interface Download {
  readonly key: string;
  readonly server: string;
  readonly serviceId: string;
  readonly kind: string;
  /** The client's own id: a torrent hash, SABnzbd's nzo_id or NZBGet's NZBID. */
  readonly id: string | number;
  readonly name: string;
  /** 0 to 1, or null when unknown. */
  readonly progress: number | null;
  readonly state: DownloadState;
  /** Bytes per second. */
  readonly down: number | null;
  readonly up: number | null;
  readonly etaSeconds: number | null;
  readonly sizeBytes: number | null;
  readonly category: string | null;
}

export interface DownloadsResult {
  readonly downloads: Download[];
  readonly problems: { readonly server: string; readonly message: string }[];
  /** Total download speed per client where the client says it (SABnzbd, NZBGet). */
  readonly speeds: number[];
}

const MB = 1024 * 1024;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function num(value: unknown): number | null {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

/** A time left in seconds, or null for "unknown" (clients use 8640000, -1 or 0 for that). */
function eta(value: unknown): number | null {
  const seconds = num(value);
  return seconds === null || seconds <= 0 || seconds >= 8_640_000 ? null : seconds;
}

/** SABnzbd's time left: "0:12:34", or "1:02:03:04" with days first. */
function clockSeconds(value: unknown): number | null {
  const parts = typeof value === "string" ? value.split(":").map(Number) : [];
  if (parts.length < 2 || parts.length > 4 || parts.some((part) => !Number.isFinite(part) || part < 0)) {
    return null;
  }
  const days = parts.length === 4 ? parts[0] ?? 0 : 0;
  const seconds = days * 86_400 + parts.slice(parts.length === 4 ? 1 : 0).reduce((total, part) => total * 60 + part, 0);
  return seconds > 0 ? seconds : null;
}

interface QbitTorrent { readonly hash?: string; readonly name?: string; readonly progress?: number; readonly state?: string; readonly dlspeed?: number; readonly upspeed?: number; readonly eta?: number; readonly size?: number; readonly category?: string }

function qbitState(state: string | undefined, progress: number | null): DownloadState {
  const value = state ?? "";
  if (/^(paused|stopped)/.test(value)) {
    return progress !== null && progress >= 1 ? "finished" : "paused";
  }
  if (/UP$/.test(value) || value === "uploading") {
    return "seeding";
  }
  if (value === "queuedDL") {
    return "queued";
  }
  if (value.startsWith("checking") || value === "moving" || value === "checkingResumeData") {
    return "checking";
  }
  if (value === "error" || value === "missingFiles") {
    return "error";
  }
  return "downloading";
}

interface TransmissionTorrent { readonly hashString?: string; readonly name?: string; readonly percentDone?: number; readonly status?: number; readonly rateDownload?: number; readonly rateUpload?: number; readonly eta?: number; readonly totalSize?: number; readonly labels?: string[]; readonly error?: number }

function transmissionState(torrent: TransmissionTorrent): DownloadState {
  if ((torrent.error ?? 0) !== 0) {
    return "error";
  }
  switch (torrent.status) {
    case 0: return (torrent.percentDone ?? 0) >= 1 ? "finished" : "paused";
    case 1: case 3: return "queued";
    case 2: return "checking";
    case 5: case 6: return "seeding";
    default: return "downloading";
  }
}

interface DelugeTorrent { readonly name?: string; readonly progress?: number; readonly state?: string; readonly download_payload_rate?: number; readonly upload_payload_rate?: number; readonly eta?: number; readonly total_size?: number; readonly label?: string }

function delugeState(torrent: DelugeTorrent): DownloadState {
  switch (torrent.state) {
    case "Seeding": return "seeding";
    case "Paused": return (torrent.progress ?? 0) >= 100 ? "finished" : "paused";
    case "Queued": return "queued";
    case "Checking": case "Moving": case "Allocating": return "checking";
    case "Error": return "error";
    default: return "downloading";
  }
}

interface SabSlot { readonly nzo_id?: string; readonly filename?: string; readonly percentage?: string; readonly status?: string; readonly mb?: string; readonly mbleft?: string; readonly timeleft?: string; readonly cat?: string }

function sabState(status: string | undefined): DownloadState {
  switch (status) {
    case "Paused": return "paused";
    case "Queued": return "queued";
    case "Downloading": case "Fetching": case "Grabbing": return "downloading";
    case "Failed": return "error";
    default: return "checking";
  }
}

interface NzbGroup { readonly NZBID?: number; readonly NZBName?: string; readonly FileSizeMB?: number; readonly RemainingSizeMB?: number; readonly Status?: string; readonly Category?: string }

function nzbgetState(status: string | undefined): DownloadState {
  switch (status) {
    case "PAUSED": return "paused";
    case "QUEUED": return "queued";
    case "DOWNLOADING": case "FETCHING": return "downloading";
    default: return "checking";
  }
}

/** One client's queue. */
async function loadOne(host: WidgetHost, service: { readonly id: string; readonly name: string; readonly kind: string }): Promise<{ readonly downloads: Download[]; readonly speed?: number }> {
  const base = { server: service.name, serviceId: service.id, kind: service.kind };
  switch (service.kind) {
    case "qbittorrent": {
      const list = await host.call<QbitTorrent[]>("qbitTorrents", service.id);
      return { downloads: (Array.isArray(list) ? list : []).flatMap((torrent) => {
        const progress = num(torrent.progress);
        return torrent.hash === undefined ? [] : [{ ...base, key: `${service.id}:${torrent.hash}`, id: torrent.hash, name: text(torrent.name) ?? torrent.hash, progress, state: qbitState(torrent.state, progress),
          down: num(torrent.dlspeed), up: num(torrent.upspeed), etaSeconds: eta(torrent.eta), sizeBytes: num(torrent.size), category: text(torrent.category) }];
      }) };
    }
    case "transmission": {
      const answer = await host.call<{ arguments?: { torrents?: TransmissionTorrent[] } }>("trTorrents", service.id);
      return { downloads: (answer.arguments?.torrents ?? []).flatMap((torrent) => (torrent.hashString === undefined ? [] : [{
        ...base, key: `${service.id}:${torrent.hashString}`, id: torrent.hashString, name: text(torrent.name) ?? torrent.hashString, progress: num(torrent.percentDone), state: transmissionState(torrent),
        down: num(torrent.rateDownload), up: num(torrent.rateUpload), etaSeconds: eta(torrent.eta), sizeBytes: num(torrent.totalSize), category: text(torrent.labels?.[0]),
      }])) };
    }
    case "deluge": {
      const answer = await host.call<{ result?: { torrents?: Record<string, DelugeTorrent> }; error?: { message?: string } | null }>("dlTorrents", service.id);
      if (answer.error?.message !== undefined) {
        throw new Error(answer.error.message);
      }
      return { downloads: Object.entries(answer.result?.torrents ?? {}).map(([hash, torrent]) => {
        const percent = num(torrent.progress);
        return { ...base, key: `${service.id}:${hash}`, id: hash, name: text(torrent.name) ?? hash, progress: percent === null ? null : percent / 100, state: delugeState(torrent),
          down: num(torrent.download_payload_rate), up: num(torrent.upload_payload_rate), etaSeconds: eta(torrent.eta), sizeBytes: num(torrent.total_size), category: text(torrent.label) };
      }) };
    }
    case "sabnzbd": {
      const answer = await host.call<{ queue?: { slots?: SabSlot[]; kbpersec?: string } }>("sabQueue", service.id);
      const speed = num(answer.queue?.kbpersec);
      return { ...(speed === null ? {} : { speed: speed * 1024 }), downloads: (answer.queue?.slots ?? []).flatMap((slot) => {
        const percent = num(slot.percentage);
        const mb = num(slot.mb);
        return slot.nzo_id === undefined ? [] : [{ ...base, key: `${service.id}:${slot.nzo_id}`, id: slot.nzo_id, name: text(slot.filename) ?? slot.nzo_id, progress: percent === null ? null : percent / 100,
          state: sabState(slot.status), down: null, up: null, etaSeconds: clockSeconds(slot.timeleft), sizeBytes: mb === null ? null : mb * MB, category: slot.cat === "*" ? null : text(slot.cat) }];
      }) };
    }
    case "nzbget": {
      const [groups, status] = await Promise.all([
        host.call<{ result?: NzbGroup[] }>("ngGroups", service.id),
        host.call<{ result?: { DownloadRate?: number } }>("ngStatus", service.id).catch((): { result?: { DownloadRate?: number } } => ({})),
      ]);
      const speed = num(status.result?.DownloadRate);
      return { ...(speed === null ? {} : { speed }), downloads: (groups.result ?? []).flatMap((group) => {
        const size = num(group.FileSizeMB);
        const left = num(group.RemainingSizeMB);
        return group.NZBID === undefined ? [] : [{ ...base, key: `${service.id}:${String(group.NZBID)}`, id: group.NZBID, name: text(group.NZBName) ?? String(group.NZBID),
          progress: size !== null && left !== null && size > 0 ? 1 - left / size : null, state: nzbgetState(group.Status), down: null, up: null, etaSeconds: null,
          sizeBytes: size === null ? null : size * MB, category: text(group.Category) }];
      }) };
    }
    default:
      return { downloads: [] };
  }
}

/** Asks every configured client at once; downloads come back in client order. */
export async function loadDownloads(host: WidgetHost): Promise<DownloadsResult> {
  const results = await Promise.all(host.init.services.map(async (service) => {
    try {
      return await loadOne(host, service);
    } catch (error: unknown) {
      return { downloads: [], problem: { server: service.name, message: error instanceof CallFailed || error instanceof Error ? error.message : String(error) } };
    }
  }));
  return {
    downloads: results.flatMap((result) => result.downloads),
    problems: results.flatMap((result) => ("problem" in result ? [result.problem] : [])),
    speeds: results.flatMap((result) => ("speed" in result && typeof result.speed === "number" ? [result.speed] : [])),
  };
}

/** Pauses (or resumes) these downloads of one client. */
export async function setPaused(host: WidgetHost, kind: string, serviceId: string, ids: readonly (string | number)[], paused: boolean): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const list = [...ids];
  switch (kind) {
    case "qbittorrent":
      try {
        await host.call(paused ? "qbitStop" : "qbitStart", serviceId, { body: { hashes: list } });
      } catch (error: unknown) {
        // qBittorrent before 5.0 calls these pause and resume.
        if (!(error instanceof CallFailed) || !/\b404\b/.test(error.message)) {
          throw error;
        }
        await host.call(paused ? "qbitPause" : "qbitResume", serviceId, { body: { hashes: list } });
      }
      return;
    case "transmission":
      await host.call(paused ? "trStop" : "trStart", serviceId, { body: { ids: list } });
      return;
    case "deluge": {
      const answer = await host.call<{ error?: { message?: string } | null }>(paused ? "dlPause" : "dlResume", serviceId, { body: { hashes: list } });
      if (answer.error?.message !== undefined) {
        throw new Error(answer.error.message);
      }
      return;
    }
    case "sabnzbd":
      await host.call(paused ? "sabPause" : "sabResume", serviceId, { query: { value: list } });
      return;
    case "nzbget":
      await host.call(paused ? "ngPause" : "ngResume", serviceId, { body: { ids: list } });
      return;
    default:
      return;
  }
}
