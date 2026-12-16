# Diadem widgets

The source of the Diadem widgets, one folder per widget under `widgets/<id>/`. Built widgets are published through [Rawn](https://github.com/diademwom/Rawn), the gemstone repository that apps such as [Calomir](https://github.com/Shalar/Calomir) install from.

| Widget | What it shows |
|---|---|
| [`calendar`](widgets/calendar) | Sonarr episodes, Radarr and Lidarr releases, calendar feeds (ICS) and Home Assistant calendars. People can add their own feeds where allowed, and choose which sources to show. |
| [`downloads`](widgets/downloads) | Downloads in qBittorrent, Transmission, Deluge, SABnzbd and NZBGet, with pause and resume. Each group can be limited to some categories. |
| [`klipper`](widgets/klipper) | Klipper 3D printers through Moonraker, updated as they change: state, progress, time left, layer, temperatures (every sensor), the file's preview and the webcam (live, or snapshots), with pause, resume, cancel, firmware restart and an optional emergency stop. |
| [`media-stats`](widgets/media-stats) | What's been watched on Plex (through Tautulli or Tracearr): top movies, shows, music, people and apps, and library sizes; Jellyfin's library sizes. People's names follow each group's People view. |
| [`now-playing`](widgets/now-playing) | What's playing on Jellyfin and Plex, with progress and (optionally) who is watching. Plex sessions can be filtered per group by library. |
| [`pihole`](widgets/pihole) | Pi-hole 6: queries today, blocked share, blocklist size, active clients and the most blocked domains, with pausing blocking. |
| [`recently-added`](widgets/recently-added) | What's new on Jellyfin, Plex and Grimmory, with posters and covers. Plex and Grimmory items can be filtered per group by library. |
| [`seerr-requests`](widgets/seerr-requests) | Requests in Seerr, each person signed in with their own Seerr account: admins see every request and can approve or decline; everyone else sees their own. |

## Working on a widget

```sh
npm install
npm run check      # typecheck, build every widget into dist/<id>/, and package dist/<id>-<version>.zip
```

`npm run build -- calendar` builds just one. A zip from `dist/` can be uploaded in Calomir under **Settings → Widgets → Installation** to try it out.

How a widget is made (the manifest, the SDK, the sandbox and its limits) is covered in [calomir-widget-template](https://github.com/Shalar/calomir-widget-template) and Calomir's [docs/widgets.md](https://github.com/Shalar/Calomir/blob/main/docs/widgets.md).

## Adding a widget

1. Create `widgets/<id>/` with `manifest.json` (its `id` must match the folder name) and `ui/index.html` plus its scripts and styles. Set `requires` to the oldest Calomir the widget works with, e.g. `{ "calomir": "1.1.0-alpha.4" }`: Calomir checks it on install, and publishing copies it into Rawn's index.
2. Run `npm run check`.
3. Add it to the table above.

## Releasing

Raise `version` in the widget's `manifest.json` and push to `main`. CI checks every widget, then copies each one whose version is now higher than Rawn's into Rawn's `packages/widgets/<id>/` and pushes. Rawn's own workflow then signs the index and publishes it. Commits that don't raise a version never change what's in Rawn, and a version lower than Rawn's fails the run.

By hand, with Rawn checked out next to this repository: `npm run build && npm run publish:rawn -- ../Rawn`.

## Licence

MIT; see [LICENSE](LICENSE).
