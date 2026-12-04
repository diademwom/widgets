/**
 * Purpose: The widget's text in each language it speaks.
 * Public APIs: strings, NowPlayingStrings
 * Dependencies: none
 */
export interface NowPlayingStrings {
  readonly nothing: string;
  readonly noServices: string;
  readonly playing: string;
  readonly paused: string;
  readonly transcoding: string;
  readonly episode: (season: number | null, episode: number | null) => string;
  readonly problem: (server: string, message: string) => string;
  readonly progress: (position: string, duration: string) => string;
}

const EN: NowPlayingStrings = {
  nothing: "Nothing is playing.",
  noServices: "No servers are set up for this widget.",
  playing: "Playing",
  paused: "Paused",
  transcoding: "Transcoding",
  episode: (season, episode) => `S${String(season ?? 0).padStart(2, "0")}E${String(episode ?? 0).padStart(2, "0")}`,
  problem: (server, message) => `${server}: ${message}`,
  progress: (position, duration) => `${position} of ${duration}`,
};

const DE: NowPlayingStrings = {
  nothing: "Gerade läuft nichts.",
  noServices: "Für dieses Widget sind keine Server eingerichtet.",
  playing: "Läuft",
  paused: "Pausiert",
  transcoding: "Wird umgewandelt",
  episode: (season, episode) => `S${String(season ?? 0).padStart(2, "0")}E${String(episode ?? 0).padStart(2, "0")}`,
  problem: (server, message) => `${server}: ${message}`,
  progress: (position, duration) => `${position} von ${duration}`,
};

export function strings(locale: string): NowPlayingStrings {
  return /^de\b/i.test(locale) ? DE : EN;
}
