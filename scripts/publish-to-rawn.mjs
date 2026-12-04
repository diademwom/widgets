#!/usr/bin/env node
// Purpose: Copies each built widget whose version is newer than Rawn's into a Rawn checkout
//          (dist/<id>/ → packages/widgets/<id>/). Nothing else in Rawn is touched.
// Usage: npm run build && node scripts/publish-to-rawn.mjs ../Rawn
// Notes: A manifest's `requires` (the oldest Calomir it works with) is also written to gemstone.json beside it,
//        where Rawn's build reads it for the index, so older Calomirs see the widget as needing an update.
//        Only a raised manifest version is published, so ordinary commits never change what admins install.
//        A widget whose version is lower than Rawn's fails the run (someone went backwards). With GITHUB_OUTPUT set
//        (in CI), writes `published=<ids>` for the commit message.
import { appendFileSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compareVersions, listWidgets } from "./widgets.mjs";

const root = resolve(import.meta.dirname, "..");
const rawn = resolve(process.argv[2] ?? "../Rawn");
if (!existsSync(join(rawn, "repository.json"))) {
  console.error(`${rawn} isn't a Rawn checkout (no repository.json).`);
  process.exit(1);
}
const published = [];
let failed = false;
for (const { id, manifest } of listWidgets(root)) {
  const built = join(root, "dist", id);
  if (!existsSync(join(built, "manifest.json"))) {
    console.error(`${id}: not built. Run \`npm run build\` first.`);
    failed = true;
    continue;
  }
  const target = join(rawn, "packages", "widgets", id);
  const current = existsSync(join(target, "manifest.json"))
    ? JSON.parse(readFileSync(join(target, "manifest.json"), "utf8")).version
    : null;
  const order = current === null ? 1 : compareVersions(manifest.version, current);
  if (order === 0) {
    console.log(`${id}: ${manifest.version} is already in Rawn.`);
    continue;
  }
  if (order < 0) {
    console.error(`${id}: ${manifest.version} is older than Rawn's ${current}. Raise the version instead.`);
    failed = true;
    continue;
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(built, target, { recursive: true });
  if (manifest.requires !== undefined) {
    writeFileSync(join(target, "gemstone.json"), `${JSON.stringify({ requires: manifest.requires }, null, 2)}\n`);
  }
  published.push(`${id} ${manifest.version}`);
  console.log(`${id}: ${current ?? "(new)"} → ${manifest.version}`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `published=${published.join(", ")}\n`);
process.exit(failed ? 1 : 0);
