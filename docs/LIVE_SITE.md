# The live site: how to run it and how to take it down

**https://cctv.shogunate.cc** = dashboard v2, full version with the day videos. Live since 25 Nov 2026.
It runs on KaoPat's PC. Only KaoPat can manage it. Anyone with the link can open it.

> **Before touching the live site, read `%USERPROFILE%\cctv-site\README.md` on that PC.**
> It is the full guide: the tunnel's details, the exact paths, and the services on that PC that are not part of this project and must not be touched.
> This public copy leaves those out.

## How it works

```
visitor -> Cloudflare (cctv.shogunate.cc) -> the project's own tunnel (2 copies) -> serve.mjs on 127.0.0.1:5190 -> site\ folder
```

Everything is in one site folder on that PC (`<site folder>` below):

| File | What it does |
|---|---|
| `site\` | the built dashboard (1.2 GB, includes the 700 day videos) |
| `serve.mjs` | the web server; only this PC can reach it directly |
| `tunnel.yml` | the dashboard's own Cloudflare tunnel |
| `supervise.ps1` | keeps the server and the two tunnel copies running; when it ends, they end too |
| `keep-alive.ps1` (and `.vbs`) | starts the supervisor if it is not running |
| `start.ps1`, `stop.ps1` | turn the site on and off |
| `update.ps1` | put a new version live |
| `install-at-boot.ps1` | start at boot without a login (done on 25 Nov, as administrator) |
| `takedown.ps1` | remove the site for good |
| `supervise.log` | what went down and when it came back |

Outside that folder: the tunnel and the DNS name `cctv` in Cloudflare, two Windows scheduled tasks starting with `CctvDashboard` (one at boot, one every minute as a keep-alive), and the tunnel's secret file, which is never shared or committed.

## Daily use

Is it up?
```bash
curl.exe -sI https://cctv.shogunate.cc/
```
`200 OK` on the first line = up.

Turn it off for a while (other sites on that PC keep running):
```bash
powershell -ExecutionPolicy Bypass -File <site folder>/stop.ps1
```
Turn it back on:
```bash
powershell -ExecutionPolicy Bypass -File <site folder>/start.ps1
```
Put a new version live (from a `dashboard-v2` folder that is on the latest `main` and has had `npm ci`):
```bash
powershell -ExecutionPolicy Bypass -File <site folder>/update.ps1 -From <path to dashboard-v2>
```
It has no downtime, and stops without changing anything if the build fails.

## What recovers by itself

Tested on 25 Nov by breaking it on purpose (one run each):

| What breaks | Last failed answer after the break |
|---|---|
| Server crashes | 2 s |
| Server hangs | 37 s |
| One tunnel copy dies | one slow answer, about 5 s |
| One tunnel copy hangs | none |
| Both tunnel copies die | about 5 s |
| Both tunnel copies hang | 58 s |
| Supervisor dies, or Windows stops the boot task (everything goes down with it) | up to 1 minute |

`stop.ps1` took 5 seconds and the site stayed off. Starting through the boot task works with nobody's session; **a real reboot has not been tested**.

**What does not recover by itself:** the PC is off or asleep, there is no power or internet, Cloudflare is down, or someone ran `stop.ps1`.

If it stays down: check the PC and the internet, read the end of `supervise.log`, then run `stop.ps1` and `start.ps1`.

## Down alert

The supervisor checks from the PC itself, so it cannot tell anyone when the PC is off. Cloudflare does:
a notification "cctv.shogunate.cc tunnel down" (Cloudflare > Notifications, type *Tunnel health alert*, set up 5 Dec 2026)
emails KaoPat when the project's tunnel goes **down**. It watches only this tunnel, so it fires when the PC is off,
the internet is down or the tunnel stopped. A short Wi-Fi drop can also send one; if the site opens again, nothing to do.

It does not see a hung server behind a working tunnel; the supervisor restarts that within about a minute.

A GitHub Actions check was tried first (5 Dec, PR #116) and removed: Cloudflare answers 403 to GitHub's servers.

## Taking it down after grading

Do this only when **the grade is final**. The exact steps and checks are in the full guide on that PC. In short:

1. **Delete the down alert** (Cloudflare > Notifications > "cctv.shogunate.cc tunnel down"), or it emails once the tunnel is gone. **Keep what you need.** Copy `site\data\snaps` (the videos, about 950 MB) if you want them. They can also be rebuilt with `python -m uv run python -m pipeline.snapshots`.
2. **See the list first:** `takedown.ps1` with no options changes nothing.
3. **Take it down:** `takedown.ps1 -Do`, in PowerShell opened as administrator. It stops the site, removes the Windows tasks, and deletes the tunnel and its secret. It cannot be undone.
4. **Remove the DNS name** `cctv` in Cloudflare by hand, and nothing else.
5. **Delete the site folder.**
6. **Check** that https://cctv.shogunate.cc no longer opens and the PC's other sites still do.
7. **Tidy up:** remove the link from GitHub issue #92, the slides and the README if it was added there.
Only want to pause it, for example between submission and grading? Use `stop.ps1`. It also stays off after a reboot until you run `start.ps1`.
