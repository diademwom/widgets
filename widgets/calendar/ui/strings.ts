/**
 * Purpose: The calendar widget's text in each language it speaks.
 * Responsibilities: English and German strings, and picking a language from the locale Calomir sends.
 * Public APIs: strings, CalendarStrings
 * Dependencies: none
 */
export interface CalendarStrings {
  readonly previous: string;
  readonly next: string;
  readonly today: string;
  readonly nothing: string;
  readonly problem: (source: string, message: string) => string;
  readonly cinema: string;
  readonly digital: string;
  readonly physical: string;
  readonly album: string;
  /** Legend label for calendar feed events. */
  readonly event: string;
  readonly downloaded: string;
  readonly allDay: string;
  readonly noServices: string;
  readonly missing: string;
  readonly upcoming: string;
  readonly unmonitored: string;
  readonly legend: string;
  readonly view: string;
  readonly month: string;
  readonly week: string;
  readonly day: string;
  readonly list: string;
  readonly count: (entries: number) => string;
  /** The row of sources the viewer can show or hide. */
  readonly sources: string;
  /** Marks a source the viewer added themselves. */
  readonly yours: (name: string) => string;
}

const EN: CalendarStrings = {
  previous: "Previous",
  next: "Next",
  today: "Today",
  nothing: "Nothing in these days.",
  problem: (source, message) => `${source}: ${message}`,
  cinema: "In cinemas",
  digital: "Digital release",
  physical: "Physical release",
  album: "Album release",
  event: "Calendar event",
  downloaded: "Downloaded",
  allDay: "All day",
  noServices: "No Sonarr or Radarr is set up for this calendar.",
  missing: "Missing",
  upcoming: "Not out yet",
  unmonitored: "Unmonitored",
  legend: "Colours",
  view: "View",
  month: "Month",
  week: "Week",
  day: "Day",
  list: "List",
  count: (entries) => (entries === 0 ? "nothing" : entries === 1 ? "1 release" : `${String(entries)} releases`),
  sources: "Show sources",
  yours: (name) => `${name} (yours)`,
};

const DE: CalendarStrings = {
  previous: "Zurück",
  next: "Weiter",
  today: "Heute",
  nothing: "In diesen Tagen kommt nichts.",
  problem: (source, message) => `${source}: ${message}`,
  cinema: "Im Kino",
  digital: "Digitale Veröffentlichung",
  physical: "Auf Disc",
  album: "Album-Veröffentlichung",
  event: "Kalendertermin",
  downloaded: "Heruntergeladen",
  allDay: "Ganztägig",
  noServices: "Für diesen Kalender ist kein Sonarr oder Radarr eingerichtet.",
  missing: "Fehlt",
  upcoming: "Noch nicht erschienen",
  unmonitored: "Nicht überwacht",
  legend: "Farben",
  view: "Ansicht",
  month: "Monat",
  week: "Woche",
  day: "Tag",
  list: "Liste",
  count: (entries) => (entries === 0 ? "nichts" : entries === 1 ? "1 Veröffentlichung" : `${String(entries)} Veröffentlichungen`),
  sources: "Quellen zeigen",
  yours: (name) => `${name} (deine)`,
};

export function strings(locale: string): CalendarStrings {
  return locale.toLowerCase().startsWith("de") ? DE : EN;
}
