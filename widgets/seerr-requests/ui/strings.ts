/**
 * Purpose: The Seerr requests widget's text in each language it speaks.
 * Public APIs: strings, SeerrStrings
 * Dependencies: ./requests (RequestState)
 */
import type { RequestState } from "./requests.js";

export interface SeerrStrings {
  readonly noServices: string;
  readonly nothing: string;
  readonly signIn: (service: string) => string;
  readonly states: Readonly<Record<RequestState, string>>;
  readonly movie: string;
  readonly series: string;
  readonly seasons: (numbers: string) => string;
  readonly by: (name: string) => string;
  readonly approve: string;
  readonly decline: string;
  readonly approveLabel: (title: string) => string;
  readonly declineLabel: (title: string) => string;
  readonly problem: (server: string, message: string) => string;
}

const EN: SeerrStrings = {
  noServices: "No Seerr is set up for this widget.",
  nothing: "No requests.",
  signIn: (service) => `Sign in to ${service} with the widget's Sign in button to see your requests.`,
  states: { pending: "Waiting for approval", approved: "Approved", declined: "Declined", processing: "Downloading", partial: "Partly available", available: "Available", failed: "Failed" },
  movie: "Movie",
  series: "Series",
  seasons: (numbers) => `Seasons ${numbers}`,
  by: (name) => `by ${name}`,
  approve: "Approve",
  decline: "Decline",
  approveLabel: (title) => `Approve ${title}`,
  declineLabel: (title) => `Decline ${title}`,
  problem: (server, message) => `${server}: ${message}`,
};

const DE: SeerrStrings = {
  noServices: "Für dieses Widget ist kein Seerr eingerichtet.",
  nothing: "Keine Anfragen.",
  signIn: (service) => `Melde dich mit der Anmelden-Schaltfläche des Widgets bei ${service} an, um deine Anfragen zu sehen.`,
  states: { pending: "Wartet auf Freigabe", approved: "Freigegeben", declined: "Abgelehnt", processing: "Wird geladen", partial: "Teilweise verfügbar", available: "Verfügbar", failed: "Fehlgeschlagen" },
  movie: "Film",
  series: "Serie",
  seasons: (numbers) => `Staffeln ${numbers}`,
  by: (name) => `von ${name}`,
  approve: "Freigeben",
  decline: "Ablehnen",
  approveLabel: (title) => `${title} freigeben`,
  declineLabel: (title) => `${title} ablehnen`,
  problem: (server, message) => `${server}: ${message}`,
};

export function strings(locale: string): SeerrStrings {
  return /^de\b/i.test(locale) ? DE : EN;
}
