// Purpose: Finds the widgets in this repository: every widgets/<id>/ with a manifest.json.
// Public APIs: listWidgets(root) → [{ id, dir, manifest }], compareVersions(a, b) → -1 | 0 | 1.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function listWidgets(root) {
  const base = join(root, "widgets");
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(base, entry.name, "manifest.json")))
    .map((entry) => {
      const dir = join(base, entry.name);
      const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
      if (manifest.id !== entry.name) {
        throw new Error(`widgets/${entry.name}/manifest.json has id "${manifest.id}"; the folder must be named after the id.`);
      }
      return { id: entry.name, dir, manifest };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Compares two x.y.z versions numerically. */
export function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0) ? -1 : 1;
  }
  return 0;
}
