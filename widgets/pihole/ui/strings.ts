/**
 * Purpose: The Pi-hole widget's text in each language it speaks.
 * Public APIs: strings, PiholeStrings
 * Dependencies: none
 */
export interface PiholeStrings {
  readonly noServices: string;
  readonly queries: string;
  readonly blocked: string;
  readonly blocklist: string;
  readonly clients: string;
  readonly topBlocked: string;
  readonly blockingOn: string;
  readonly blockingOff: string;
  readonly blockingOffFor: (time: string) => string;
  readonly pauseFor: (time: string) => string;
  readonly resume: string;
  readonly minutes: (count: number) => string;
  readonly hour: string;
  readonly problem: (server: string, message: string) => string;
}

const EN: PiholeStrings = {
  noServices: "No Pi-holes are set up for this widget.",
  queries: "Queries today",
  blocked: "Blocked",
  blocklist: "Domains on blocklists",
  clients: "Active clients",
  topBlocked: "Most blocked",
  blockingOn: "Blocking ads",
  blockingOff: "Blocking is off",
  blockingOffFor: (time) => `Blocking is off for ${time}`,
  pauseFor: (time) => `Pause for ${time}`,
  resume: "Turn blocking on",
  minutes: (count) => (count === 1 ? "1 minute" : `${String(count)} minutes`),
  hour: "1 hour",
  problem: (server, message) => `${server}: ${message}`,
};

const DE: PiholeStrings = {
  noServices: "Für dieses Widget ist kein Pi-hole eingerichtet.",
  queries: "Anfragen heute",
  blocked: "Blockiert",
  blocklist: "Domains auf Sperrlisten",
  clients: "Aktive Geräte",
  topBlocked: "Am häufigsten blockiert",
  blockingOn: "Werbung wird blockiert",
  blockingOff: "Blockieren ist aus",
  blockingOffFor: (time) => `Blockieren ist für ${time} aus`,
  pauseFor: (time) => `Für ${time} pausieren`,
  resume: "Blockieren einschalten",
  minutes: (count) => (count === 1 ? "1 Minute" : `${String(count)} Minuten`),
  hour: "1 Stunde",
  problem: (server, message) => `${server}: ${message}`,
};

export function strings(locale: string): PiholeStrings {
  return /^de\b/i.test(locale) ? DE : EN;
}
