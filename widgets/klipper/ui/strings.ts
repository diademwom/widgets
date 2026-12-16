/**
 * Purpose: The Klipper widget's text in each language it speaks.
 * Public APIs: strings, KlipperStrings, PrinterState
 * Dependencies: none
 */
/** What the printer is doing, as the widget names it (Klipper's print state, or why Klipper isn't ready). */
export type PrinterState = "printing" | "paused" | "complete" | "cancelled" | "error" | "standby" | "startup" | "shutdown" | "klipperError" | "offline";

export interface KlipperStrings {
  readonly noServices: string;
  readonly states: Readonly<Record<PrinterState, string>>;
  readonly hotend: string;
  readonly bed: string;
  readonly elapsed: string;
  readonly left: string;
  readonly done: (time: string) => string;
  readonly layer: (current: string, total: string) => string;
  readonly filament: (metres: string) => string;
  readonly pause: string;
  readonly resume: string;
  readonly cancel: string;
  readonly cancelSure: string;
  readonly firmwareRestart: string;
  readonly emergencyStop: string;
  readonly emergencyStopSure: string;
  readonly webcam: (name: string) => string;
  readonly preview: string;
  readonly problem: (printer: string, message: string) => string;
}

const EN: KlipperStrings = {
  noServices: "No printers are set up for this widget.",
  states: {
    printing: "Printing",
    paused: "Paused",
    complete: "Finished",
    cancelled: "Cancelled",
    error: "Print failed",
    standby: "Ready",
    startup: "Klipper is starting",
    shutdown: "Klipper is shut down",
    klipperError: "Klipper has an error",
    offline: "Not reachable",
  },
  hotend: "Hotend",
  bed: "Bed",
  elapsed: "Elapsed",
  left: "Left",
  done: (time) => `done at ${time}`,
  layer: (current, total) => `Layer ${current} of ${total}`,
  filament: (metres) => `${metres} m of filament`,
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel print",
  cancelSure: "Really cancel?",
  firmwareRestart: "Restart firmware",
  emergencyStop: "Emergency stop",
  emergencyStopSure: "Really stop now?",
  webcam: (name) => `Webcam: ${name}`,
  preview: "Preview of the print",
  problem: (printer, message) => `${printer}: ${message}`,
};

const DE: KlipperStrings = {
  noServices: "Für dieses Widget sind keine Drucker eingerichtet.",
  states: {
    printing: "Druckt",
    paused: "Pausiert",
    complete: "Fertig",
    cancelled: "Abgebrochen",
    error: "Druck fehlgeschlagen",
    standby: "Bereit",
    startup: "Klipper startet",
    shutdown: "Klipper ist heruntergefahren",
    klipperError: "Klipper meldet einen Fehler",
    offline: "Nicht erreichbar",
  },
  hotend: "Hotend",
  bed: "Bett",
  elapsed: "Bisher",
  left: "Noch",
  done: (time) => `fertig um ${time}`,
  layer: (current, total) => `Schicht ${current} von ${total}`,
  filament: (metres) => `${metres} m Filament`,
  pause: "Pausieren",
  resume: "Fortsetzen",
  cancel: "Druck abbrechen",
  cancelSure: "Wirklich abbrechen?",
  firmwareRestart: "Firmware neu starten",
  emergencyStop: "Not-Aus",
  emergencyStopSure: "Wirklich sofort stoppen?",
  webcam: (name) => `Webcam: ${name}`,
  preview: "Vorschau des Drucks",
  problem: (printer, message) => `${printer}: ${message}`,
};

export function strings(locale: string): KlipperStrings {
  return /^de\b/i.test(locale) ? DE : EN;
}
