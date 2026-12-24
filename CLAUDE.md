# GroveMinder

A reusable, themable template for a personal booking and availability site: a public page where
visitors check availability and send a booking, question, rate or reference form, and a
password-protected admin panel where the operator manages it all. Static HTML/CSS/JS with no build
step, Firebase (Firestore + Auth) behind the admin panel, and four small PHP endpoints for email,
calendar push and iCal sync. A real site is a small "theme" repo (`site-config.js` plus images) laid
over this product at deploy time; this repo itself deploys the demo ("Wren's Garden Care") to
metacrystal.com/groveminder. Released as annotated tags up to `v1.5.0` (2026-12-23, security review fixes).

The user works in **Windows PowerShell 5.1**, never bash or WSL. Commands in docs use that syntax
(no `&&`, no `export`, no `~/`). The only exception is the PHP test runner, which is a bash script
run through Git Bash, as shown below.

## Build, run, test

There is no build. The pages load `site-config.js` and `site-core.js` from `<head>` and talk to
Firebase directly.

Preview the demo locally (Python serves a temporary copy at `http://localhost:8080/`; admin at
`/admin.html`, no login needed, nothing leaves the browser):

```powershell
.\tools\preview.ps1
```

Preview a theme repo laid over the product, or this folder's own `site-config.js`:

```powershell
.\tools\preview.ps1 -Theme ..\my-site
```

```powershell
.\tools\preview.ps1 -Site
```

PHP is never run in the preview, so emails and calendar sync do not work there.

### Tests (all pass on `master` at `v1.5.0`, 2026-12-23)

| Suite | Command (repo root) | Needs | Covers |
|---|---|---|---|
| PHP checks (611 on 2026-12-23, plus 348 calendar, 68 reminder, 58 busy and 96 sms unit checks; B46c) | `bash tests/php/run.sh` | PHP, Python, curl, Git Bash | All four endpoints under `php -S`, Firestore pointed at a closed port, mail to a local SMTP sink |
| CSP hashes | `Set-Location tests; npm run test:csp; Set-Location ..` | Node | The sha256 hash list in each page's CSP `<meta>` matches its inline `<script>` blocks |
| Firestore rules (89) | `Set-Location tests; npm run test:rules; Set-Location ..` | Node, Firebase CLI, a JDK | Every rule in `firestore.rules` under the emulator, a pass and a fail case each, plus empty-string and wrong-type optional fields |
| Pages (505) | `Set-Location tests; npm run test:pages; Set-Location ..` | Node | `index.html` and `admin.html` in jsdom, demo mode, no network; a `todo` test would mark a known bug not yet fixed (none left since phase 10) |
| Tools (15: setup and mutation runner, 1 skipped on Windows) | `Set-Location tests; npm run test:setup; Set-Location ..` | Node, Windows PowerShell, Git Bash | `tools/setup.ps1` on scratch theme folders with a fake `firebase.cmd` (skipped off Windows); `tests/mutate.mjs` restores files and kills the whole check tree on a timeout (B22; the SIGTERM case is skipped on Windows) |

Page function coverage: `npm run coverage:pages` in `tests` (lists functions no test reaches).
Mutation check: `npm run test:mutations` in `tests` applies each entry of `tests/mutations.json`
(page ones to a scratch copy, rules and PHP ones in place and restored) and fails if a suite still
passes. It needs everything the suites need and takes a long time; `MUT_JOBS` sets the parallel page
runs. If port 8099 or 2525 is busy, set `$env:PHP_TEST_PORT` / `$env:SMTP_PORT` before `run.sh`.
`npm run check:mutations` (B47) runs nothing and lists the entries whose `find` no longer occurs exactly once.

Before the rules tests, once per shell (`npm install` in `tests` the first time):

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot"
```

After editing any inline `<script>` in `index.html` or `admin.html`, rewrite the CSP hashes, or the
page refuses to run its own scripts:

```powershell
node tools/csp-hashes.mjs
```

Unit checks for the calendar helpers (`php tests/php/calendar_unit.php .`) run as part of
`run.sh`. The rules tests use the `demo-groveminder` project id against the emulator on port 8085
(`firebase.json`); nothing reaches a live project.

### Deploy

Push to `master` runs `.github/workflows/deploy.yml`, which calls `tools/deploy.sh` in demo mode
(uploads `site-config.demo.js` as `site-config.js`, removes the PHP from the server). Theme repos
copy `theme-template/deploy.yml`, pin this repo at a commit SHA, and run the same script in site
mode. Do not change the deploy files or GitHub secrets as part of routine work.

## Doc map

The map is `docs\DOC-MAP.md`: files, key symbols and line ranges. Search it for a symbol or heading, then read that range.

Sections: Configuration and shared logic; Public site: `index.html`; Admin panel: `admin.html`` before `loadPendingSubmissions`, "Show older bookings" and "Show more submissions" handlers before `renderBookingList`; B28 added about 150 lines in the iCal sync block, so rows after it drift by up to 190 more: search the symbol); PHP endpoints; Firestore; Tests and tools; Docs; Conventions worth knowing.

## Design context

Users, brand, look and the accessibility bar are in `.impeccable.md`. Read it before UI work.
