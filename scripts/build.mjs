#!/usr/bin/env node
// Purpose: Builds every widget (or the ids given as arguments) into dist/<id>/: its manifest.json and the built ui/.
// Notes: Calomir serves widget files under a strict Content Security Policy with no inline scripts, so the
//        module-preload polyfill (an inline script) is off, nothing is inlined, and every path is relative.
import { copyFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "vite";
import { listWidgets } from "./widgets.mjs";

const root = resolve(import.meta.dirname, "..");
const only = process.argv.slice(2);
const widgets = listWidgets(root).filter((widget) => only.length === 0 || only.includes(widget.id));
if (only.length > 0 && widgets.length !== only.length) {
  console.error(`Unknown widget: ${only.filter((id) => !widgets.some((widget) => widget.id === id)).join(", ")}`);
  process.exit(1);
}
for (const widget of widgets) {
  const out = join(root, "dist", widget.id);
  await build({
    configFile: false,
    logLevel: "warn",
    root: join(widget.dir, "ui"),
    base: "./",
    build: { outDir: join(out, "ui"), emptyOutDir: true, modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
  });
  mkdirSync(out, { recursive: true });
  copyFileSync(join(widget.dir, "manifest.json"), join(out, "manifest.json"));
  console.log(`Built ${widget.id} ${widget.manifest.version} → dist/${widget.id}`);
}
