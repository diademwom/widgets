/**
 * Purpose: The downloads widget's text in each language it speaks.
 * Public APIs: strings, DownloadsStrings
 * Dependencies: ./clients (DownloadState)
 */
import type { DownloadState } from "./clients.js";

export interface DownloadsStrings {
  readonly nothing: string;
  readonly noServices: string;
  readonly states: Readonly<Record<DownloadState, string>>;
  readonly pause: (name: string) => string;
  readonly resume: (name: string) => string;
  readonly pauseAll: string;
  readonly resumeAll: string;
  readonly left: (time: string) => string;
  readonly totals: (down: string, up: string | null) => string;
  readonly problem: (server: string, message: string) => string;
  readonly hidden: (count: number) => string;
}

const EN: DownloadsStrings = {
  nothing: "Nothing is downloading.",
  noServices: "No download clients are set up for this widget.",
  states: { downloading: "Downloading", seeding: "Seeding", paused: "Paused", queued: "Queued", checking: "Checking", finished: "Finished", error: "Error" },
  pause: (name) => `Pause ${name}`,
  resume: (name) => `Resume ${name}`,
  pauseAll: "Pause all",
  resumeAll: "Resume all",
  left: (time) => `${time} left`,
  totals: (down, up) => (up === null ? `↓ ${down}` : `↓ ${down} · ↑ ${up}`),
  problem: (server, message) => `${server}: ${message}`,
  hidden: (count) => (count === 1 ? "1 finished download hidden." : `${String(count)} finished downloads hidden.`),
};

const DE: DownloadsStrings = {
  nothing: "Gerade wird nichts heruntergeladen.",
  noServices: "Für dieses Widget sind keine Download-Programme eingerichtet.",
  states: { downloading: "Lädt", seeding: "Teilt", paused: "Pausiert", queued: "Wartet", checking: "Prüft", finished: "Fertig", error: "Fehler" },
  pause: (name) => `${name} pausieren`,
  resume: (name) => `${name} fortsetzen`,
  pauseAll: "Alle pausieren",
  resumeAll: "Alle fortsetzen",
  left: (time) => `noch ${time}`,
  totals: (down, up) => (up === null ? `↓ ${down}` : `↓ ${down} · ↑ ${up}`),
  problem: (server, message) => `${server}: ${message}`,
  hidden: (count) => (count === 1 ? "1 fertiger Download ausgeblendet." : `${String(count)} fertige Downloads ausgeblendet.`),
};

export function strings(locale: string): DownloadsStrings {
  return /^de\b/i.test(locale) ? DE : EN;
}
