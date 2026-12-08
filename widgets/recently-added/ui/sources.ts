/**
 * Purpose: Loads what's newest on each configured server and turns each server's answer into one shape.
 * Public APIs: Recent, ArtRequest, loadRecent
 * Dependencies: @diademwom/calomir-widget-sdk
 * Notes: Calomir keeps only the fields the manifest declares and filters items per group, so every field may be
 *        missing. A failing server adds a problem line; the others still show. Items from all servers are merged and
 *        sorted newest first.
 */
import { CallFailed, type WidgetHost } from "@diademwom/calomir-widget-sdk";

/** A poster to ask Calomir for: an image action with its path values. */
export interface ArtRequest {
  readonly action: string;
  readonly service: string;
  readonly path: Readonly<Record<string, string>>;
}

export type RecentKind = "movie" | "episode" | "season" | "album" | "book" | "other";

export interface Recent {
  readonly key: string;
  readonly server: string;
  readonly kind: RecentKind;
  readonly title: string;
  /** The series, show, artist or author. */
  readonly context: string | null;
  readonly season: number | null;
  readonly episode: number | null;
  readonly year: number | null;
  /** Milliseconds since the epoch. */
  readonly addedAt: number | null;
  readonly art: ArtRequest | null;
}

export interface RecentResult {
  readonly items: Recent[];
  readonly problems: { readonly server: string; readonly message: string }[];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function num(value: unknown): number | null {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

/** An id Calomir's image actions accept: letters, digits, "-" and "_". */
function artId(value: unknown): string | null {
  const id = typeof value === "number" ? String(value) : value;
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

interface PlexItem {
  readonly ratingKey?: string; readonly type?: string; readonly title?: string; readonly grandparentTitle?: string; readonly parentTitle?: string;
  readonly index?: number; readonly parentIndex?: number; readonly year?: number; readonly addedAt?: number;
  readonly thumb?: string; readonly parentThumb?: string; readonly grandparentThumb?: string;
}

/** The first of Plex's poster paths that's an ordinary "/library/metadata/<id>/thumb/<version>". */
function plexArt(serviceId: string, paths: readonly (string | undefined)[]): ArtRequest | null {
  for (const path of paths) {
    const match = typeof path === "string" ? /^\/library\/metadata\/(\d{1,20})\/thumb\/(\d{1,20})$/.exec(path) : null;
    if (match?.[1] !== undefined && match[2] !== undefined) {
      return { action: "plexArt", service: serviceId, path: { item: match[1], version: match[2] } };
    }
  }
  return null;
}

function fromPlex(server: string, serviceId: string, item: PlexItem): Recent {
  const kind: RecentKind = item.type === "movie" ? "movie" : item.type === "episode" ? "episode" : item.type === "season" ? "season" : item.type === "album" ? "album" : "other";
  const added = num(item.addedAt);
  return {
    key: `${serviceId}:${item.ratingKey ?? item.title ?? ""}`,
    server,
    kind,
    title: text(item.title) ?? "?",
    context: kind === "episode" ? text(item.grandparentTitle) : kind === "season" || kind === "album" ? text(item.parentTitle) : null,
    season: kind === "season" ? num(item.index) : num(item.parentIndex),
    episode: kind === "episode" ? num(item.index) : null,
    year: num(item.year),
    addedAt: added === null ? null : added * 1000,
    art: plexArt(serviceId, kind === "episode" ? [item.grandparentThumb, item.thumb] : kind === "season" ? [item.thumb, item.parentThumb] : [item.thumb]),
  };
}

interface JellyfinItem {
  readonly Id?: string; readonly Name?: string; readonly Type?: string; readonly SeriesName?: string; readonly SeriesId?: string;
  readonly ParentIndexNumber?: number; readonly IndexNumber?: number; readonly ProductionYear?: number; readonly DateCreated?: string;
  readonly AlbumArtist?: string;
}

function fromJellyfin(server: string, serviceId: string, item: JellyfinItem): Recent {
  const kind: RecentKind = item.Type === "Movie" ? "movie" : item.Type === "Episode" ? "episode" : item.Type === "MusicAlbum" ? "album" : "other";
  const added = text(item.DateCreated) === null ? NaN : Date.parse(item.DateCreated ?? "");
  const art = artId(kind === "episode" ? item.SeriesId ?? item.Id : item.Id);
  return {
    key: `${serviceId}:${item.Id ?? item.Name ?? ""}`,
    server,
    kind,
    title: text(item.Name) ?? "?",
    context: kind === "episode" ? text(item.SeriesName) : kind === "album" ? text(item.AlbumArtist) : null,
    season: num(item.ParentIndexNumber),
    episode: kind === "episode" ? num(item.IndexNumber) : null,
    year: num(item.ProductionYear),
    addedAt: Number.isNaN(added) ? null : added,
    art: art === null ? null : { action: "jellyfinArt", service: serviceId, path: { item: art } },
  };
}

interface GrimmoryBook {
  readonly id?: number; readonly title?: string; readonly authors?: readonly string[]; readonly seriesName?: string; readonly seriesNumber?: number; readonly addedOn?: string;
}

function fromGrimmory(server: string, serviceId: string, book: GrimmoryBook, seriesLabel: (name: string, number: number | null) => string): Recent {
  const added = text(book.addedOn) === null ? NaN : Date.parse(book.addedOn ?? "");
  const authors = (book.authors ?? []).filter((author) => typeof author === "string" && author.trim() !== "");
  const series = text(book.seriesName);
  const art = artId(book.id);
  return {
    key: `${serviceId}:${String(book.id ?? book.title ?? "")}`,
    server,
    kind: "book",
    title: text(book.title) ?? "?",
    context: [authors.slice(0, 2).join(", ") || null, series === null ? null : seriesLabel(series, num(book.seriesNumber))].filter((part) => part !== null).join(" · ") || null,
    season: null,
    episode: null,
    year: null,
    addedAt: Number.isNaN(added) ? null : added,
    art: art === null ? null : { action: "grimmoryCover", service: serviceId, path: { book: art } },
  };
}

/** Asks every configured server at once, then merges their items newest first. */
export async function loadRecent(host: WidgetHost, seriesLabel: (name: string, number: number | null) => string): Promise<RecentResult> {
  const results = await Promise.all(host.init.services.map(async (service) => {
    try {
      if (service.kind === "plex") {
        const answer = await host.call<{ MediaContainer?: { Metadata?: PlexItem[] } }>("plexRecent", service.id);
        return { items: (answer.MediaContainer?.Metadata ?? []).map((item) => fromPlex(service.name, service.id, item)) };
      }
      if (service.kind === "jellyfin") {
        const answer = await host.call<{ Items?: JellyfinItem[] }>("jellyfinRecent", service.id);
        return { items: (answer.Items ?? []).map((item) => fromJellyfin(service.name, service.id, item)) };
      }
      if (service.kind === "grimmory") {
        // Grimmory's book list, newest additions first (its "recently added" endpoint can come back empty).
        const page = await host.call<{ content?: GrimmoryBook[] }>("grimmoryRecent", service.id);
        return { items: (Array.isArray(page.content) ? page.content : []).map((book) => fromGrimmory(service.name, service.id, book, seriesLabel)) };
      }
      return { items: [] };
    } catch (error: unknown) {
      return { items: [], problem: { server: service.name, message: error instanceof CallFailed || error instanceof Error ? error.message : String(error) } };
    }
  }));
  return {
    items: results.flatMap((result) => result.items).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)),
    problems: results.flatMap((result) => ("problem" in result ? [result.problem] : [])),
  };
}
