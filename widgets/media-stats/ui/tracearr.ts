/**
 * Purpose: Reads one Tracearr's stats for the media-stats widget.
 * Responsibilities: Top movies and shows from Tracearr's top-media (exact over the whole window); top music, who watched
 *                   most, most used apps and last watched counted from its play history over the window (the newest
 *                   MAX_PAGES × 100 plays at most); posters for the top movies and shows from those plays; library
 *                   totals added up from its per-library rollups.
 * Public APIs: tracearrStats, Line, Art, LastLine, TracearrStats
 * Dependencies: @diademwom/calomir-widget-sdk, ./strings
 * Notes: Tracearr's public API (v2, Bearer key) has no top-users, top-platforms or top-music lists, so those come from
 *        history. People in history rows arrive already renamed by Calomir's people view, with made-up names (and ids)
 *        that are consistent within one answer only, so counts from several pages may split one person into several
 *        made-up people for anonymous viewers; names are compared per page and merged by name across pages.
 */
import type { WidgetHost } from "@diademwom/calomir-widget-sdk";
import type { StatsStrings } from "./strings.js";

/** How to fetch a poster: one of the manifest's image actions and its query. */
export interface Art { readonly action: string; readonly query: Readonly<Record<string, string>> }

export interface Line {
  readonly label: string;
  readonly sub?: string | null;
  readonly count: string;
  /** The poster, when the list shows posters (null: no poster for this row). */
  readonly art?: Art | null;
}

/** A last-watched row: `at` is when it started, in seconds since 1970 (null when unknown). */
export interface LastLine { readonly label: string; readonly sub: string | null; readonly at: number | null }

export interface TracearrStats {
  readonly movies: readonly Line[];
  readonly shows: readonly Line[];
  readonly music: readonly Line[];
  readonly people: readonly Line[];
  readonly platforms: readonly Line[];
  readonly last: readonly LastLine[];
  readonly counts: Partial<Record<keyof StatsStrings["counts"], number>>;
  /** How many plays the history lists were counted from, when that wasn't every play in the window; else null. */
  readonly partial: number | null;
}

interface TopRow { readonly media_id?: string; readonly title?: string; readonly year?: number | null; readonly plays?: number }
interface Play {
  readonly media_type?: string; readonly media_title?: string; readonly show_title?: string | null; readonly artist_name?: string | null;
  readonly media_id?: string | null; readonly show_media_id?: string | null; readonly server_id?: string; readonly thumb_path?: string | null;
  readonly started_at?: string; readonly platform?: string | null; readonly product?: string | null;
  readonly user?: { readonly id?: string; readonly username?: string | null };
}
interface Page<T> { readonly data?: readonly T[]; readonly meta?: { readonly nextCursor?: string | null } }
interface LibraryRow { readonly movie_count?: number; readonly show_count?: number; readonly episode_count?: number; readonly track_count?: number }

/** History pages read per refresh (100 plays each). */
const MAX_PAGES = 10;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Counts plays per key, keeping the first label seen, and returns the top `rows`. */
function tally(plays: readonly Play[], keyOf: (play: Play) => string | null, rows: number, t: StatsStrings): Line[] {
  const counts = new Map<string, number>();
  for (const play of plays) {
    const key = keyOf(play);
    if (key !== null) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, rows)
    .map(([label, count]) => ({ label, count: t.plays(count) }));
}

async function history(host: WidgetHost, serviceId: string, since: string): Promise<{ plays: Play[]; complete: boolean }> {
  const plays: Play[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query: Record<string, string> = cursor === null ? { since } : { since, cursor };
    const answer: Page<Play> = await host.call<Page<Play>>("trHistory", serviceId, { query });
    plays.push(...(answer.data ?? []));
    cursor = text(answer.meta?.nextCursor);
    if (cursor === null) {
      return { plays, complete: true };
    }
  }
  return { plays, complete: false };
}

export async function tracearrStats(host: WidgetHost, serviceId: string, days: number, rows: number, t: StatsStrings): Promise<TracearrStats> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const window = Math.min(Math.max(Math.round(days), 1), 365);
  const [movies, shows, played, libraries] = await Promise.all([
    host.call<Page<TopRow>>("trTopMedia", serviceId, { query: { media_type: "movie", days: window } }),
    host.call<Page<TopRow>>("trTopMedia", serviceId, { query: { media_type: "show", days: window } }),
    history(host, serviceId, since),
    host.call<Page<LibraryRow>>("trLibraries", serviceId).catch((): Page<LibraryRow> => ({})),
  ]);
  const plays = played.plays;

  // Posters: a play of the movie (or an episode of the show) in the window carries its server and image path.
  const art = new Map<string, Art>();
  for (const play of plays) {
    const id = play.media_type === "episode" ? text(play.show_media_id) : text(play.media_id);
    const server = text(play.server_id);
    const path = text(play.thumb_path);
    if (id !== null && server !== null && path !== null && !art.has(id)) {
      art.set(id, { action: "trPoster", query: { server, url: path } });
    }
  }
  const top = (answer: Page<TopRow>, withYear: boolean): Line[] => (answer.data ?? []).slice(0, rows).map((row) => ({
    label: text(row.title) ?? "?",
    sub: withYear && typeof row.year === "number" ? String(row.year) : null,
    count: t.plays(typeof row.plays === "number" ? row.plays : 0),
    art: art.get(text(row.media_id) ?? "") ?? null,
  }));

  const newest = [...plays].sort((a, b) => Date.parse(b.started_at ?? "") - Date.parse(a.started_at ?? ""));
  const last: LastLine[] = newest.slice(0, rows).map((play) => {
    const started = Date.parse(play.started_at ?? "");
    return {
      label: (play.media_type === "episode" ? text(play.show_title) : null) ?? text(play.media_title) ?? "?",
      sub: text(play.user?.username),
      at: Number.isFinite(started) ? started / 1000 : null,
    };
  });

  const counts = { MovieCount: 0, SeriesCount: 0, EpisodeCount: 0, SongCount: 0 };
  for (const library of libraries.data ?? []) {
    counts.MovieCount += library.movie_count ?? 0;
    counts.SeriesCount += library.show_count ?? 0;
    counts.EpisodeCount += library.episode_count ?? 0;
    counts.SongCount += library.track_count ?? 0;
  }

  return {
    movies: top(movies, true),
    shows: top(shows, false),
    music: tally(plays.filter((play) => play.media_type === "track"), (play) => text(play.artist_name) ?? text(play.media_title), rows, t),
    people: tally(plays, (play) => text(play.user?.username), rows, t),
    platforms: tally(plays, (play) => text(play.platform) ?? text(play.product), rows, t),
    last,
    counts,
    partial: played.complete ? null : plays.length,
  };
}
