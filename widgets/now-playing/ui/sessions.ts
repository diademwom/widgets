/**
 * Purpose: Loads what's playing from each configured server and turns Jellyfin's and Plex's answers into one shape.
 * Public APIs: Playing, loadPlaying
 * Dependencies: @diademwom/calomir-widget-sdk
 * Notes: Calomir keeps only the fields the manifest declares, so every field here may be missing. A failing server
 *        adds a problem line; the others still show. Jellyfin counts time in ticks (10,000 per millisecond), Plex in ms.
 */
import { CallFailed, type WidgetHost } from "@diademwom/calomir-widget-sdk";

export type MediaKind = "episode" | "movie" | "track" | "other";

export interface Playing {
  readonly key: string;
  readonly server: string;
  readonly kind: MediaKind;
  readonly title: string;
  /** Series, or artist and album. */
  readonly context: string | null;
  readonly season: number | null;
  readonly episode: number | null;
  readonly year: number | null;
  readonly positionMs: number | null;
  readonly durationMs: number | null;
  readonly paused: boolean;
  readonly transcoding: boolean;
  readonly user: string | null;
  readonly device: string | null;
  /** The poster to show: the series' for an episode, the album's for a track, else the item's own. */
  readonly art: { readonly action: "jellyfinArt" | "plexArt"; readonly service: string; readonly item: string; readonly version?: string } | null;
}

export interface PlayingResult {
  readonly playing: Playing[];
  readonly problems: { readonly server: string; readonly message: string }[];
}

interface JellyfinSession {
  readonly Id?: string;
  readonly UserName?: string;
  readonly Client?: string;
  readonly DeviceName?: string;
  readonly NowPlayingItem?: {
    readonly Name?: string;
    readonly Type?: string;
    readonly SeriesName?: string;
    readonly ParentIndexNumber?: number;
    readonly IndexNumber?: number;
    readonly ProductionYear?: number;
    readonly Album?: string;
    readonly AlbumArtist?: string;
    readonly Artists?: string[];
    readonly RunTimeTicks?: number;
    readonly Id?: string;
    readonly SeriesId?: string;
    readonly AlbumId?: string;
  };
  readonly PlayState?: { readonly PositionTicks?: number; readonly IsPaused?: boolean; readonly PlayMethod?: string };
}

interface PlexSession {
  readonly sessionKey?: string;
  /** Poster paths, as Plex gives them: "/library/metadata/<id>/thumb/<version>". */
  readonly thumb?: string;
  readonly parentThumb?: string;
  readonly grandparentThumb?: string;
  readonly type?: string;
  readonly title?: string;
  readonly grandparentTitle?: string;
  readonly parentTitle?: string;
  readonly parentIndex?: number;
  readonly index?: number;
  readonly year?: number;
  readonly duration?: number;
  readonly viewOffset?: number;
  readonly User?: { readonly title?: string };
  readonly Player?: { readonly title?: string; readonly product?: string; readonly state?: string };
  readonly TranscodeSession?: { readonly videoDecision?: string };
}

const TICKS_PER_MS = 10_000;

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function device(name: string | null, app: string | null): string | null {
  return name !== null && app !== null ? `${name} (${app})` : name ?? app;
}

function joined(...parts: (string | null)[]): string | null {
  const kept = parts.filter((part): part is string => part !== null);
  return kept.length === 0 ? null : kept.join(" — ");
}

/** An id Calomir's image action accepts (letters, digits, "-" and "_"), or null. */
function artId(...candidates: (string | undefined)[]): string | null {
  return candidates.find((candidate): candidate is string => typeof candidate === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(candidate)) ?? null;
}

function fromJellyfin(server: string, serviceId: string, session: JellyfinSession): Playing | null {
  const item = session.NowPlayingItem;
  if (item === undefined) {
    return null;
  }
  const kind: MediaKind = item.Type === "Episode" ? "episode" : item.Type === "Movie" ? "movie" : item.Type === "Audio" ? "track" : "other";
  const ticks = num(item.RunTimeTicks);
  const position = num(session.PlayState?.PositionTicks);
  const artist = text(item.AlbumArtist) ?? text(item.Artists?.[0]);
  return {
    key: `${server}:${session.Id ?? ""}`,
    server,
    kind,
    title: text(item.Name) ?? "?",
    context: kind === "episode" ? text(item.SeriesName) : kind === "track" ? joined(artist, text(item.Album)) : null,
    season: num(item.ParentIndexNumber),
    episode: num(item.IndexNumber),
    year: kind === "movie" ? num(item.ProductionYear) : null,
    positionMs: position === null ? null : position / TICKS_PER_MS,
    durationMs: ticks === null ? null : ticks / TICKS_PER_MS,
    paused: session.PlayState?.IsPaused === true,
    transcoding: session.PlayState?.PlayMethod === "Transcode",
    user: text(session.UserName),
    device: device(text(session.DeviceName), text(session.Client)),
    art: ((id) => (id === null ? null : { action: "jellyfinArt" as const, service: serviceId, item: id }))(
      kind === "episode" ? artId(item.SeriesId, item.Id) : kind === "track" ? artId(item.AlbumId, item.Id) : artId(item.Id)),
  };
}

/** The first of Plex's poster paths that's an ordinary "/library/metadata/<id>/thumb/<version>", as an art request. */
function plexArt(serviceId: string, paths: readonly (string | undefined)[]): Playing["art"] {
  for (const path of paths) {
    const match = typeof path === "string" ? /^\/library\/metadata\/(\d{1,20})\/thumb\/(\d{1,20})$/.exec(path) : null;
    if (match?.[1] !== undefined && match[2] !== undefined) {
      return { action: "plexArt", service: serviceId, item: match[1], version: match[2] };
    }
  }
  return null;
}

function fromPlex(server: string, serviceId: string, session: PlexSession): Playing {
  const kind: MediaKind = session.type === "episode" ? "episode" : session.type === "movie" ? "movie" : session.type === "track" ? "track" : "other";
  return {
    key: `${server}:${session.sessionKey ?? ""}`,
    server,
    kind,
    title: text(session.title) ?? "?",
    context: kind === "episode" ? text(session.grandparentTitle) : kind === "track" ? joined(text(session.grandparentTitle), text(session.parentTitle)) : null,
    season: num(session.parentIndex),
    episode: num(session.index),
    year: kind === "movie" ? num(session.year) : null,
    positionMs: num(session.viewOffset),
    durationMs: num(session.duration),
    paused: session.Player?.state === "paused",
    transcoding: session.TranscodeSession?.videoDecision === "transcode",
    user: text(session.User?.title),
    device: device(text(session.Player?.title), text(session.Player?.product)),
    art: plexArt(serviceId, kind === "episode" ? [session.grandparentThumb, session.thumb] : kind === "track" ? [session.parentThumb, session.thumb] : [session.thumb]),
  };
}

/** Asks every configured server at once; the playing items come back in server order. */
export async function loadPlaying(host: WidgetHost): Promise<PlayingResult> {
  const results = await Promise.all(host.init.services.map(async (service) => {
    try {
      if (service.kind === "jellyfin") {
        const sessions = await host.call<JellyfinSession[]>("jellyfinSessions", service.id);
        return { playing: (Array.isArray(sessions) ? sessions : []).map((session) => fromJellyfin(service.name, service.id, session)).filter((item): item is Playing => item !== null) };
      }
      if (service.kind === "plex") {
        const answer = await host.call<{ MediaContainer?: { Metadata?: PlexSession[] } }>("plexSessions", service.id);
        return { playing: (answer.MediaContainer?.Metadata ?? []).map((session) => fromPlex(service.name, service.id, session)) };
      }
      return { playing: [] };
    } catch (error: unknown) {
      return { playing: [], problem: { server: service.name, message: error instanceof CallFailed || error instanceof Error ? error.message : String(error) } };
    }
  }));
  return {
    playing: results.flatMap((result) => result.playing),
    problems: results.flatMap((result) => ("problem" in result ? [result.problem] : [])),
  };
}
