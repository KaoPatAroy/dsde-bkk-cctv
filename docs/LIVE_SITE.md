# The live site: how to run it and how to take it down

**https://cctv.shogunate.cc** = dashboard v2, full version with the day videos. Live since 25 Nov 2026.
It runs on KaoPat's PC. Only KaoPat can manage it. Anyone with the link can open it, so share it only with the team and graders.

## How it works

```
visitor -> Cloudflare (cctv.shogunate.cc) -> tunnel "dsde-cctv" (2 copies) -> serve.mjs on 127.0.0.1:5190 -> site\ folder
```

Everything is in `C:\Users\KaoPat\cctv-site`:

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

Outside that folder:

| Where | What |
|---|---|
| Cloudflare | tunnel `dsde-cctv` (`72fd8b5d-57df-4934-83f7-ff4931d6e193`) and the DNS name `cctv` in `shogunate.cc` |
| Windows Task Scheduler | `CctvDashboardAtBoot` (runs the supervisor, also with nobody logged in); `CctvDashboardKeepAlive` (every minute and at login: starts it again if it died) |
| `C:\Users\KaoPat\.cloudflared\` | `72fd8b5d-57df-4934-83f7-ff4931d6e193.json`, the tunnel's secret. Never share or commit it |

> **Never touch** `C:\cloudflared\config.yml`, the Windows service `Cloudflared`, or the tunnel `payment-verifier`.
> They run shogunate.cc and the payment site, not this project.

## Daily use

Is it up?
```bash
curl.exe -sI https://cctv.shogunate.cc/
```
`200 OK` on the first line = up.

Turn it off for a while (other sites keep running):
```bash
powershell -ExecutionPolicy Bypass -File C:/Users/KaoPat/cctv-site/stop.ps1
```
Turn it back on:
```bash
powershell -ExecutionPolicy Bypass -File C:/Users/KaoPat/cctv-site/start.ps1
```
Put a new version live (from a `dashboard-v2` folder that is on the latest `main` and has had `npm ci`):
```bash
powershell -ExecutionPolicy Bypass -File C:/Users/KaoPat/cctv-site/update.ps1 -From <path to dashboard-v2>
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

## Taking it down after grading

Do this only when **the grade is final**, in this order.

1. **Keep what you need.** Copy `site\data\snaps` (the videos, about 950 MB) if you want them. They can also be rebuilt with `python -m uv run python -m pipeline.snapshots`.
2. **See the list first.** This changes nothing:
   ```bash
   powershell -ExecutionPolicy Bypass -File C:/Users/KaoPat/cctv-site/takedown.ps1
   ```
3. **Take it down.** This stops the site, removes the Windows tasks, and deletes the tunnel and its secret. It cannot be undone; a new tunnel would be needed to go live again.
   ```bash
   powershell -ExecutionPolicy Bypass -File C:/Users/KaoPat/cctv-site/takedown.ps1 -Do
   ```
   Use PowerShell **opened as administrator**: the task `CctvDashboardAtBoot` was made as administrator and can only be removed that way.
   If the site does not stop fully, the script ends there and deletes nothing.
4. **Remove the DNS name by hand.** Cloudflare dashboard > `shogunate.cc` > DNS > Records > delete **only** the CNAME named `cctv`.
5. **Delete the folder** `C:\Users\KaoPat\cctv-site`.
6. **Check:**

   | Check | Must be |
   |---|---|
   | https://cctv.shogunate.cc | does not open |
   | https://shogunate.cc | still opens |
   | Cloudflare > Zero Trust > Networks > Tunnels | no `dsde-cctv`; `payment-verifier` still healthy |
   | Task Scheduler | no task starting with `CctvDashboard` |
   | `C:\Users\KaoPat\.cloudflared\` | no `72fd8b5d-…json` |

7. **Tidy up:** remove the link from GitHub issue #92, the slides and the README if it was added there.

Only want to pause it, for example between submission and grading? Use `stop.ps1`. It also stays off after a reboot until you run `start.ps1`.
