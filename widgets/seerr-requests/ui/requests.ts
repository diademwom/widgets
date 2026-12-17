/**
 * Purpose: Loads requests from each configured Seerr, as the signed-in viewer, with their titles and posters.
 * Public APIs: SeerrRequest, RequestState, ServiceRequests, loadRequests, decide, posterOf, tmdbService, seerrServices
 * Dependencies: @diademwom/calomir-widget-sdk
 * Notes: Each person signs in to Seerr themselves, so Seerr decides what they see: every request for those who may
 *        manage requests, else their own. A request names its media by TMDB id; titles come from Seerr's movie and TV
 *        pages, fetched once per item. Seerr's permissions are a bit field: ADMIN (2) or MANAGE_REQUESTS (16) may
 *        approve and decline; Seerr refuses anyone else anyway.
 */
import { CallFailed, type WidgetHost } from "@diademwom/calomir-widget-sdk";

export type RequestState = "pending" | "approved" | "declined" | "processing" | "partial" | "available" | "failed";

export interface SeerrRequest {
  readonly id: number;
  readonly serviceId: string;
  readonly suffix: string;
  readonly state: RequestState;
  readonly kind: "movie" | "tv";
  readonly tmdbId: number | null;
  readonly title: string | null;
  readonly year: string | null;
  readonly posterFile: string | null;
  readonly requester: string | null;
  readonly createdAt: number | null;
  readonly seasons: readonly number[];
  readonly is4k: boolean;
}

export interface ServiceRequests {
  readonly serviceId: string;
  readonly server: string;
  readonly suffix: string;
  readonly requests: SeerrRequest[];
  /** The viewer may approve and decline (Seerr's ADMIN or MANAGE_REQUESTS). */
  readonly canManage: boolean;
  /** The viewer hasn't signed in to this Seerr yet. */
  readonly signInNeeded: boolean;
  readonly problem?: string;
}

const ADMIN = 2;
const MANAGE_REQUESTS = 16;

/** Each sign-in kind's actions carry a suffix: the same Seerr API, signed in to differently. */
const SUFFIX: Readonly<Record<string, string>> = { seerr: "", seerrJellyfin: "Jellyfin", seerrPlex: "Plex" };

interface RawRequest {
  readonly id?: number; readonly status?: number; readonly type?: string; readonly createdAt?: string; readonly is4k?: boolean;
  readonly media?: { readonly tmdbId?: number; readonly mediaType?: string; readonly status?: number };
  readonly requestedBy?: { readonly displayName?: string };
  readonly seasons?: readonly { readonly seasonNumber?: number }[];
}

interface Details { readonly title: string | null; readonly year: string | null; readonly posterFile: string | null }

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Seerr's request status (1 pending, 2 approved, 3 declined, 4 failed, 5 completed) with its media's (3 processing, 4 partly, 5 available). */
function stateOf(request: RawRequest): RequestState {
  switch (request.status) {
    case 1: return "pending";
    case 3: return "declined";
    case 4: return "failed";
    default:
      break;
  }
  switch (request.media?.status) {
    case 5: return "available";
    case 4: return "partial";
    case 3: return "processing";
    default: return request.status === 5 ? "available" : "approved";
  }
}

/** A TMDB poster path ("/abc.jpg") as the file name Calomir's image action takes. */
function posterFile(path: unknown): string | null {
  const file = typeof path === "string" ? path.replace(/^\//, "") : "";
  return /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/.test(file) && file.length <= 80 ? file : null;
}

/** TMDB's image server, the posters' fallback, when the admin added it. */
export function tmdbService(host: WidgetHost): string | undefined {
  return host.init.services.find((service) => service.kind === "tmdb")?.id;
}

/** The Seerr services (everything but TMDB's image server). */
export function seerrServices(host: WidgetHost): WidgetHost["init"]["services"] {
  return host.init.services.filter((service) => service.kind !== "tmdb");
}

/** Seerr services whose posters failed: the rest of theirs go straight to TMDB. */
const seerrPostersFail = new Set<string>();

function image(call: Promise<unknown>): Promise<string | null> {
  return call.then((url) => (typeof url === "string" ? url : null), () => null);
}

/**
 * A poster: from Seerr's image cache, or, when that fails (its cache off, or its address behind a sign-in) and the
 * admin added TMDB's image server, from there. A Seerr whose posters failed once isn't asked again.
 */
export async function posterOf(host: WidgetHost, serviceId: string, suffix: string, file: string): Promise<string | null> {
  const tmdb = tmdbService(host);
  if (!seerrPostersFail.has(serviceId) || tmdb === undefined) {
    const fromSeerr = await image(host.call<string>(`poster${suffix}`, serviceId, { path: { file } }));
    if (fromSeerr !== null || tmdb === undefined) {
      return fromSeerr;
    }
    seerrPostersFail.add(serviceId);
  }
  return image(host.call<string>("tmdbPoster", tmdb, { path: { file } }));
}

/** Titles and posters, once per item per page load. */
const details = new Map<string, Promise<Details>>();

function detailsOf(host: WidgetHost, serviceId: string, suffix: string, kind: "movie" | "tv", tmdbId: number): Promise<Details> {
  const key = `${serviceId}|${kind}|${String(tmdbId)}`;
  let found = details.get(key);
  if (found === undefined) {
    found = host.call<{ title?: string; name?: string; posterPath?: string; releaseDate?: string; firstAirDate?: string }>(`${kind}${suffix}`, serviceId, { path: { id: tmdbId } }).then(
      (item) => ({ title: text(item.title) ?? text(item.name), year: (text(item.releaseDate) ?? text(item.firstAirDate))?.slice(0, 4) ?? null, posterFile: posterFile(item.posterPath) }),
      (): Details => ({ title: null, year: null, posterFile: null }),
    );
    details.set(key, found);
  }
  return found;
}

/** One Seerr's requests as the viewer sees them. */
async function loadOne(host: WidgetHost, service: { readonly id: string; readonly name: string; readonly kind: string }, filter: string, take: number): Promise<ServiceRequests> {
  const suffix = SUFFIX[service.kind] ?? "";
  const base = { serviceId: service.id, server: service.name, suffix };
  try {
    const [me, answer] = await Promise.all([
      host.call<{ permissions?: number }>(`me${suffix}`, service.id),
      host.call<{ results?: RawRequest[] }>(`requests${suffix}`, service.id, { query: { take, filter } }),
    ]);
    const permissions = typeof me.permissions === "number" ? me.permissions : 0;
    const raw = (answer.results ?? []).filter((request): request is RawRequest & { id: number } => typeof request.id === "number");
    const requests = await Promise.all(raw.map(async (request): Promise<SeerrRequest> => {
      const kind = request.type === "tv" || request.media?.mediaType === "tv" ? "tv" : "movie";
      const tmdbId = typeof request.media?.tmdbId === "number" ? request.media.tmdbId : null;
      const found = tmdbId === null ? { title: null, year: null, posterFile: null } : await detailsOf(host, service.id, suffix, kind, tmdbId);
      const created = text(request.createdAt) === null ? NaN : Date.parse(request.createdAt ?? "");
      return {
        id: request.id, serviceId: service.id, suffix, state: stateOf(request), kind, tmdbId, ...found,
        requester: text(request.requestedBy?.displayName), createdAt: Number.isNaN(created) ? null : created,
        seasons: (request.seasons ?? []).map((season) => season.seasonNumber).filter((number): number is number => typeof number === "number"),
        is4k: request.is4k === true,
      };
    }));
    return { ...base, requests, canManage: (permissions & (ADMIN | MANAGE_REQUESTS)) !== 0, signInNeeded: false };
  } catch (error: unknown) {
    if (error instanceof CallFailed && error.code === "sign_in_needed") {
      return { ...base, requests: [], canManage: false, signInNeeded: true };
    }
    return { ...base, requests: [], canManage: false, signInNeeded: false, problem: error instanceof Error ? error.message : String(error) };
  }
}

export async function loadRequests(host: WidgetHost, filter: string, take: number): Promise<ServiceRequests[]> {
  return Promise.all(seerrServices(host).map(async (service) => (service.signIn === "needed"
    ? { serviceId: service.id, server: service.name, suffix: SUFFIX[service.kind] ?? "", requests: [], canManage: false, signInNeeded: true }
    : loadOne(host, service, filter, take))));
}

/** Approves or declines a request (Seerr checks the viewer may). */
export async function decide(host: WidgetHost, request: SeerrRequest, approve: boolean): Promise<void> {
  await host.call(`${approve ? "approve" : "decline"}${request.suffix}`, request.serviceId, { path: { id: request.id } });
}
