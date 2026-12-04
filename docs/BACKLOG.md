# Backlog

The shared ledger for `/backlog`: every session reads it first and writes to it last. Built on
2026-12-04 from the "Deferred" list in `docs/overhaul-state.md`, the logged and deferred rows of
`docs/overhaul-findings.md`, the top ten in `docs/overhaul-summary.md` and the ranked features in
`docs/research.md` (section 5). Duplicates across those files are merged into one row.

How a batch works: take the first `todo` row, cut `backlog/<id>` from `master`, do it with tests,
run all four suites, merge with `--no-ff`, delete the branch, push, then mark the row `done` with the
date and three lines on what changed. Up to three rows per session. Do not release or deploy.

Constraints every row keeps:
- **holly-poppins** (`F:\dev\holly-poppins`) is a theme of this product. New `SITE_CONFIG` keys must
  be optional with a safe default, no existing key may change meaning, and the four PHP endpoints must
  keep accepting what today's pages send. A theme with an old `site-config.js` must still work.
- Deploy files (`.github/workflows/deploy.yml`, `theme-template/deploy.yml`, `tools/deploy.sh`) and the
  GitHub secrets are not touched without Nick's yes.
- A row that changes the data model or who may do what (new Firestore fields with rules, new ways into
  admin actions, deleting data) starts with a short design written under the row's id in
  `docs/backlog-designs.md`; the session then marks the row `needs-decision` and moves on. Code follows
  only after Nick approves.
- After editing an inline `<script>` in either page, run `node tools/csp-hashes.mjs`.

Sources: **st** = `overhaul-state.md` Deferred, **fi** = `overhaul-findings.md` (by id), **su** =
`overhaul-summary.md` top ten (by number), **re** = `research.md` section 5 (by number).
Size: S under an hour, M a session, L several sessions. Value: 3 high, 1 low.

| Id | Item | Source | Size | Value | Status |
|---|---|---|---|---|---|
| B1 | `tools/csp-hashes.mjs --check` fails loudly (non-zero, named page) when a CSP `<meta>` or the inline-script pattern stops matching; add a test | fi tooling-9, su 4, st | S | 3 | todo |
| B2 | README setup list: add the two live-console steps, enforce App Check (M3) and restrict the web API key to the site's domains (L11) | fi M3/L11, su 2, st | S | 3 | todo |
| B3 | README upgrade note for v1.3.0 (no config changes, new pin only), next to the v1.1.0 and v1.2.0 notes | st | S | 3 | todo |
| B4 | Reply-time promise: `booking_visitor` default text states the expected reply window, from an optional `copy` key with a default | re 1 (first half), su 5 | S | 3 | todo |
| B5 | Cancellation policy and deposit note: optional `copy` text shown on the booking form and in the confirmation mail, optional "deposit requested" line using the payment handles | re 4, su 8 | S | 3 | todo |
| B6 | Optional payment link per service (e.g. Stripe Payment Link URL) set in admin services, shown after a booking is confirmed; rules accept the new field (design first) | re 5, su 8 | S | 3 | todo |
| B7 | `LocalBusiness`/`Service` JSON-LD built from `SITE_CONFIG` in `index.html` (check `csp-hashes.mjs` skips `application/ld+json`), plus a README step for the Google Business Profile appointment link with UTM tags | re 6, su 9 | S | 3 | todo |
| B8 | Pin `theme-template/deploy.yml:35` to a commit SHA instead of the movable tag `v1.0.0`. Recommend: pin the SHA of the release cut after this backlog (or `v1.3.0`, `d4673904cc69af5ddde0a93adfd8825aaa78c88c`, if that comes first). Deploy file: needs Nick's yes | fi repo-1, su 1, st | S | 3 | needs-decision |
| B9 | Turn on M3 (App Check enforcement) and L11 (API key restriction) in the Firebase / Google Cloud console for the demo and holly-poppins. Console work only Nick can do; B2 documents the steps | fi M3/L11, su 2, st | S | 3 | needs-decision |
| B10 | Bump holly-poppins' product pin from `b8fb94f` (v1.2.0) to the latest release SHA and let its deploy run. Separate repo and a live deploy: needs Nick's yes. Recommend: do it once, after the release that follows this backlog | st | S | 3 | needs-decision |
| B11 | Post-job review request: optional `googleReviewUrl` in `SITE_CONFIG`, a "job done" button on confirmed bookings, a new template and `FORMS` entry; sent to every client, no screening by sentiment | re 3, su 7 | M | 3 | todo |
| B12 | Guided setup: `tools/setup.ps1` checklist (Firebase project, rules deploy, admin uid, secrets, theme repo) with `-WhatIf` and a test, plus a first-run panel in admin that flags missing settings | re 9, su 10 | M | 3 | todo |
| B13 | One-click confirm or decline from the admin email: signed, single-use, expiring links that are safe to fetch twice (mail scanners), with their own security review (design first) | re 1, su 5 | L | 3 | todo |
| B14 | Day-before reminder email for confirmed bookings with a "need to change?" reply line: a timer (host cron recommended) calling a new admin-only PHP endpoint, new template; scheduler shared with B30 (design first) | re 2, su 6 | L | 3 | todo |
| B15 | Admin tab bar at 360 px: five tabs scroll sideways. Recommend wrapping to two rows under 600 px (keeps one tap per tab, no `<select>`) | fi ui-11, su next | S | 2 | todo |
| B16 | CSV export of bookings, testimonials and settings from the admin panel (a backup and proof of ownership) | re 8, su next | S | 2 | todo |
| B17 | Privacy notice template and a data-request how-to (access and erasure within one month); first check what App Check / reCAPTCHA sets before claiming no cookie banner is needed; footer link | re 7, su next | S | 2 | todo |
| B18 | Retry button for a failed calendar push on a confirmed booking, driven by the stored `calPushed: false` | fi c5 | S | 2 | todo |
| B19 | Optional `timezone` in `SITE_CONFIG` used by the calendar push instead of the browser's zone (fallback stays) | fi e1 | S | 2 | todo |
| B20 | Email calendar push: take the recipient from the saved settings or the secrets file, not from what the admin page posts (last browser-chosen recipient) | fi phase 4 residual, st | S | 2 | todo |
| B21 | `.ics` output: fold lines at 75 octets (RFC 5545 SHOULD) in `makeIcal()`; add a unit check | fi phase 2 hunters' note | S | 2 | todo |
| B22 | `tests/mutate.mjs`: restore files and remove `gm-mut` scratch folders on SIGTERM, SIGHUP, SIGBREAK and uncaught errors, and kill the whole process tree on Windows timeouts | fi tooling-3, tooling-4, st | S | 2 | todo |
| B23 | Demo seed dates: `day(n)` in `demo-firebase.js` builds dates in UTC, so near midnight the demo's dates shift a day; use local dates | fi shared-7 | S | 2 | todo |
| B24 | WCAG 2.2 AA pass across all five themes (24 px targets 2.5.8, accessible login 3.3.8, contrast per preset), plus an optional accessibility statement template; folds in the FAQ arrow contrast (ui-13) | re 16, fi ui-13 | S | 2 | todo |
| B25 | Locale for dates and month names (`Intl.DateTimeFormat` with an optional `locale` key) in both calendars, and `COPY_DEFAULTS` ready for translation | re 15 | M | 2 | todo |
| B26 | "Delete as spam" on booking cards, with a confirm step (deletes data; design first) | fi ui-12, phase 4 residual | M | 2 | todo |
| B27 | `.limit()` with paging on the admin testimonials and bookings queries, so memory is capped without hiding records | fi admin-14, admin-15, su next | M | 2 | todo |
| B28 | iCal import: expand `RRULE` recurring events into dates (today they are only counted), with a cap per event | fi c9 | M | 2 | todo |
| B29 | Per-service intake questions defined in admin and shown on the booking form; rules accept a bounded `answers` map (design first) | re 10 | M | 2 | todo |
| B30 | Scheduled iCal import so busy dates block themselves, reusing the `ical-proxy.php` checks server side; same timer as B14 (design first) | re 13 | M | 2 | todo |
| B31 | Recurring request (weekly / fortnightly / monthly) on the booking form, shown on the admin card and sent as an `RRULE` in the calendar push (design first) | re 11 | M | 2 | todo |
| B32 | Part-of-day availability (morning / afternoon / all day) per date, instead of whole days only (data model change; design first) | re 12 | L | 2 | todo |
| B33 | Quote reply to a rate request: the operator answers with a price and the visitor accepts it as a booking (design first) | re 14 | L | 2 | todo |
| B34 | Delete the unused `known()` in `tests/php/calendar_unit.php:200` | st | S | 1 | todo |
| B35 | `resetLoginBtn()` helper in the admin login handler; retarget mutation entry b2 | fi admin-12, st | S | 1 | todo |
| B36 | Drop the always-true `$lock` flag in `hp_data_dir()`; retarget its mutation entry | fi php-11, st | S | 1 | todo |
| B37 | Bot check: unify the two clocks the 3-second check reads in `index.html`, in step with the PHP `elapsed` check | fi index-13, st | S | 1 | todo |
| B38 | Merge the near-identical qa and rates submit handlers in `index.html` (both error paths covered by tests first) | fi index-12, st | S | 1 | todo |
| B39 | Tooling dedupe: one `groveminder-demo:` storage prefix constant, one inline-script regex shared by `csp-hashes.mjs` and `coverage.mjs` | fi tooling-8, tooling-10, st | S | 1 | todo |
| B40 | Demo dead code: the placeholder that does nothing and the `addBanner` `DOMContentLoaded` fallback that never runs | fi shared-9, shared-13 | S | 1 | todo |
| B41 | CalDAV host check: an option to require the exact host rather than any host under one registrable domain (shared-hosting subdomains) | fi phase 4 residual, st | S | 1 | todo |
| B42 | Check libcurl's PUT-body behaviour when a CalDAV server redirects; fix and test if the body is lost | fi phase 2 hunters' note | S | 1 | todo |
| B43 | Remove the `DEFAULTS` scalar keys in `index.html` that `loadConfig()` always overwrites (kept today as shape documentation; replace with a comment) | fi index-11, st | S | 1 | todo |
| B44 | Share the duplicated page helpers (`esc`/`escHtml`, `localIso`, `DEFAULTS`, `publicService` in the demo seed) through `site-core.js`; CSP review | fi shared-1..4, st | M | 1 | todo |
| B45 | PHP dedupe: URL checked twice in `ical-proxy.php`, contact lines built three times in `mailer.php`, JSON and curl setup repeated; leave php-7 (the `cal-push.php` IP helpers) unless the SSRF path is re-reviewed | fi php-6, php-8..10, st | M | 1 | todo |
| B46 | SMS reminders through the operator's own Twilio (or similar) account, off by default; needs B14 first (design first) | re 17 | L | 1 | todo |

Not carried over, as decided in the findings: shared-5 (`document.title` in `site-core.js`, theme repos
may rely on it), shared-6 (`applyTheme()` `overrides`, public API for themes), shared-10/11 (rules
repetition, security-sensitive for no gain), php-7 on its own (see B45). Research section 5's "not worth
building" list stays out.

## Splitting the L rows

**B13, one-click confirm or decline.** (1) Design and security review in the style of
`docs/security-review-2026-11-06.md`: token format (HMAC over booking id, action and expiry with a
server-side key in the secrets folder), single use, expiry, and a GET that only shows a confirm page so
a mail scanner's fetch changes nothing. (2) The endpoint and token check in PHP, with tests in
`run.sh`. (3) Links in the `booking_admin` mail and the status write, with page and mutation tests.

**B14, day-before reminder.** (1) Design the timer shared with B30: a host cron job calling an
admin-only PHP endpoint with a key from the secrets folder, how a theme turns it on, and what happens
when it does not run. (2) The endpoint that finds tomorrow's confirmed bookings, sends each once and
records `remindedAt`, with PHP tests. (3) The template, the admin setting to switch it on, and the README
setup step.

**B32, part-of-day availability.** (1) Design the `availableDates` shape so an old list of plain dates
still reads as "all day" (holly-poppins keeps working). (2) Admin calendar: set a part per date. (3)
Public calendar and booking form: choose a part; rules and booking fields. (4) Calendar push uses the
part for event times.

**B33, quote reply.** (1) Design the quote record, who may write it, and the visitor's accept step
(likely a signed link, sharing B13's token code). (2) Admin: answer a rate request with a price. (3)
The quote email and the accept page that creates a booking. (4) Tests and mutation entries.

**B46, SMS reminders.** (1) Design the provider settings in the secrets file and the opt-in on the
booking form. (2) Send path in PHP behind B14's timer. (3) Admin setting and README; off by default.
