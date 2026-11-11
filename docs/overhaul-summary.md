# Overhaul summary

The ten-session overhaul of GroveMinder ran from 2026-11-07 to 2026-11-11. Phases 1-9 each worked on
`overhaul/phase-N`, cut from the one before (phase 1 from `master` at `b8fb94f`). Phase 10 (`/land`)
merges, pushes and releases. The ledger is `docs/overhaul-state.md`. Details of every finding are in
`docs/overhaul-findings.md`, and the market research is in `docs/research.md`.

## Where the suites stand

| | Start (`master`, phase 1) | End (`overhaul/phase-9`) |
|---|---|---|
| PHP checks | 88 | 218, plus 223 unit checks |
| CSP hashes | current | current |
| Firestore rules | 36 | 58 |
| Page tests (jsdom) | none | 286: 283 pass, 3 `todo` for known bugs |
| Mutation entries | none | 130, every one killed when last run (phase 4) |

## What changed, phase by phase

1. **Map** (2026-11-07). Rewrote `CLAUDE.md`: what the product is, how to preview, test and deploy in
   PowerShell 5.1, a doc map with line ranges, and the conventions. Decided phases 6 and 8 apply and
   phase 7 does not. No code changed.
2. **Bug hunt** (2026-11-07). Seven hunters reported 43 findings. Skeptics confirmed 42 and refuted
   one (d5). 35 fixes landed across both pages, `demo-firebase.js` and all four PHP files, each PHP
   fix with a check. c5, c9 and e1 were fixed only in a minimal form.
3. **Tests** (2026-11-07). Added a node:test + jsdom harness that runs both pages in demo mode.
   Page functions reached by a test went from 79 to 228 of 230. Added the mutation runner
   (`tests/mutate.mjs`) and the empty-string rules case. Eight bugs the tests found were logged,
   four of them as `todo` tests.
4. **Security** (2026-11-08). Seven reviewers, each with a skeptic, found 16 confirmed issues, all
   fixed with checks: mailer, `hp-lib.php`, `cal-push.php`, `ical-proxy.php` and the admin iCal POST.
   Seven claims were refuted. Four phase 3 bugs were fixed. A dev-only `@grpc/grpc-js` advisory was
   closed with an `overrides` entry. 17 mutation entries were added.
5. **Clean-up** (2026-11-11). Applied 34 safe simplifications over 14 files: dead CSS and functions
   were removed (`updateBookingStatus()` among them), and shared helpers were added
   (`setBookingStatus()`, `noteHtml()`, `showPendingEmptyIfNone()`, `xpathFor()`,
   `caldavStepError()`, `THEME_VARS`). The risky items were logged, not applied.
6. **UI** (2026-11-11). Took screenshots at 360, 768 and 1280 px, before and after. Fixed ui-1 to
   ui-10:
   - the demo bar covering the nav (`--gm-bar-h`);
   - button contrast;
   - the admin phone header;
   - the reference form;
   - a keyboard star picker;
   - fonts, focus rings, faint text and a tap target;
   - inline styles moved to tokens and utility classes (`--line`, `--on-dark`, `.ctl`, `.note`).
7. **Simulation or game balance**: skipped, because there is no simulation or game.
8. **Research** (2026-11-11). Wrote `docs/research.md`. It covers about 35 comparable tools in four
   segments, solo-tier pricing, where GroveMinder is ahead (no subscription, self-hosted, themable,
   no per-booking fee), 17 ranked features and 64 sources.
9. **Wrap-up** (2026-11-11). Refreshed every doc map range in `CLAUDE.md` against the code. Fixed
   the drift:
   - removed helpers and added the new ones;
   - LF, not CRLF;
   - 3 todo, not 4;
   - the new tokens and utility classes;
   - the settings tab order;
   - the new docs.

   Copied the new tokens into `.impeccable.md` and wrote this file. Re-ran all four suites. No code
   changed.

## What was left

- **Live settings** (cannot be fixed in code). M3: enforce App Check for each site. L11: restrict
  the web API key. Both are from `docs/security-review-2026-11-06.md`.
- **Deploy file.** repo-1: `theme-template/deploy.yml:35` pins the product to the movable tag
  `v1.0.0`, but the README says to pin a SHA. It was left alone because deploy files are out of
  scope.
- **Known bugs with `todo` tests.**
  - a6: the footer email type.
  - g6: the text-date fallback in `index.html`.
  - `DEFAULTS` aliasing in `admin.html` (`admin-content.test.mjs:319`).
- **Deferred clean-ups.**
  - admin-12 and php-11 would each need a `tests/mutations.json` entry retargeted.
  - index-11 is `DEFAULTS` scalars kept as shape documentation.
  - Risky items not applied: index-12 and 13; admin-14 and 15 (`.limit()` on admin queries, which
    needs paging); shared-1 to 7 and 9 to 13; php-6 to 10; tooling-3, 4, 8, 9 and 10.
- **UI.**
  - ui-11: the admin tab bar scrolls sideways at 360 px.
  - ui-12: "Delete as spam", a new feature that deletes data.
  - ui-13: a faint FAQ arrow glyph that is decorative only.
- **Residual security notes.**
  - The recipient of email calendar push.
  - CalDAV on shared hosts.
  - Signal handlers in `mutate.mjs`.
- **Small leftover.** `known()` in `tests/php/calendar_unit.php:200` is unused. The phase 5 notes say
  it was removed, but it is still there.

## Top ten things to do next

Ordered by value for effort. Items 1-4 are short fixes; items 5-10 are features from the research
ranking (`docs/research.md`, ranked list).

1. **Pin the theme template to a SHA** (repo-1). This is a one-line change to
   `theme-template/deploy.yml`. Make it by hand or during `/land`, because it is a deploy file.
2. **Turn on the two live settings** (M3, L11) for the demo and for each real site. Add the steps to
   the README's setup list.
3. **Fix the three `todo` bugs** (a6, g6, `DEFAULTS` aliasing). Each already has a failing test
   waiting to flip to pass.
4. **Make `tools/csp-hashes.mjs --check` fail loudly** if the CSP `<meta>` stops matching its pattern
   (tooling-9), and add a test. A silent pass here would ship a page that blocks its own scripts.
5. **One-click confirm or decline with the reply time shown** (research item 1). The research ties fast
   replies to more bookings. The links in the email need signed tokens and their own security
   review.
6. **A day-before reminder email** (research item 2). This needs a scheduler, for example a host
   cron job calling a PHP endpoint. Design it together with scheduled iCal import (research
   item 13), which needs the same scheduler.
7. **Ask for a Google review after a confirmed job** (research item 3), using the existing mail
   templates and a review link in the settings.
8. **A cancellation or deposit note and a payment link for each service** (research items 4-5). Both
   are mostly settings plus copy, with no new backend.
9. **JSON-LD `LocalBusiness` markup and a Google Business Profile link** (research item 6). This is
   cheap and helps the site show up in local search.
10. **Guided setup with `tools/setup.ps1`** (research item 9). It would walk a new operator through
    Firebase, the admin user, the rules and the theme repo. Setup is the biggest gap against hosted
    tools.

Next after those: a privacy notice, CSV export of bookings, the admin tab bar on phones (ui-11) and
`.limit()` with paging on admin queries (admin-14 and 15).
