/**
 * Purpose: The media-stats widget's text in each language it speaks.
 * Public APIs: strings, StatsStrings
 * Dependencies: none
 */
export interface StatsStrings {
  readonly noServices: string;
  readonly nothing: string;
  readonly topMovies: string;
  readonly topShows: string;
  readonly topMusic: string;
  readonly topPeople: string;
  readonly topPlatforms: string;
  readonly lastWatched: string;
  readonly libraries: string;
  readonly plays: (count: number) => string;
  readonly items: (count: string) => string;
  readonly showsEpisodes: (shows: string, episodes: string) => string;
  readonly artistsTracks: (artists: string, tracks: string) => string;
  readonly counts: Readonly<Record<"MovieCount" | "SeriesCount" | "EpisodeCount" | "AlbumCount" | "SongCount" | "BookCount", string>>;
  readonly problem: (server: string, message: string) => string;
  /** Tracearr: the music, people, apps and last-watched lists were counted from only the newest `count` plays. */
  readonly partial: (count: string) => string;
}

const EN: StatsStrings = {
  noServices: "No services are set up for this widget.",
  nothing: "Nothing has been watched in this time.",
  topMovies: "Most watched movies",
  topShows: "Most watched shows",
  topMusic: "Most played music",
  topPeople: "Who watched most",
  topPlatforms: "Most used apps",
  lastWatched: "Last watched",
  libraries: "Libraries",
  plays: (count) => (count === 1 ? "1 play" : `${String(count)} plays`),
  items: (count) => count,
  showsEpisodes: (shows, episodes) => `${shows} shows · ${episodes} episodes`,
  artistsTracks: (artists, tracks) => `${artists} artists · ${tracks} tracks`,
  counts: { MovieCount: "Movies", SeriesCount: "Shows", EpisodeCount: "Episodes", AlbumCount: "Albums", SongCount: "Songs", BookCount: "Books" },
  problem: (server, message) => `${server}: ${message}`,
  partial: (count) => `Music, people and apps are counted from the latest ${count} plays.`,
};

const DE: StatsStrings = {
  noServices: "Für dieses Widget sind keine Dienste eingerichtet.",
  nothing: "In dieser Zeit wurde nichts angesehen.",
  topMovies: "Meistgesehene Filme",
  topShows: "Meistgesehene Serien",
  topMusic: "Meistgehörte Musik",
  topPeople: "Wer am meisten gesehen hat",
  topPlatforms: "Meistgenutzte Apps",
  lastWatched: "Zuletzt gesehen",
  libraries: "Mediatheken",
  plays: (count) => (count === 1 ? "1 Wiedergabe" : `${String(count)} Wiedergaben`),
  items: (count) => count,
  showsEpisodes: (shows, episodes) => `${shows} Serien · ${episodes} Folgen`,
  artistsTracks: (artists, tracks) => `${artists} Interpreten · ${tracks} Titel`,
  counts: { MovieCount: "Filme", SeriesCount: "Serien", EpisodeCount: "Folgen", AlbumCount: "Alben", SongCount: "Titel", BookCount: "Bücher" },
  problem: (server, message) => `${server}: ${message}`,
  partial: (count) => `Musik, Personen und Apps sind aus den letzten ${count} Wiedergaben gezählt.`,
};

export function strings(locale: string): StatsStrings {
  return /^de\b/i.test(locale) ? DE : EN;
}
