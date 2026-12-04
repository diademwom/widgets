/**
 * Purpose: The calendar's data: fetch episodes, movie and album releases and feed events for a date range, as entries.
 * Responsibilities: Ask each Sonarr service for episodes, each Radarr service for movies, each Lidarr service for
 *                   albums, and each calendar feed and Home Assistant calendar for events (through the Calomir SDK),
 *                   make one dated entry per episode, movie release, album and event in the range, and give each a
 *                   status (downloaded, missing, upcoming or unmonitored) for colour coding.
 * Public APIs: Entry, EntryStatus, loadEntries, startOfLocalDay, addDays
 * Dependencies: @diademwom/calomir-widget-sdk, ./strings
 * Notes: Data arrives already filtered by Calomir for the viewer's groups. A failing service only adds a problem line;
 *        the others still show.
 */
import type { WidgetHost, WidgetServiceInfo } from "@diademwom/calomir-widget-sdk";
import type { CalendarStrings } from "./strings.js";

/** "event": an entry from a calendar feed, which has no download status. */
export type EntryStatus = "downloaded" | "missing" | "upcoming" | "unmonitored" | "event";

export interface Entry {
  readonly key: string;
  readonly kind: "episode" | "movie" | "album" | "event";
  readonly date: Date;
  readonly allDay: boolean;
  readonly title: string;
  readonly detail: string;
  readonly source: string;
  readonly status: EntryStatus;
}

interface Episode {
  readonly id?: number;
  readonly seasonNumber?: number;
  readonly episodeNumber?: number;
  readonly title?: string;
  readonly airDateUtc?: string;
  readonly hasFile?: boolean;
  readonly monitored?: boolean;
  readonly series?: { readonly title?: string };
}

interface Movie {
  readonly id?: number;
  readonly title?: string;
  readonly year?: number;
  readonly inCinemas?: string;
  readonly digitalRelease?: string;
  readonly physicalRelease?: string;
  readonly hasFile?: boolean;
  readonly monitored?: boolean;
}

interface Album {
  readonly id?: number;
  readonly title?: string;
  readonly releaseDate?: string;
  readonly monitored?: boolean;
  readonly statistics?: { readonly percentOfTracks?: number };
  readonly artist?: { readonly artistName?: string };
}

interface FeedEvent {
  readonly uid?: string;
  readonly summary?: string;
  readonly start?: string;
  readonly allDay?: boolean;
  readonly location?: string | null;
}

/** A Home Assistant calendar event: a timed one has dateTime, an all-day one date ("2030-01-15"). */
interface HomeAssistantEvent {
  readonly uid?: string;
  readonly summary?: string;
  readonly start?: { readonly dateTime?: string; readonly date?: string };
  readonly location?: string | null;
}

/** "2030-01-15" as that day at local midnight. */
function localDay(date: string): Date {
  const [year = "0", month = "1", day = "1"] = date.split("-");
  return new Date(Number(year), Number(month) - 1, Number(day));
}

/** A release date is a calendar date: show it on that date wherever the viewer is. */
function calendarDay(at: number): Date {
  const day = new Date(at);
  return new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Calendar days later (or earlier), at local midnight; safe across daylight-saving changes. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function two(value: number | undefined): string {
  return String(value ?? 0).padStart(2, "0");
}

function statusOf(hasFile: boolean | undefined, monitored: boolean | undefined, outAt: number, now: number): EntryStatus {
  if (hasFile === true) {
    return "downloaded";
  }
  if (monitored === false) {
    return "unmonitored";
  }
  return outAt <= now ? "missing" : "upcoming";
}

/** Entries from `from` (inclusive) to `to` (exclusive), sorted by time, plus a line for each service that failed. */
/** Entries from `services` (the ones the viewer shows) between `from` and `to`; a failing service adds a problem line. */
export async function loadEntries(host: WidgetHost, services: readonly WidgetServiceInfo[], text: CalendarStrings, from: Date, to: Date): Promise<{ entries: Entry[]; problems: string[] }> {
  const query = { start: from.toISOString(), end: to.toISOString(), unmonitored: host.init.settings["includeUnmonitored"] === true };
  const now = Date.now();
  const entries: Entry[] = [];
  const problems: string[] = [];
  await Promise.all(services.map(async (service) => {
    try {
      if (service.kind === "sonarr") {
        for (const episode of await host.call<Episode[]>("episodes", service.id, { query })) {
          if (episode.airDateUtc === undefined) {
            continue;
          }
          const date = new Date(episode.airDateUtc);
          entries.push({
            key: `${service.id}:e:${String(episode.id)}`, kind: "episode", date, allDay: false, source: service.name,
            title: episode.series?.title ?? "", detail: `S${two(episode.seasonNumber)}E${two(episode.episodeNumber)} · ${episode.title ?? ""}`,
            status: statusOf(episode.hasFile, episode.monitored, date.getTime(), now),
          });
        }
      } else if (service.kind === "radarr") {
        for (const movie of await host.call<Movie[]>("movies", service.id, { query })) {
          const releases: [string | undefined, string][] = [[movie.inCinemas, text.cinema], [movie.digitalRelease, text.digital], [movie.physicalRelease, text.physical]];
          for (const [when, label] of releases) {
            const at = when === undefined ? Number.NaN : Date.parse(when);
            if (Number.isNaN(at) || at < from.getTime() || at >= to.getTime()) {
              continue;
            }
            entries.push({
              key: `${service.id}:m:${String(movie.id)}:${label}`, kind: "movie", date: calendarDay(at), allDay: true,
              source: service.name, title: movie.year === undefined ? movie.title ?? "" : `${movie.title ?? ""} (${String(movie.year)})`, detail: label,
              status: statusOf(movie.hasFile, movie.monitored, at, now),
            });
          }
        }
      } else if (service.kind === "ics") {
        for (const event of await host.call<FeedEvent[]>("events", service.id, { query: { start: query.start, end: query.end } })) {
          if (event.start === undefined) {
            continue;
          }
          entries.push({
            key: `${service.id}:i:${event.uid ?? event.start}`, kind: "event", date: event.allDay === true ? localDay(event.start) : new Date(event.start),
            allDay: event.allDay === true, source: service.name, title: event.summary ?? "", detail: event.location ?? service.name, status: "event",
          });
        }
      } else if (service.kind === "homeassistant") {
        for (const event of await host.call<HomeAssistantEvent[]>("haEvents", service.id, { query: { start: query.start, end: query.end } })) {
          const allDay = event.start?.dateTime === undefined;
          const start = event.start?.dateTime ?? event.start?.date;
          if (start === undefined) {
            continue;
          }
          entries.push({
            key: `${service.id}:h:${event.uid ?? start}:${start}`, kind: "event", date: allDay ? localDay(start) : new Date(start),
            allDay, source: service.name, title: event.summary ?? "", detail: event.location ?? service.name, status: "event",
          });
        }
      } else if (service.kind === "lidarr") {
        for (const album of await host.call<Album[]>("albums", service.id, { query })) {
          const at = album.releaseDate === undefined ? Number.NaN : Date.parse(album.releaseDate);
          if (Number.isNaN(at) || at < from.getTime() || at >= to.getTime()) {
            continue;
          }
          entries.push({
            key: `${service.id}:a:${String(album.id)}`, kind: "album", date: calendarDay(at), allDay: true, source: service.name,
            title: album.artist?.artistName === undefined ? album.title ?? "" : `${album.artist.artistName} – ${album.title ?? ""}`, detail: text.album,
            status: statusOf((album.statistics?.percentOfTracks ?? 0) >= 100, album.monitored, at, now),
          });
        }
      }
    } catch (error: unknown) {
      problems.push(text.problem(service.name, error instanceof Error ? error.message : "?"));
    }
  }));
  entries.sort((a, b) => a.date.getTime() - b.date.getTime() || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
  return { entries, problems };
}
