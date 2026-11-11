# Overhaul state

Shared ledger for the ten-session overhaul of GroveMinder. Every session reads this first and
updates it last. Phases 1-9 each work on `overhaul/phase-N`, cut from the previous phase's branch
(phase 1 from `master` at `b8fb94f`). Nobody pushes or merges until phase 10 (`/land`).

Started 2026-11-07. Repo: `F:\dev\groveminder`. The user works in Windows PowerShell 5.1.

## Phases

| # | Phase | Status | Branch |
|---|---|---|---|
| 1 | Map | done | `overhaul/phase-1` |
| 2 | Bug hunt | done | `overhaul/phase-2` |
| 3 | Tests | done | `overhaul/phase-3` |
| 4 | Security | done | `overhaul/phase-4` |
| 5 | Clean-up | done | `overhaul/phase-5` |
| 6 | UI | done | `overhaul/phase-6` |
| 7 | Simulation or game balance | skipped | not applicable (phase 1: no simulation or game) |
| 8 | Research | done | `overhaul/phase-8` |
| 9 | Wrap-up | done | `overhaul/phase-9` |
| 10 | Land | done | merged into `master` (`d467390`), tag `v1.3.0`; phase branches deleted |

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

### Phase 2: Bug hunt (done, 2026-11-07)

- Seven hunters (one per phase 1 area, all five bug classes each) reported 43 findings; skeptics
  confirmed 42 and refuted 1 (d5). Seven duplicates were fixed once, so 35 fixes landed across both
  pages, `demo-firebase.js` and all four PHP files. `docs/overhaul-findings.md` has the refuted one,
  the three fixed only in a minimal form (c5, c9, e1) and the hunters' notes.
- Choices made without asking: 7 hunters and 9 skeptic batches instead of 35 hunters, and 3 Sonnet
  fixers with the demo fixes done by hand, to stay under 20 agents. Every PHP fix has a check in
  `tests/php/run.sh` or `calendar_unit.php`. Suite at the commit: PHP 102/0, unit 96/0, CSP
  current, rules 36/36. Port 8099 was held by another project's server, so run.sh ran with
  `$env:PHP_TEST_PORT = 8110` set (run.sh reads it; the default stays 8099).
- For phase 3: the page fixes have no tests because no JS runner exists. Pick one and cover a1-a6
  and g6 (`index.html`), b1-b7, g3 and c2-c9 (`admin.html`), f1 and f4 (`demo-firebase.js`); the
  findings file lists them. Also add a rules test for optional fields sent as empty strings, which
  is what the pages send. The CLAUDE.md line ranges for the pages and PHP have drifted (both pages
  grew by about 60-100 lines); phase 9 refreshes them, search by symbol until then.

### Phase 3: Tests (done, 2026-11-07)

- Picked node:test + jsdom running both pages in demo mode (`tests/pages`, `npm run test:pages`).
  Page functions reached by a test went from 79 to 228 of 230 counted. Every page fix from phase 2 and the empty-string
  rules case now has a test. Suite at the commit: PHP 196/0, CSP current, rules 58/58, pages 285 (4 todo).
- Choices made without asking: one worker per module with the GM_ROOT scratch copy so mutations never
  touch the checkout, and a mutation runner (`tests/mutate.mjs`, 113 entries, all killed). Eight
  bugs the tests turned up were logged in the findings file, not fixed, four of them as `todo` tests.
- For phase 4: `npm audit` in `tests` shows 5 high in `@grpc/grpc-js` via firebase (dev only).
  Also see the invalid UTF-8 strings in `cal-push.php` (lines 198, 208, 306), the dead 502 branch in
  `ical-proxy.php`, and the favicon null-context throw in `site-core.js`.

### Phase 4: Security (done, 2026-11-08)

- Seven area reviewers and a skeptic each: 16 confirmed findings fixed with checks (mailer, hp-lib,
  cal-push, ical-proxy, admin iCal POST), 7 refuted, plus the four phase 3 bugs and the grpc-js audit
  (an `overrides` entry). Suite at the commit: PHP 218/0 (unit 223), CSP current, rules 58/58, pages 286 (4 todo).
- Choices made without asking: one Sonnet worker for cal-push and ical-proxy; repo-1 (theme template
  pins a tag) logged, not changed, as a deploy file; M3 and L11 left as live settings. 17 mutation
  entries added (130 in all), every one killed. No mutation for the UTF-8 fix (an invalid byte cannot be written in JSON).
- For phase 5: `known()` in `calendar_unit.php` is now unused; `gm_ip_is_public()`/`gm_resolve_host()`
  live in `hp-lib.php`. Optional hardening logged: `.limit()` on admin queries, signal handlers in `mutate.mjs`.

### Phase 5: Clean-up (done, 2026-11-11)

- Five area finders, a skeptic and a Sonnet fixer each (15 agents): 34 safe simplifications applied over 14 files
  (dead CSS and functions incl. `updateBookingStatus()` and `known()`, helpers `setBookingStatus()`, `noteHtml()`,
  `showPendingEmptyIfNone()`, `xpathFor()`, `caldavStepError()`, `THEME_VARS`). Suite: PHP 218/0, CSP current, rules 58/58, pages 285 (4 todo; one test went with `updateBookingStatus()`).
- Choices made without asking: fixers could not edit `tests/mutations.json`, so items that would retarget an entry
  (admin-12, php-11) were deferred; entry #91, skipped since phase 4 as it matched twice, now matches once (130 apply).
- For phase 6: index-4 (ref form label drift, no `.catch`) and the inline `style=` attributes are logged in the findings
  file. For phase 9: CLAUDE.md still lists `updateBookingStatus()` and lacks the new helpers; the page test count is 285.

### Phase 6: UI (done, 2026-11-11)

- Screenshots of both pages and every admin tab at 360/768/1280 px, before and after (Playwright). Fixed ui-1..ui-10 in the findings file:
  demo bar covering the nav and admin header (`--gm-bar-h`), button contrast (`--primary-dark` on accent), admin phone header, ref form (index-4), keyboard star picker, fonts, focus rings, faint text, tap target, and inline styles/colours to classes and tokens (index-14, admin-13). Suite: PHP 218/0, CSP current, rules 58/58, pages 286 (283 pass, 3 todo).
- Choices made without asking: Playwright MCP instead of the hidden built-in pane; two Sonnet Agent workers instead of a Workflow; `admin.html` and `index.html` are LF in this checkout (not CRLF); nine `style="display:none"` left in admin where JS toggles them. Logged, not fixed: ui-11 (phone tab bar scrolls), ui-12 (delete-as-spam), ui-13, ui-14.
- For phase 9: CLAUDE.md says both pages are CRLF (they are LF) and lists 286 pages tests with 4 todo (now 3); new tokens `--line`, `--line-strong`, `--on-dark`, `--on-dark-soft`, `--glass` and the admin utility classes (`.ctl`, `.note`, ...) are not in the doc map; line ranges in both pages have drifted.

### Phase 8: Research (done, 2026-11-11)

- Wrote `docs/research.md`: about 35 comparable tools in four segments (scheduling links, salon-style booking apps, home-service software, builders/plugins/self-hosted), solo-tier pricing tables, what they do better, where GroveMinder is ahead, 17 ranked features plus a "not worth building" list, and 64 cited sources. No code changed, so the suite was not re-run (it stands as phase 6 left it).
- Choices made without asking: five parallel Sonnet research agents (one per segment plus one on outcome evidence) instead of a Workflow; prices the vendor page did not show (Square US, Setmore Pro, Squarespace Scheduling, Amelia, YouCanBookMe, Microsoft Bookings, Yardbook) are marked "not confirmed" rather than filled in from third parties; Cal.com's April 2026 move to closed source ("Cal.diy") confirmed by its own blog plus one news source.
- For phase 9: add `docs/research.md` to the CLAUDE.md Docs table; the top of its ranked list (fast replies with one-click confirm, day-before email reminder, review request to Google, cancellation/deposit note, payment link, JSON-LD) can feed the summary's top-ten list. Items 1, 2 and 13 need a scheduler or signed email links and want their own security review.

### Phase 9: Wrap-up (done, 2026-11-11)

- Refreshed every CLAUDE.md doc map range against the code and fixed the drift (helpers added/removed, LF not CRLF, 3 todo, new tokens and utility classes, settings tab order, new docs); tokens copied into `.impeccable.md` (still identical); wrote `docs/overhaul-summary.md` (per phase, what was left, top ten next). Suite on `overhaul/phase-9`: PHP 218/0 (unit 223), CSP current, rules 58/58, pages 286 (283 pass, 3 todo).
- Choices made without asking: no Workflow (doc-only work, small enough to do directly); `known()` is still in `calendar_unit.php:200` despite the phase 5 note, logged in the summary rather than removed in a docs phase; PHP suite run with `PHP_TEST_PORT=8110`.
- For phase 10: no code changed in phase 9; repo-1 (SHA pin in `theme-template/deploy.yml:35`) and the M3/L11 live settings are the first items in the summary's top-ten list and need the user's decision.

### Phase 10: Land (done, 2026-11-11)

- User's decisions: fix the three todo bugs now; leave every other item for the backlog; push, deploy and tag
  `v1.3.0`; delete the phase branches. Fixed a6 (`CONTACT_EMAIL` guard in `index.html` `applyConfig()`), g6
  (`data-date` on `#b-date` so `validateForm()` checks the format when the browser falls back to text) and the
  admin `DEFAULTS` aliasing (deep copy in `loadConfig()`) in `6d025b2`, with 3 new mutation entries (133, all killed).
- Suite on `overhaul/phase-9` at `6d025b2`: PHP 218/0 (unit 223), CSP current, rules 58/58, pages 286 (286 pass, 0 todo).
  Merged into `master` with `--no-ff` as `d467390` (same tree, so the suite was not re-run). Pushed `master` and tag
  `v1.3.0` (annotated, on `d467390`); deploy run 43110486996 succeeded.
- Smoke check of metacrystal.com/groveminder: all static files 200, `mailer.php`/`hp-lib.php` 404 as demo mode
  intends, the live `index.html` has the phase 10 changes, and both pages render in demo mode in Chrome with no console or CSP errors.
- Choices made without asking: the three fixes were done directly, not through a workflow or workers, because
  they were three small edits with tests already written. No worktrees or worker branches existed to clean up.

## Deferred

Chosen by the user on 2026-11-11 to leave for later (pick up with `/backlog`). IDs refer to
`docs/overhaul-findings.md`; research items to `docs/research.md`.

- **repo-1, pin the theme template to a SHA.** `theme-template/deploy.yml:35` pins the product with
  `ref: v1.0.0`, a movable tag; the README says to pin a commit SHA. Change it to `v1.3.0`'s commit
  (`d4673904cc69af5ddde0a93adfd8825aaa78c88c`). It is a deploy file, so it needs the user's yes.
- **Upgrade holly-poppins to v1.3.0.** Separate repo, still pinned at `b8fb94f` (v1.2.0). Bump its pin
  to the full SHA of `v1.3.0` and let its deploy run. The README has upgrade notes for v1.1.0 and v1.2.0 but
  none for v1.3.0 yet; add one (no config changes are needed, only the new pin).
- **M3 and L11, live settings.** Enforce App Check per site (M3) and restrict the web API key to the site's
  domains (L11) in the Firebase / Google Cloud console, for the demo and each real site; add both steps
  to the README setup list. See `docs/security-review-2026-11-06.md`.
- **tooling-9, `tools/csp-hashes.mjs --check` passes silently** if the CSP `<meta>` stops matching its
  pattern. Make it fail loudly and add a test; a silent pass would ship a page that blocks its own scripts.
- **`known()` unused** in `tests/php/calendar_unit.php:200`; the phase 5 note said it was removed, but it is still there. Delete it.
- **ui-11:** the admin tab bar scrolls sideways at 360 px (Testimonials and FAQ start off screen); a two-row
  or `<select>` layout is a design choice.
- **ui-12, "Delete as spam"** on booking cards: a new feature that deletes data; needs a design and a confirm step.
- **admin-14/15:** `.limit()` on the admin testimonials and bookings queries would cap memory but hide records
  unless paging is added; needs a UI decision.
- **ui-13:** the FAQ arrow glyph in `index.html` is about 2.7:1 contrast; decorative only.
- **Clean-ups held back as risky or tied to mutation entries:** admin-12 (`resetLoginBtn()` helper; retarget
  mutation b2), php-11 (`$lock` flag in `hp_data_dir()`; retarget its mutation), index-11 (`DEFAULTS` scalars),
  index-12/13 (merge qa/rates submit handlers; unify the two clocks in the bot check with PHP `elapsed`),
  shared-1..7 and 9..13 (duplicated helpers across pages, `site-core.js` and `demo-firebase.js`, demo UTC
  seed dates, rules repetition), php-6..10 (duplicated URL checks, IP helpers in `cal-push.php`, curl and
  JSON setup), tooling-3/4/8/10 (`mutate.mjs` restores only on SIGINT and on Windows kills only the `npm`
  wrapper; repeated storage prefix; duplicated inline-script regex). Details per ID in the findings file.
- **Residual security notes** (summary, "What was left"): who receives the email calendar push, CalDAV on
  shared hosts, and signal handlers in `mutate.mjs` (same as tooling-3).
- **c5, c9, e1:** fixed only in a minimal form in phase 2; fuller versions are described in the findings file.
- **Features 5-10 of the summary's top ten:** one-click confirm/decline with signed links, day-before reminder
  (needs a scheduler, shared with scheduled iCal import), Google review request, cancellation/deposit note
  and payment link per service, JSON-LD `LocalBusiness` markup, and a guided `tools/setup.ps1`.

## Open notes for later phases

- Inline scripts in both pages are hash-listed in a CSP `<meta>`; any edit to them must be followed
  by `node tools/csp-hashes.mjs`, and `npm run test:csp` in `tests` checks it.
- Do not touch `.github/workflows/deploy.yml`, `theme-template/deploy.yml`, `tools/deploy.sh` or
  the GitHub secrets as part of a phase; log deploy findings instead.
- `tests/package-lock.json` changed for real in phase 3 (jsdom added for the page tests); after that,
  a lockfile diff with no `package.json` change is line-ending noise and can be discarded.
