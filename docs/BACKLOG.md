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
  `docs/backlog-designs.md`. Since 2026-12-04 (see Decisions) the session takes the design's
  recommendations as approved and builds it in the same go; the row is `needs-decision` only when the
  design has a fork its recommendation does not settle.
- After editing an inline `<script>` in either page, run `node tools/csp-hashes.mjs`.

Sources: **st** = `overhaul-state.md` Deferred, **fi** = `overhaul-findings.md` (by id), **su** =
`overhaul-summary.md` top ten (by number), **re** = `research.md` section 5 (by number), **sr** =
`security-review-2026-12-23.md` (by id).
Size: S under an hour, M a session, L several sessions. Value: 3 high, 1 low.

| Id | Item | Source | Size | Value | Status |
|---|---|---|---|---|---|
| B1 | `tools/csp-hashes.mjs --check` fails loudly (non-zero, named page) when a CSP `<meta>` or the inline-script pattern stops matching; add a test | fi tooling-9, su 4, st | S | 3 | done 2026-12-04 |
| B2 | README setup list: add the two live-console steps, enforce App Check (M3) and restrict the web API key to the site's domains (L11) | fi M3/L11, su 2, st | S | 3 | done 2026-12-04 |
| B3 | README upgrade note for v1.3.0 (no config changes, new pin only), next to the v1.1.0 and v1.2.0 notes | st | S | 3 | done 2026-12-04 |
| B4 | Reply-time promise: `booking_visitor` default text states the expected reply window, from an optional `copy` key with a default | re 1 (first half), su 5 | S | 3 | done |
| B5 | Cancellation policy and deposit note: optional `copy` text shown on the booking form and in the confirmation mail, optional "deposit requested" line using the payment handles | re 4, su 8 | S | 3 | done |
| B6 | Optional payment link per service (e.g. Stripe Payment Link URL) set in admin services, shown after a booking is confirmed; rules accept the new field (design first). Design in `docs/backlog-designs.md`: `services[].payLink` in `config/settings`, checked in `mailer.php` and sent as `{payLink}` in the confirmation only. Approved 2026-12-04 as recommended: public settings, any https host | re 5, su 8 | S | 3 | done 2026-12-04 |
| B7 | `LocalBusiness`/`Service` JSON-LD built from `SITE_CONFIG` in `index.html` (check `csp-hashes.mjs` skips `application/ld+json`), plus a README step for the Google Business Profile appointment link with UTM tags | re 6, su 9 | S | 3 | done 2026-12-04 |
| B8 | Pin `theme-template/deploy.yml:35` to a commit SHA instead of the movable tag `v1.0.0`. Recommend: pin the SHA of the release cut after this backlog (or `v1.3.0`, `d4673904cc69af5ddde0a93adfd8825aaa78c88c`, if that comes first). Deploy file: needs Nick's yes | fi repo-1, su 1, st | S | 3 | done 2026-12-08 |
| B9 | Turn on M3 (App Check enforcement) and L11 (API key restriction) in the Firebase / Google Cloud console for the demo and holly-poppins. Console work only Nick can do; B2 documents the steps | fi M3/L11, su 2, st | S | 3 | needs-decision |
| B10 | Bump holly-poppins' product pin from `b8fb94f` (v1.2.0) to the latest release SHA and let its deploy run. Separate repo and a live deploy: needs Nick's yes. Recommend: do it once, after the release that follows this backlog | st | S | 3 | done 2026-12-08 |
| B11 | Post-job review request: optional `googleReviewUrl` in `SITE_CONFIG`, a "job done" button on confirmed bookings, a new template and `FORMS` entry; sent to every client, no screening by sentiment | re 3, su 7 | M | 3 | done 2026-12-04 |
| B12 | Guided setup: `tools/setup.ps1` checklist (Firebase project, rules deploy, admin uid, secrets, theme repo) with `-WhatIf` and a test, plus a first-run panel in admin that flags missing settings | re 9, su 10 | M | 3 | done 2026-12-04 |
| B13a | One-click confirm or decline from the admin email, step 1: design and security review (token = HMAC over booking id, action and expiry with a key in the secrets folder; single use; the GET only shows a confirm page, so a mail scanner's fetch changes nothing) | re 1, su 5 | M | 3 | done 2026-12-04 |
| B13b | One-click links, step 2 (design: `docs/backlog-designs.md` B13): admin deep link `admin.html#booking=<id>` opens Calendar, highlights the card and focuses Confirm, toasts not-found or not-pending; page tests and mutations | re 1 | M | 3 | done |
| B13c | One-click links, step 3: `index.html` sends `id` in the booking notify; `mailer.php` builds `{bookingLink}` from optional `SITE_CONFIG.siteUrl` (https, id `^[A-Za-z0-9]{20}$`, admin copy only); default `booking_admin` line; `run.sh` tests, README and site-config notes | re 1 | M | 3 | done |
| B14a | Day-before reminder, step 1: design the timer shared with B30 (host cron calling an admin-only PHP endpoint with a key from the secrets folder; how a theme turns it on; what happens when it does not run) | re 2, su 6 | S | 3 | done 2026-12-04 |
| B14b | Reminder, step 2 (design: `docs/backlog-designs.md` B14): `mailer.php` queues a `booking_reminder` in `hp_data_dir()/reminders.json` on `booking_confirmed` when `reminders` is on, drops it on decline, `cron` job (CLI or `X-Cron-Key` from `groveminder-secrets/cron.php`) sends tomorrow's after 09:00, `cron_status`; template, `cron.php.example`, `run.sh` and unit tests | re 2 | M | 3 | done 2026-12-04 |
| B14c | Reminder, step 3: admin switch and cron status line, `id`/`date` sent on confirm, "Reminder queued" note, template editor entry, README cron setup; page tests and mutations | re 2 | M | 3 | done 2026-12-04 |
| B15 | Admin tab bar at 360 px: five tabs scroll sideways. Recommend wrapping to two rows under 600 px (keeps one tap per tab, no `<select>`) | fi ui-11, su next | S | 2 | done 2026-12-04 |
| B16 | CSV export of bookings, testimonials and settings from the admin panel (a backup and proof of ownership) | re 8, su next | S | 2 | done |
| B17 | Privacy notice template and a data-request how-to (access and erasure within one month); first check what App Check / reCAPTCHA sets before claiming no cookie banner is needed; footer link | re 7, su next | S | 2 | done |
| B18 | Retry button for a failed calendar push on a confirmed booking, driven by the stored `calPushed: false` | fi c5 | S | 2 | done |
| B19 | Optional `timezone` in `SITE_CONFIG` used by the calendar push instead of the browser's zone (fallback stays) | fi e1 | S | 2 | done 2026-12-04 |
| B20 | Email calendar push: take the recipient from the saved settings or the secrets file, not from what the admin page posts (last browser-chosen recipient) | fi phase 4 residual, st | S | 2 | done 2026-12-05 |
| B21 | `.ics` output: fold lines at 75 octets (RFC 5545 SHOULD) in `makeIcal()`; add a unit check | fi phase 2 hunters' note | S | 2 | done 2026-12-06 |
| B22 | `tests/mutate.mjs`: restore files and remove `gm-mut` scratch folders on SIGTERM, SIGHUP, SIGBREAK and uncaught errors, and kill the whole process tree on Windows timeouts | fi tooling-3, tooling-4, st | S | 2 | done 2026-12-06 |
| B23 | Demo seed dates: `day(n)` in `demo-firebase.js` builds dates in UTC, so near midnight the demo's dates shift a day; use local dates | fi shared-7 | S | 2 | done 2026-12-06 |
| B24 | WCAG 2.2 AA pass across all five themes (24 px targets 2.5.8, accessible login 3.3.8, contrast per preset), plus an optional accessibility statement template; folds in the FAQ arrow contrast (ui-13) | re 16, fi ui-13 | S | 2 | done 2026-12-06 |
| B25 | Locale for dates and month names (`Intl.DateTimeFormat` with an optional `locale` key) in both calendars, and `COPY_DEFAULTS` ready for translation | re 15 | M | 2 | done 2026-12-06 |
| B26 | "Delete as spam" on booking cards, with a confirm step (deletes data; design first) | fi ui-12, phase 4 residual | M | 2 | done 2026-12-06 |
| B27 | `.limit()` with paging on the admin testimonials and bookings queries, so memory is capped without hiding records | fi admin-14, admin-15, su next | M | 2 | done 2026-12-06 |
| B28 | iCal import: expand `RRULE` recurring events into dates (today they are only counted), with a cap per event | fi c9 | M | 2 | done 2026-12-06 |
| B29 | Per-service intake questions defined in admin and shown on the booking form; rules accept a bounded `answers` map (design first) | re 10 | M | 2 | done 2026-12-06 |
| B30 | Scheduled iCal import so busy dates block themselves, reusing the `ical-proxy.php` checks server side; same timer as B14 (design first) | re 13 | M | 2 | done 2026-12-06 |
| B31 | Recurring request (weekly / fortnightly / monthly) on the booking form, shown on the admin card and sent as an `RRULE` in the calendar push (design first) | re 11 | M | 2 | done 2026-12-06 |
| B32a | Part-of-day availability (morning / afternoon / all day), step 1: design the `availableDates` shape so an old list of plain dates still reads as "all day" (holly-poppins keeps working) | re 12 | S | 2 | done 2026-12-06 |
| B32b | Part-of-day, step 2: the admin calendar sets a part per date | re 12 | M | 2 | done |
| B32c | Part-of-day, step 3: public calendar and booking form choose a part; rules and booking fields | re 12 | M | 2 | done |
| B32d | Part-of-day, step 4: the calendar push uses the part for event times | re 12 | S | 2 | done |
| B33a | Quote reply to a rate request, step 1: design the quote record, who may write it, and the visitor's accept step (design: `docs/backlog-designs.md` B33; the quote id is the token, accept is a rules-checked batch) | re 14 | S | 2 | done 2026-12-07 |
| B33b | Quote reply, step 2 (design B33): rates form saves a `quotes` request (`newToken()` id), `{requestLink}` in `rates_admin`, admin Quotes tab (price, note, expiry, Send quote, Delete, `#quote=` deep link), `quote_offer` mail, rules for request create and admin, demo support | re 14 | M | 2 | done 2026-12-07 |
| B33c | Quote reply, step 3 (design B33): `index.html#quote=<id>` accept panel and batch (booking with `quoteId`/`price`), accept rules, `quote_accepted` mails read from the stored quote once, booking badge and CSV columns, README; tests and mutation entries | re 14 | M | 2 | done 2026-12-07 |
| B34 | Delete the unused `known()` in `tests/php/calendar_unit.php:200` | st | S | 1 | done |
| B35 | `resetLoginBtn()` helper in the admin login handler; retarget mutation entry b2 | fi admin-12, st | S | 1 | done |
| B36 | Drop the always-true `$lock` flag in `hp_data_dir()`; retarget its mutation entry | fi php-11, st | S | 1 | done |
| B37 | Bot check: unify the two clocks the 3-second check reads in `index.html`, in step with the PHP `elapsed` check | fi index-13, st | S | 1 | done |
| B38 | Merge the near-identical qa and rates submit handlers in `index.html` (both error paths covered by tests first) | fi index-12, st | S | 1 | done |
| B39 | Tooling dedupe: one `groveminder-demo:` storage prefix constant, one inline-script regex shared by `csp-hashes.mjs` and `coverage.mjs` | fi tooling-8, tooling-10, st | S | 1 | done |
| B40 | Demo dead code: the placeholder that does nothing and the `addBanner` `DOMContentLoaded` fallback that never runs | fi shared-9, shared-13 | S | 1 | done 2026-12-07 |
| B41 | CalDAV host check: an option to require the exact host rather than any host under one registrable domain (shared-hosting subdomains) | fi phase 4 residual, st | S | 1 | done 2026-12-07 |
| B42 | Check libcurl's PUT-body behaviour when a CalDAV server redirects; fix and test if the body is lost | fi phase 2 hunters' note | S | 1 | done 2026-12-07 |
| B43 | Remove the `DEFAULTS` scalar keys in `index.html` that `loadConfig()` always overwrites (kept today as shape documentation; replace with a comment) | fi index-11, st | S | 1 | done 2026-12-07 |
| B44 | Share the duplicated page helpers (`esc`/`escHtml`, `localIso`, `DEFAULTS`, `publicService` in the demo seed) through `site-core.js`; CSP review | fi shared-1..4, st | M | 1 | done 2026-12-07 |
| B45 | PHP dedupe: URL checked twice in `ical-proxy.php`, contact lines built three times in `mailer.php`, JSON and curl setup repeated; leave php-7 (the `cal-push.php` IP helpers) unless the SSRF path is re-reviewed | fi php-6, php-8..10, st | M | 1 | done 2026-12-07 |
| B46a | SMS reminders through the operator's own Twilio (or similar) account, off by default, step 1: design the provider settings in the secrets file and the opt-in on the booking form | re 17 | S | 1 | done 2026-12-08 |
| B46b | SMS, step 2: send path in PHP behind B14's timer, with tests | re 17 | M | 1 | done 2026-12-08 |
| B46c | SMS, step 3: admin setting and README; off by default | re 17 | S | 1 | done 2026-12-08 |
| B47 | Retarget the 7 `tests/mutations.json` entries whose `find` no longer matches once (stale before 2026-12-06): a5 saved-booking (2 matches), a4, c8, the three B17 entries, B23 (2 matches); `mutate.mjs` reports them as not applied | batch B32 | S | 1 | done 2026-12-08 |
| B48 | Operator notification quota (Medium): one IPv4 address fills the site-wide `mail-all` 100 a day in 20 hours (one IPv6 /64 in seconds), and real bookings, questions and rate requests then get 429. Spending it after the settings read is on branch `claude/stoic-cartwright-0be597` (test SR1). Left: key per-IP buckets on the /64 for IPv6 and add a per-IP daily cap of 15 next to the hourly 5 in `hp_rate_limit()` callers; tests in `run.sh` | sr SR1 | S | 3 | done 2026-12-23 (IPv6 /64 key, 15 a day per address; tests B48) |
| B49 | Email calendar push read `private/calendar` with an unset `$adminToken` (since B20), so it failed unless the server file had an `email`. Fixed: `$adminToken = hp_require_admin();` in `cal-push.php`, test SR2 in `run.sh`, mutation entry | sr SR2 | S | 2 | done 2026-12-23 |
| B50 | Throttle the admin-only PHP actions like `cal-push` (calpush-4): shared `mail-admin` 200 a day for `booking_confirmed`, `booking_declined`, `review_request`, `quote_offer`; `ical` 60 a day for `ical-proxy.php` and `busy_feed`; both fail closed. A leaked admin token can now mail any address with 1000 characters of free text, without limit | sr SR3 | S | 2 | done 2026-12-23 (tests B50) |
| B51 | `mailer.php` public forms: answer 415 unless `Content-Type: application/json` (not `cron`), so a cross-site page cannot make its visitors' browsers post the forms without a preflight; both pages already send it | sr SR4 | S | 2 | done 2026-12-23 (tests B51) |
| B52 | Narrow the CSP `script-src` from the whole of `https://www.gstatic.com` (and `https://apis.google.com` in admin) to the Firebase and reCAPTCHA paths; check in a browser with an `appCheckSiteKey`, then `node tools/csp-hashes.mjs --check` | sr SR5 | S | 1 | done 2026-12-23 (`csp-hashes.mjs` now fails on a script that `script-src` blocks; not yet tried in a browser against a live project with `appCheckSiteKey`) |
| B53 | Data files in a web root are guarded only by `.htaccess`, and their names follow from the install path: add a random install secret (made once, kept in the data folder) to every data file name, and log when the folder in use is under `DOCUMENT_ROOT`. Not holly-poppins (its data folder is outside the web root) | sr SR6 | S | 1 | done 2026-12-23 (`install-secret.php` in the data folder; old queue, heartbeat and busy files move on first use; tests B53) |
| B54 | `tools/deploy.sh`: refuse theme files matching `*.php`, `*.php.*`, `cron.*` or `sms.*`, as it does `calendar.php*`, so a filled-in `sms.php.example` is never served as text. Deploy file: needs Nick's yes | sr SR7 | S | 1 | done 2026-12-23, Nick's yes ("fix everything"; tests B54) |

Not carried over, as decided in the findings: shared-5 (`document.title` in `site-core.js`, theme repos
may rely on it), shared-6 (`applyTheme()` `overrides`, public API for themes), shared-10/11 (rules
repetition, security-sensitive for no gain), php-7 on its own (see B45). Research section 5's "not worth
building" list stays out.

## Decisions

- 2026-12-04, Nick: strike nothing, keep the order, split the L rows now. B13, B14, B32, B33 and B46
  were split into the step rows above. Each design step (`a`) is `todo`; when its design is written the
  session marks it `needs-decision`. The later steps stay `blocked` until Nick approves that design,
  then the orchestrator sets them to `todo`.
- 2026-12-04, Nick (standing): take all the recommended decisions and work the whole backlog. B6's
  design is approved as recommended (public `config/settings`, any https host). From now on a
  design-first row is written and built in one go, its recommendations taken as approved; it is
  `needs-decision` only if a fork is left that its recommendation does not settle. Rows `blocked`
  waiting for a design's approval unblock once that design is written. B8 and B10 stay
  `needs-decision`; B9 is Nick's console work. The header constraints still apply.

## Done

- **B1** (2026-12-04, `96a5f48`). `tools/csp-hashes.mjs` exits 1 naming the page when the CSP `<meta>`, its
  `script-src 'self'` hash list or the inline scripts are missing, or an inline `<script>` has attributes;
  `--root <folder>` runs it on a copy. `tests/pages/csp-tool.test.mjs` (9 tests, in `test:pages`, now 295).
  For B7 and B39: JSON-LD and other non-JS `type`s are skipped on purpose; the tool exports `INLINE_SCRIPT`.
- **B2** (2026-12-04). README setup step 8 "Lock down the live project": restrict the browser API key to the
  site, its `firebaseapp.com` auth domain and (optionally) `localhost:8080`, then App Check register, watch,
  enforce. The security review points at it. B9 (doing it in the consoles) is still Nick's.
- **B3** (2026-12-04). README v1.3.0 upgrade note: no rules, config-key or template changes; moves the pin
  (and its `# vX` comment, checked on a copy of holly-poppins' `deploy.yml`), then a mail check and step 8.
  B10 can follow it as written once Nick says yes.
- **B4** (2026-12-04, `834bcee`, merge `3e9a9d1`). The optional `copy.replyWindow` (default "within 24 hours") is
  shown on the booking and Q&A forms and their success notes, and reaches the booking, question and rates
  visitor emails through `{replyWindow}`. `hp_site_config()` reads it and `mailer.php` caps it at 60 chars.
- **B5** (2026-12-04, `626788f`, merge `1d9afff`). The optional `copy.cancellationPolicy` and `copy.depositNote`
  (empty means hidden) show under the booking form and reach `booking_confirmed` through `{policy}{deposit}`.
  The deposit line lists the saved handles that are handle-shaped. Saved templates need the placeholders added by hand (see README).
- **B7** (2026-12-04, `a9c1cea`, merge `710be97`). `index.html` writes a `LocalBusiness` JSON-LD block with its
  active services from `SITE_CONFIG` (`applyStructuredData()`, optional `business` key, `business: false` turns
  it off; `<` escaped). README step 9 covers the Google Business Profile booking link with UTM tags.
- **B11** (2026-12-04, `3db4f0a`, merge `7f64237`). Optional `googleReviewUrl`: confirmed bookings get a "Job done,
  ask for a review" button (`requestReview()`), which sends the new `review_request` mail (tenth type) through
  `mailer.php` (admin only) and records `reviewRequestedAt` on the booking. No button when the key is empty.
- **B6** (2026-12-04, `279ba2e`, merge `e0f821b`). Each service has an optional `payLink`, saved in public
  `config/settings`. `pay_link_line()` in `mailer.php` adds "Pay online:" to the `booking_confirmed` copy only,
  for the booked service's saved https link (500 chars max; posted links ignored). Saved templates need `{payLink}`.

- **B12** (2026-12-04, `ef71387` and `24fd82e`, merge `4414ba6`). `tools/setup.ps1 -Theme <dir>` prints an ok/todo/
  manual checklist for a theme repo (exit 0/1/2; `-DeployRules` honours `-WhatIf`), tested by `npm run test:setup`;
  script index `tools/README.md`. Admin shows a hideable "Finish setting up" card (`missingSetup()`, `renderSetupCard()`).
- **B13a** (2026-12-04, `5c495ff`, merge `6ac75e0`). Design in `docs/backlog-designs.md`: the HMAC endpoint is dropped
  (needs a service account and a second confirm path, and a new PHP file means a deploy-file change); the admin mail
  links to `admin.html#booking=<id>` instead, built from a new optional `SITE_CONFIG.siteUrl`. No rules change.
- **B14a** (2026-12-04, `2dc4132`, merge `81c1433`). Design in `docs/backlog-designs.md`: the mailer keeps its own
  reminder queue in the private data folder, filled on confirm; a host cron runs `php mailer.php cron` (or POSTs with
  `X-Cron-Key`), so no service account and no new PHP file. B30 and B46 reuse the same `cron` entry.

- **B13b** (2026-12-04, `a14b195`, merge `e6a4cf8`). `admin.html#booking=<id>` opens the Calendar tab after sign-in,
  highlights the card (`.bk-flash`), scrolls and focuses Confirm (`readBookingHash()`, `openBookingLink()`,
  `handleBookingLink()`, `hashchange`); unknown or decided bookings toast and clear the hash. Harness gets `hash`.
- **B13c** (2026-12-04, `9cf9918` and `ba78108`, merge `ff826b7`). `index.html` posts the new booking `id`;
  `hp_site_config()` reads optional `siteUrl` (https, 300 chars, trailing `/`); `mailer.php` sets `{bookingLink}` in
  `$vars` (the `booking_admin` send uses them), blanked in `visitor_copy_vars()`. Saved templates need `{bookingLink}`.
- **B14b** (2026-12-04, `0df0e43`, merge `db6d078`). `mailer.php` queues `booking_reminder` on `booking_confirmed` (top-level `id`,
  `reminders` on, date after today) in a per-site `reminders-<hash>.json` under `flock`, drops it on decline; `cron` (CLI, or
  `X-Cron-Key`, 404 without a 32-char key, bucket `cron` 12/h) sends tomorrow's from 09:00, 3 tries, 50 a run; `cron_status`.
- **B14c** (2026-12-04, `6ea14e1`, merge `5749df9`). Settings → Reminders switch (`config.reminders`, off by default) and a status
  line from `cron_status` (`loadCronStatus()`, `fmtAgo()`); Confirm and Decline send the booking `id`; `reminderQueued: true`
  saves the flag and shows "Reminder queued"; `booking_reminder` in the template editor; README step 10. Pages 333, mutations 171.
  Open, small: when `mail()` fails on confirm, `mailer.php` answers `ok:false` with `reminderQueued:true`, so the page
  shows no note for a reminder that is queued (the queue itself is right). Worth a one-line fix with a later mailer row.
- **B15** (2026-12-04, `0f9c5ee`, merge `267b43d`). Under 600 px the admin `.tab-nav` wraps (`flex-wrap`) instead of
  scrolling, and each `.tab-btn` grows to fill its row: at 320-360 px three tabs on top, two below, 46 px tall.
  A page test reads the media query; one mutation entry (161 now).

- **B16** (2026-12-04, `4f646bd`, merge `12d3396`). Settings → Backup: three CSV downloads (bookings, testimonials,
  settings) from `exportCsv()`; BOM, CRLF, every cell quoted, cells starting `= + - @` tab or CR defused (`csvCell()`);
  all bookings, not the 100 the list shows; `private/calendar` never exported. `admin-export.test.mjs`, 6 mutations.
- **B17** (2026-12-04, `3fd40b3`, merge `caac70d`). `theme-template/privacy.html` (no scripts, `default-src 'none'`,
  `[bracketed]` placeholders, covers reCAPTCHA's `_GRECAPTCHA` and Firebase's IndexedDB) and README → Privacy; optional
  `SITE_CONFIG.privacyUrl` (https or a bare page name) shows a footer link, text `copy.privacyLink`. Demo shows none.
- **B18** (2026-12-04, `bda3ac4`, merge `81c9985`). A confirmed card with `calPushed: false` (and a push method set) shows
  "Retry adding to calendar" (`retryCalPush()`); success saves `calPushed: true`, skipped removes the button, failure keeps
  it. A failed push on Confirm shows it at once; `calPushResult` remembers this visit's result if the flag fails to save.
  Also: the g3 mutation's find was made unique again (B16 added a second testimonials query). Still broken from B14b:
  mutation `rules-1` (mailer.php) searches `admin_copy_vars($vars, $settings, $time), $adminEmail`, which no longer
  exists (now `$copy = admin_copy_vars(...)` at 363); fix it with the next mailer row (B20).
- **B19** (2026-12-04, `d360e9f`, merge `0f48c98`). Optional `SITE_CONFIG.timezone` (IANA name; `hp_site_config()` drops one PHP
  does not know). Set, `withSiteZone()` puts it over the browser's zone for Google, `makeIcal($booking, $zone)` writes timed
  events in UTC, and `gm_now()` reads the reminder timer's 09:00 in it. Empty keeps the old behaviour (holly-poppins unchanged).

- **B20** (2026-12-05, `7d72b70`, merge `43ddf0b`). `cal-push.php` ignores a posted `cal.email`: `calPushRecipient()` takes
  `email` from `groveminder-secrets/calendar.php`, else `private/calendar` read with the admin's token, else the contact email;
  Firestore unreadable answers "Could not read the saved settings". `admin.html` no longer posts it. Mutation `rules-1` fixed.

- **B21** (2026-12-06, `50bf6b2`, merge `25d8f81`). `icalFold()` in `cal-push.php` folds every content line `makeIcal()` writes
  at 75 octets (continuations start with a space, a UTF-8 character is never split, invalid UTF-8 folds by bytes). Nine unit
  checks in `calendar_unit.php` (259 now) and two mutation entries. Callers (email `.ics`, CalDAV PUT) are unchanged.
- **B22** (2026-12-06, `2e47331`, merge `79a57c6`). `tests/mutate.mjs`: `cleanup()` restores the in-place file, removes `gm-mut-`
  copies and kills running checks on exit, SIGINT/TERM/HUP/BREAK and uncaught errors; a timeout kills the whole tree (`taskkill /T`,
  or the process group off Windows). `MUT_ROOT` + `tests/tools/mutate.test.mjs` (in `test:setup`, 13 now; SIGTERM case skipped on Windows).
- **B23** (2026-12-06, `6d29479`, merge `f546139`). `day(n)` in `demo-firebase.js` builds a local `YYYY-MM-DD` instead of
  `toISOString()`, so evening visits no longer shift the demo's dates a day. Page test at 20:30 Chicago (pages 353), one mutation.
- **B24** (2026-12-06, `dda7365`, merge `f92ab94`). Measured every text and control on both pages in all five presets: accent text on
  dark sections now uses `--accent-light`, the hero gradient's light end stops at 35% `primary-light`, Grove `accentLight` is
  `#E6BA7C`, `--danger` `#c0392b`, `--success` `#1d7a45` (index had none), FAQ arrow and focus ring `--primary-light` (accent-light on
  dark); 24 px targets; login `autocomplete="username"`, `role="alert"`; reduced motion. Optional `accessibilityUrl` footer link
  (`copy.accessibilityLink`) and `theme-template/accessibility.html`. `tests/pages/a11y.test.mjs` recomputes the pairs from `THEMES`
  (a new preset must pass), 3 mutations. README → Accessibility says what a `colors` override must keep.
- **B26** (2026-12-06, `4178448`, merge `ca0fc17`). Design in `docs/backlog-designs.md`. Pending and declined cards get "Delete as
  spam" with an in-card confirm row (Cancel focused, Escape cancels); "Yes, delete" deletes the doc, removes the card, no email.
  No rules change (admins could already delete). 5 page tests, 4 mutations. B27 (paging) should keep the card removal working.
- **B25** (2026-12-06, `e4dec9e` and `411a85b`, merge `0864135`). Optional `SITE_CONFIG.locale` (BCP 47; missing, invalid or
  not a string = `en-US`, output unchanged for holly-poppins): `siteLocale()`, `monthLabel()`, `weekdayLabels()`, `shortDate()` in
  `site-core.js` drive both calendars and admin `fmtDate()`. 15 new `COPY_DEFAULTS` keys cover every string `index.html`'s scripts
  write (form checks, send errors, button states, dropdown ends, rate units, Zelle); README → Language. Static HTML text and the admin
  stay English. `tests/pages/locale.test.mjs` (5), 4 mutations. Emails still format dates in PHP (English).

- **B27** (2026-12-06, `679c44b`, merge `b8e5d47`). Both admin lists load the newest `ADMIN_PAGE * pages` (100 a page) and a "Show
  older bookings" / "Show more submissions" button adds a page when a query came back full; reloads after Confirm keep the pages
  opened. The pending-bookings query is limited too (no orderBy, so its 100 may differ from the newest 100). CSV export stays unlimited.
- **B28** (2026-12-06, `b9a81ef`, merge `5523ca2`). The iCal import expands `RRULE` (DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT
  from DTSTART, UNTIL, BYDAY with ordinals, BYMONTHDAY, BYMONTH, EXDATE) from today to 366 days ahead, at most 500 per event;
  anything else stays "not expanded" with its first date. `RECURRENCE-ID` instances are plain events (the original is not removed).
- **B29** (2026-12-06, design `e671454`, `8437381`, merge `1cce964`). Services take up to five `questions` (`{label, required}`, public);
  the booking form shows them and saves `answers` (`q1`..`q5` -> `{q, a}`, rules `isAnswers()`), the card and CSV show them, the
  operator mail gets `{answers}`. Live sites must redeploy the rules before adding questions (README v1.3.0). B31 can reuse the field pattern.

- **B30** (2026-12-06, design `f9d9b3d`, `fcd8bc0`, `e796ac5`, merge `3402a0b`). Settings → "Block busy dates automatically": the
  admin saves a busy iCal address (`busy_feed`, admin only, kept in `groveminder-data/busy-<hash>.json`, never sent back); the B14 timer
  re-imports it each run (`gm_ical_busy_days()` in `hp-lib.php`, a port of `parseIcal()` plus TRANSP/CANCELLED) and the public page
  drops the days from `busy_dates`. Fetch helpers moved from `ical-proxy.php` to `hp-lib.php`. B32 must keep busy days whole-day.

- **B31** (2026-12-06, design `9683db8`, `70d1978`, merge `02a770d`). Services take `repeatable: true` ("Offer repeat visits"); the
  booking form then asks "How often?" and saves `repeat` (`weekly`/`fortnightly`/`monthly`, rules value check), the card shows a badge, the
  CSV a column, mails get `{repeat}` (fixed wording, visitor copies too), and `cal-push.php` `repeatRule()` adds an open-ended RRULE
  (ics, CalDAV, Google `recurrence`). Reminders cover the first visit only. Live sites redeploy rules before turning repeats on. B32c reuses the pattern.

- **B32a** (2026-12-06, `5076556`, merge `afb5c53`). Design in `docs/backlog-designs.md` "B32": `availableDates` keeps its meaning
  (any open day); optional `config/settings.availableParts` maps part-days to `"am"`/`"pm"` (absent = all day, so old lists and old pages
  still work); optional `SITE_CONFIG.dayParts` hours (09-12, 13-17 default); bookings gain optional `part`. B32b is now todo. Docs only, no suite change.

- **B32b** (2026-12-06, `81768f4`, merge `06803dc`). Admin calendar: a click cycles closed, all day, morning, afternoon; part-days are
  half filled (`.part-am`/`.part-pm`) with the part in the title and a legend (`partAm`/`partPm`/`partDay`/`partAny` copy keys in
  `site-core.js`). `keptParts()` cleans `availableParts` on load and save; the key is left out when empty; bulk helpers clear parts. B32c is now todo.

- **B32c** (2026-12-06, `feb7608`, merge `94c87fa`). Public calendar draws part-days half filled (title names the part); a "Time of day"
  select under the date offers all three for an all-day day, only its part for a part-day. Bookings take optional `part` (`am`/`pm`, rules
  value check); `{part}` ("Time of day: morning", visitor copies too), card badge, CSV column; demo seeds two part-days. Sites redeploy rules.

- **B32d** (2026-12-06, `830eb2f`, `05c9b18`, merge `9d1ce49`). `cal-push.php` `bookingSpan()`: a part-day booking with no time becomes an
  event over the part's hours from `SITE_CONFIG.dayParts` (`gm_day_parts()` in `hp-lib.php`, per-part fallback to 09-12 / 13-17; hours are
  never taken from the request); a booking with a time keeps two hours. Mutation a5 (bot path) retargeted; 7 other stale entries are B47.

- **B33a** (2026-12-07). Design in `docs/backlog-designs.md` B33: a `quotes` collection whose 20-char random id
  (`newToken()`) is the token; public get but no list; accepting is one batch (booking with `quoteId`/`price` plus the
  quote's open-to-accepted update) that the rules tie together; the accept mails read the stored quote. B33b is now todo.

- **B33b** (2026-12-07, `1c354e7`, `768b302`, merge `8a98be5`). The rates form saves a `requested` quote under a `newToken()`
  id and sends it; `{requestLink}` in `rates_admin`; admin Quotes tab (price, note, 1-90 days, Send quote / Resend / Delete,
  `#quote=` deep link); admin-only `quote_offer` mail. Mail bodies wrap at 76: `run.sh` compares through `flat()`.

- **B33c** (2026-12-07, `315fa2d`, `53e3460`, merge `62d8a8b`). `index.html#quote=<id>` accept panel: one batch writes the
  booking (`quoteId`, `price`, `part`) and the quote's accept update, tied together by `isQuoteBooking()` and the quote
  update rule; `quote_accepted` mails read only the stored quote, once (`quote-<id>` bucket). Sites redeploy rules to use quotes.

- **B34** (2026-12-07, `55a67d5`, merge `db331b7`). Deleted the unused `known()` from `tests/php/calendar_unit.php` and its
  doc-map note. Calendar unit checks still 312.

- **B35** (2026-12-07, `139ae37`, merge `9549164`). `resetLoginBtn()` in `admin.html` re-enables Sign In for both
  `showLoginError()` and the signed-out branch of `onAuthStateChanged`; mutation b2 now removes the 8-space
  `resetLoginBtn();` call on the logout path (killed). CSP hashes rewritten.

- **B36** (2026-12-07, `755372b`, merge `bf01b5f`). `hp_data_dir()` drops the always-true `$lock` flag: both folders
  always get the deny `.htaccess`. Mutation repo-2 now swaps `"Require all denied
"` for `granted` (killed).

- **B37** (2026-12-07, `885924c`, merge `046dc25`). `index.html` has one clock for the bot check: `sinceLoad()`
  (`Date.now()` since load, clamped at 0) is what `looksLikeBot()` tests against `BOT_MIN_MS` (3000, as `mailer.php`) and what
  `notify()` and `notifyQuoteAccepted()` send as `elapsed` (was `performance.now()`). One test, two mutations (killed).

- **B38** (2026-12-07, `b3a0dce`, merge `d6078c8`). The question and rates submits share `mailForm(successId, send)`; the
  rates `send` keeps the B33 quote save before the mail. The a3 mutation pair now targets `showSendError(form, successId)` and
  the rates form's own success note (both killed). Existing a3 tests covered both error paths unchanged.

- **B39** (2026-12-07, `2572294` and `48f6e24`, merge `b3b9101`). `tests/pages/harness.mjs` exports `DEMO_PREFIX`, read out of
  `demo-firebase.js`, and the tests use it; a test pins it at `groveminder-demo:` (visitors' saved data). `coverage.mjs` imports
  `INLINE_SCRIPT` from `tools/csp-hashes.mjs`. Mutation for a renamed prefix (killed).

- **B40** (2026-12-07, `ab1cf9d`, merge `3340597`). The demo's `onAuthStateChanged` returns an unsubscribe that removes
  its listener (was a no-op); `addBanner()` runs directly, since both pages load `demo-firebase.js` at the end of `<body>`
  (the `DOMContentLoaded` fallback never ran). One test, one mutation (killed).

- **B41** (2026-12-07, `0f518f7` and `1c9b064`, merge `4631dc4`). Optional `caldavExactHost`: the admin checkbox "Send my
  password only to this exact host" (saved in `private/calendar`, sent with push and discovery) or `'caldavExactHost' => true` in
  the server calendar file; either turns it on, the request cannot turn the file's off. `caldavHostAllowed()` then refuses siblings
  under the domain. Unit, `run.sh` and page tests; six mutations (killed). Also fixed `run.sh`'s stale B37 check (`sinceLoad()`).

- **B42** (2026-12-07, `437428d`, merge `4577ac9`). Probe on loopback: with libcurl's own `FOLLOWLOCATION` a redirected PUT
  re-sends our `Content-Length` without the body and hangs; the manual follow re-sends method, headers, login and body on every
  hop, so nothing was lost. `caldavHop()` (the one curl request, guards unchanged) is split out of `caldavRequest()` so unit checks
  cover each hop for 301/302/303/307/308. Two mutations (killed).

- **B43** (2026-12-07, `1802f00`, merge `9632669`). `index.html` `DEFAULTS` keeps only `services`, `testimonials` and `faq`;
  a comment names the settings that come from `config/settings`, which `applyConfig()` already treats as empty when missing.
  Test for a site with no saved settings; two mutations (killed).

- **B44** (2026-12-07, `17b552f` and `eabfab7`, merge `4db753e`). `site-core.js` "Shared page helpers": `escHtml()` (index's
  `esc()` calls renamed), `localIso()`, `publicService()` and `siteDefaultLists()`; both pages and the demo seed use them. CSP:
  same-origin under `script-src 'self'`, only the inline hashes changed. Four tests, three mutations (killed), two retargeted.

- **B45** (2026-12-07, `268af4f` and `bee0045`, merge `c367f41`). php-6: `ical-proxy.php` leaves the https check to
  `gm_check_url()` (same 400 text). php-8: the operator link lines go through `gm_link_line()` (the original "contact lines" no
  longer exist). php-9: every `cal-push.php` reply goes through `hp_json()` (adds `Cache-Control: no-store` to successes). php-10:
  `hp_curl()` in `hp-lib.php`, used by `hp_http()` and the two Google calls; php-7 paths untouched. Three mutations (killed).

- **B46a** (2026-12-08, `d3e61f8`, merge `3e7e002`). Design under "B46" in `docs/backlog-designs.md`: Twilio credentials only in
  `../groveminder-secrets/sms.php`, booking field `smsOptIn` (true, with a phone), `config/settings.smsReminders` switch, text
  queued at Confirm into B14's queue entry, sent by the same timer. Taken as approved under the standing decision.

- **B46b** (2026-12-08, `3689998`, merge `41f1d8f`). `mailer.php`: `gm_sms_settings()`, `gm_sms_number()`, `gm_sms_text()`,
  `gm_send_sms()` (fixed Twilio host via `hp_curl()`, `GM_SMS_LOG_FILE` on the CLI only), queue at Confirm (`smsQueued`), timer
  with a shared 50-a-run cap, `cron_status.sms`; `sms.php.example`, `booking_reminder_sms`, rules `smsOptIn`; 8 mutations killed.

- **B46c** (2026-12-08, `3ee4283`, merge `31a83bb`). Public checkbox `#b-sms` (shown only with `smsReminders`, phone then
  required), admin switch `#cfg-sms`, status line, `sms: true` on Confirm, "Text queued", body-only editor entry, CSV `smsOptIn`,
  `{sms}` in `booking_admin`, demo answers, privacy.html and README step 11 "Text reminders"; 6 mutations killed.

- **B47** (2026-12-08, `e11103b`, merge `9b4f201`). 13 stale `tests/mutations.json` entries retargeted (not 7: a5, a4, c8, the
  three B17, B13b x2, B14c, B26, B32c, the bookings email size rule, and the private-rate one now in `site-core.js`); all 13
  killed. `mutate.mjs --check` (`npm run check:mutations`) lists entries whose `find` no longer matches once; 0 of 290 now.
- **B8** (2026-12-08, Nick's yes to "Cut a v1.4.0 release, then pin it"). `theme-template/deploy.yml` pins `ref:` at
  `8686a45d8387a9c49c5294374d82e457ddf239f4  # v1.4.0` (was the tag `v1.0.0`); its comments say v1.4.0 and three CHANGE values.
  `setup.test.mjs` now expects a fresh template copy to pass the SHA pin check. Release v1.4.0: tag on merge `8686a45`.

Release v1.4.0 (2026-12-08): annotated tag on `8686a45`, README "Upgrading a live site" has a v1.4.0 section. B10 done: holly-poppins
`25f7b25` pins v1.4.0; pushed on Nick's yes with his 3 README commits, deploy run 48149207243 succeeded. Left for
Nick: B9 (console), and publishing the rules to holly-poppins' project (`.\tools\setup.ps1 -Theme ... -DeployRules`) to use the new features.
2026-12-08, after B10 (Nick: "just do all those things"): blocked on his sign-in. Firebase CLI credentials expired
(`firebase login --reauth`); in Chrome, the account that owns holly-poppins (`/u/1`) is held at Firebase's "turn on MFA"
page, the other has no projects; admin.html needs his password. holly-poppins has no `appCheckSiteKey`, so M3 starts at
README step 8 (reCAPTCHA key, register, watch a few days, then enforce). The demo has no Firebase project: B9 is holly-poppins only.
Later 2026-12-08: holly-poppins `copy.replyWindow` "within two days" (`256ebfb`, deploy ok); `firestore.rules` published to
holly-poppins from the CLI. Its nine saved templates are the untouched v1.2.0 defaults: the six changed ones should become
the v1.4.0 defaults through admin Save: done 20:41 UTC (all 15 types saved, each equal to `email-templates.json`).
B9 still blocked: Google Cloud wants 2SV on `nick@struppllc.com`, then `gcloud auth login`.

Next: no todo rows left after B47 (B8-B10 wait for the release). Suites on `master` after B46c: pages 503, PHP 571 (plus 348 calendar, 68 reminder, 58 busy and 96 sms unit checks),
rules 89, CSP ok; setup/tools untouched. `tests/mutations.json` has 290 entries; the B46 ones were run and killed, the full set
was not re-run (B46b counted 11 older entries in page/rules files whose `find` no longer matches once: recheck them in B47).
`run.sh` takes over 10 minutes: run PHP mutations with `$env:MUT_TIMEOUT = 2400`, ports at least 2 apart. Still open from B14c:
`ok:false` with `reminderQueued:true` when `mail()` fails on confirm. Left open by the B33 design: a quote made from scratch, and
reopening an accepted quote. Workers need a harness-made worktree (Agent isolation): a hand-made one under `.claude/worktrees`
trips the app's write guard.

2026-12-23, security review (`docs/security-review-2026-12-23.md`, whole repo and holly-poppins at v1.4.0): no Critical or
High. Seven findings became B48-B54, all fixed the same day and released as `v1.5.0` (`f416bd5`). holly-poppins
pins it (`c177c6b`, deployed 2026-12-24); both live pages loaded Firebase with no console error afterwards. Still worth one
look: a site with `appCheckSiteKey` set, to see reCAPTCHA load under the narrower `script-src` (holly-poppins has none).
