# Overhaul state

Shared ledger for the ten-session overhaul of GroveMinder. Every session reads this first and
updates it last. Phases 1-9 each work on `overhaul/phase-N`, cut from the previous phase's branch
(phase 1 from `master` at `b8fb94f`). Nobody pushes or merges until phase 10 (`/land`).

Started 2026-11-07. Repo: `F:\dev\groveminder`. The user works in Windows PowerShell 5.1.

## Phases

| # | Phase | Status | Branch |
|---|---|---|---|
| 1 | Map | done | `overhaul/phase-1` |
| 2 | Bug hunt | todo | |
| 3 | Tests | todo | |
| 4 | Security | todo | |
| 5 | Clean-up | todo | |
| 6 | UI | todo | |
| 7 | Simulation or game balance | todo | |
| 8 | Research | todo | |
| 9 | Wrap-up | todo | |
| 10 | Land | todo | |

## Applicability (decided in phase 1)

- Phase 6 (front end): **applies**. The product is a website: `index.html` (public) and `admin.html`
  (admin panel). Run it with `.\tools\preview.ps1` (demo mode, no backend, admin needs no login).
- Phase 7 (simulation or game): **does not apply**. There is no simulation, game or balance system.
- Phase 8 (product with competitors): **applies**. GroveMinder is a reusable booking-site template
  for solo operators; comparable tools exist (Calendly, Acuity, Square Appointments, SimplyBook.me,
  Cal.com, Setmore, and WordPress booking plugins). The research should weigh them against a
  no-subscription, self-hosted, themable template.

## Baseline (phase 1, 2026-11-07)

- All three suites pass on `master`: PHP checks 88/88, CSP hashes current, Firestore rules 36/36.
- The rules tests need `$env:JAVA_HOME` set to a JDK; `C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot` works.
- `docs/security-review-2026-11-06.md` lists 17 findings, all fixed in code except two live settings
  (M3: enforce App Check per site; L11: restrict the web API key). Phase 4 should start from it.
- Size: about 8.6k lines excluding `tests/package-lock.json` and `node_modules`. The two pages hold
  most of it (`admin.html` 2027, `index.html` 1530); the PHP is 840 lines over four files.

## Phase log

### Phase 1: Map (done, 2026-11-07)

- Rewrote `CLAUDE.md`: what the project is, how to preview, test and deploy (PowerShell 5.1
  syntax), a doc map of every area with file paths and line ranges for the key symbols, and the
  conventions worth knowing. The existing Design Context section was kept verbatim at the end.
  `.impeccable.md` was left as it was (it still equals the Design Context section alone).
- Choice made without asking: the map was built directly with searches rather than a fan-out
  workflow, because the repo is small enough (about 8.6k lines) that workers would have cost more
  than they saved. No source file was changed.
- For phase 2: the natural areas are (a) `index.html` script 2 (forms, calendar, config render),
  (b) `admin.html` config/auth/save paths, (c) `admin.html` calendar, sync and bookings,
  (d) `mailer.php` + `hp-lib.php`, (e) `cal-push.php` + `ical-proxy.php`, (f) `demo-firebase.js`,
  (g) `firestore.rules`. Line ranges are in the CLAUDE.md doc map. There are no JS tests at all
  for the pages, so JS bugs can only get regression tests through phase 3's choice of a runner
  (note it for phase 3 rather than inventing one in phase 2 unless it is trivial).

## Open notes for later phases

- Inline scripts in both pages are hash-listed in a CSP `<meta>`; any edit to them must be followed
  by `node tools/csp-hashes.mjs`, and `npm run test:csp` in `tests` checks it.
- Do not touch `.github/workflows/deploy.yml`, `theme-template/deploy.yml`, `tools/deploy.sh` or
  the GitHub secrets as part of a phase; log deploy findings instead.
- `tests/package-lock.json` shows as modified under some line-ending settings; it is noise, discard it.
