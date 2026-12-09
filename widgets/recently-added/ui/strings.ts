/**
 * Purpose: The recently-added widget's text in each language it speaks.
 * Public APIs: strings, RecentStrings
 * Dependencies: none
 */
export interface RecentStrings {
  readonly nothing: string;
  readonly noServices: string;
  readonly season: (number: number | null) => string;
  readonly episode: (season: number | null, episode: number | null) => string;
  readonly series: (name: string, number: number | null) => string;
  readonly problem: (server: string, message: string) => string;
  /** A row's title with several servers: the library and its server. */
  readonly libraryOn: (library: string, server: string) => string;
  /** The single row's name, for screen readers. */
  readonly recent: string;
  readonly back: string;
  readonly forward: string;
}

const EN: RecentStrings = {
  nothing: "Nothing new yet.",
  noServices: "No servers are set up for this widget.",
  season: (number) => (number === null ? "Season" : `Season ${String(number)}`),
  episode: (season, episode) => `S${String(season ?? 0).padStart(2, "0")}E${String(episode ?? 0).padStart(2, "0")}`,
  series: (name, number) => (number === null ? name : `${name} #${String(number)}`),
  problem: (server, message) => `${server}: ${message}`,
  libraryOn: (library, server) => `${library} · ${server}`,
  recent: "Recently added",
  back: "Newer",
  forward: "Older",
};

const DE: RecentStrings = {
  nothing: "Noch nichts Neues.",
  noServices: "Für dieses Widget sind keine Server eingerichtet.",
  season: (number) => (number === null ? "Staffel" : `Staffel ${String(number)}`),
  episode: (season, episode) => `S${String(season ?? 0).padStart(2, "0")}E${String(episode ?? 0).padStart(2, "0")}`,
  series: (name, number) => (number === null ? name : `${name} Nr. ${String(number)}`),
  problem: (server, message) => `${server}: ${message}`,
  libraryOn: (library, server) => `${library} · ${server}`,
  recent: "Neu hinzugefügt",
  back: "Neuere",
  forward: "Ältere",
};

export function strings(locale: string): RecentStrings {
  return /^de\b/i.test(locale) ? DE : EN;
}
