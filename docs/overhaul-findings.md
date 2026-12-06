# Overhaul findings

Items the overhaul looked at but did not fix, with the reason. Each phase adds its own section.
Phase 10 (`/land`) and the backlog decide what happens to them.

## Phase 2: Bug hunt (2026-11-07)

Seven hunters (one per area from the phase 1 map, all five bug classes each) reported 43
findings. A second worker tried to disprove each one: 42 were confirmed, 1 was refuted, none was
left unclear. Seven confirmed findings were duplicates reported from two areas and were fixed once.

### Refuted

| Id | File | Claim | Why it was refuted |
|---|---|---|---|
| d5 | `hp-lib.php` (`hp_rate_limit`) | The per-IP mail limit keys on `REMOTE_ADDR`, so visitors behind CGNAT or a proxy share one 5-per-hour bucket. | Not a defect. Security review L9 documents the assumption, and the deploy target is a plain host with no proxy in front. Trusting `X-Forwarded-For` without a trusted-proxy list would let any client pick its own bucket. A `trustedProxies` setting would be a feature. |

### Confirmed, fixed in a minimal form

These are fixed, but only in the smallest safe form. The fuller version is left for a later phase.

| Id | File | What was done | What is left |
|---|---|---|---|
| c5 | `admin.html` (`confirmBooking`) | Confirm now waits for the calendar push and the mail, records `calPushed: true/false` on the booking and shows an accurate toast for each failure. | No retry button for a failed push. The UI phase can add one that reads `calPushed`. |
| c9 | `admin.html` (`parseIcal`) | Events with an `RRULE` are counted and the sync result says how many were not expanded. | Fixed by backlog B28: `RRULE` events (daily, weekly, monthly, yearly with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH and EXDATE) are expanded for today to +366 days; only rules outside that set are counted as not expanded. |
| e1 | `cal-push.php`, `admin.html` (`calPush`) | The page sends its own IANA time zone; the server accepts it only if PHP knows it, else falls back to `America/New_York`. | The calendar's own time zone is not read from Google. A `timezone` setting in `SITE_CONFIG` would be cleaner. |

### Fixed without a regression test

There is no JS test runner, so these page fixes have no automated test yet. Phase 3 should pick a
runner (for example `node --test` with a DOM shim, or Playwright against the preview) and cover them:
a1-a6 and g6 in `index.html`; b1-b7, g3 and c2-c9 in `admin.html`; f1 and f4 in `demo-firebase.js`.

### Notes from the hunters (no finding raised)

- `admin.html` merges `{...DEFAULTS, ...doc.data()}`, so the default arrays from `SITE_CONFIG`
  are shared by reference and approve or remove can change them within one page session.
  Harmless today because the page reloads them; worth a copy if that code is touched.
- `firestore.rules` tests have no case where optional fields arrive as empty strings, which is
  what the pages send. A phase 3 candidate.
- Not checked by any hunter: libcurl's PUT-body behaviour when a CalDAV server redirects, and
  75-octet line folding in generated `.ics` files (a SHOULD in RFC 5545).

## Phase 3: Tests (2026-11-07)

New page tests (`tests/pages`, node:test + jsdom), more rules and PHP checks, and a mutation runner.
Function coverage of the page scripts went from 27/76 (admin), 26/47 (index), 21/39 (demo), 5/6
(site-core) to 112/114, 60/60, 47/47 and 9/9. Every phase 2 page fix has a test that fails without it.

Mutation pass (`npm run test:mutations`, 113 entries in `tests/mutations.json`: 93 page, 20 rules
and PHP): killed 113, survived 0, broken 0. The first run's in-place restore rewrote the invalid
UTF-8 bytes in `cal-push.php` as U+FFFD; `mutate.mjs` now restores the original bytes.

### Bugs the tests found, not fixed (each has a `todo` test or a `known()` note)

| Where | Bug |
|---|---|
| `admin.html` `loadConfig()` | `{...DEFAULTS, ...doc.data()}` keeps the `SITE_CONFIG` default arrays by reference, so approve or remove can change the defaults within one page session. |
| `index.html` `applyConfig()` | A non-string truthy `cfg.email` (number, object) is rendered as the footer mailto link. |
| `index.html` `validateForm()` | Only `field.type === 'date'` is checked, so where a browser falls back to a text input a non-ISO date passes. |
| `index.html` reference form | Shows success after the `testimonials` write fails. |
| `cal-push.php` 198, 208 | The CalDAV discovery 401 messages contain an invalid UTF-8 byte, so `json_encode` fails and the body is empty. **Fixed in phase 4.** |
| `cal-push.php` 306 | The Google event summary has the same invalid byte; the event JSON is `false`. **Fixed in phase 4.** |
| `ical-proxy.php` 60 | The 502 "could not find that calendar address" branch is dead: an unresolvable name already returns 400. **Fixed in phase 4.** |
| `site-core.js` favicon | Throws if `canvas.getContext('2d')` returns null (some locked-down browsers). **Fixed in phase 4.** |

### Not testable here

- PHP success paths that need the network: `hp_http` against a real host, `hp_fs_get` 200 and the
  App Check header, real `hp_public_settings` / `hp_require_admin`, Google token and event POSTs,
  `gm_curl_fetch` with IP pinning. The checks cover every failure and shape branch around them.
- `hp_rate_limit` lock and write failures (need a faulty filesystem).
- RRULE expansion in `parseIcal()` (not implemented), the Reset demo reload, focus after Add.
- Still open from phase 2: libcurl PUT bodies on a CalDAV redirect, 75-octet `.ics` line folding.

### For phase 4

- `npm audit` in `tests`: 5 high in `@grpc/grpc-js` <= 1.13.5, pulled in by `firebase` (dev only).
  **Fixed in phase 4** with an `overrides` entry in `tests/package.json`; `npm audit` reports 0.

## Phase 4: Security (2026-11-08)

Seven reviewers (one per area: index, admin, rules, mailer + hp-lib, cal-push, ical-proxy, repo and
dependencies) reported 23 findings. A skeptic per area tried to disprove each: 16 confirmed (two
were one finding reported twice), 7 refuted. The confirmed ones are fixed in code with a check,
except repo-1, which is in a deploy file. M3 and L11 from the 2026-11-06 review stay open: both are
settings on the live Firebase project, not code.

### Refuted

| Id | Claim | Why it was refuted |
|---|---|---|
| index-1 | The pages can be framed (no `frame-ancestors`). | A `<meta>` CSP cannot carry `frame-ancestors`; the host sends the header. Nothing on the public page acts on one click. |
| rules-2 | Admin queries are unbounded. | Only an admin can read those collections, and creation is shape-checked. A `.limit()` would be hardening, not a fix. |
| admin-3 | CSP script gadgets in the admin page. | Every inline script is hashed, there is no `unsafe-inline` or `unsafe-eval`, and visitor text is escaped before rendering. |
| mailer-1 | The 5-per-hour limit can be bypassed per IP. | The same as phase 2's d5: per-IP by design, with the site-wide and per-recipient buckets as the ceiling. |
| mailer-3 | An empty `mailDomain` gives a spoofable From. | It falls back to a sanitised `SERVER_NAME`, then `localhost`; there is a check for it. |
| icalproxy-3 | The proxy is a port-scan oracle. | HTTPS only, public addresses only, admin only. The error text does not tell a closed port from a refused handshake. |
| repo-3 | `mutate.mjs` restores files only on SIGINT. | `restore()` also runs in a `finally`. SIGTERM, SIGHUP and an exit handler would be hardening. |

### Confirmed and fixed

| Id | Where | Fix |
|---|---|---|
| rules-1 / admin-1 | `mailer.php` | Confirm and Decline mail anyone's booking text to an address they chose. Now they use `admin_copy_vars()`: the visitor-copy rules, plus the name only if it is letters, spaces, `'` and `-` (else "there") and a clock time. |
| mailer-2 | `mailer.php` | The per-recipient quota keyed on the address as typed. `recipient_key()` drops a `+tag` and, for Gmail, the dots. |
| mailer-4 | `mailer.php`, `hp-lib.php` | A JSON array for `form`, a var or the token's uid gave a PHP TypeError (500). Now 400, ignored, or 401. |
| mailer-5 | `mailer.php` | `FILTER_VALIDATE_EMAIL` accepts quoted local parts that can hide a comma. Such an address gets no copy. |
| repo-2 | `hp-lib.php` | In a subfolder install `groveminder-data` is inside the parent site's web root. It now gets the same deny `.htaccess` as `data/`. |
| admin-2 | `admin.html`, `ical-proxy.php` | The secret iCal address went in the query string (access logs). Now a POST body. |
| calpush-1 | `cal-push.php`, `calendar.php.example` | With a server-held password and no server-held `caldavUrl`, the browser chose where the password went. Now CalDAV requests are refused (400) until the file sets `caldavUrl`. |
| calpush-2 | `cal-push.php` | `caldavRegistrableDomain()` took two labels, so every `*.co.uk` host was a sibling. Two-letter country codes under co, com, net, org, gov, edu or ac now take three. |
| calpush-3 | `cal-push.php` | CalDAV requests had no address guard and curl followed redirects itself. Now every resolved address must be public, the request is pinned to it, redirects are followed by hand (3 hops, same host rules), no proxy, 1 MB cap. |
| calpush-4 | `cal-push.php` | No rate limit: a stolen admin token could push without end. Now 60 a day site-wide (429). |
| icalproxy-1 | `hp-lib.php` | `gm_ip_is_public()` missed reserved ranges (192.0.0.0/24, documentation, 198.18/15, 6to4 relay, 64:ff9b:1::/48, 100::/64, 2001::/23, 2001:db8::/32, 3fff::/20). Refused now; the helpers moved to `hp-lib.php` for both endpoints. |
| icalproxy-2 | `ical-proxy.php` | An `https_proxy` in the server's environment would bypass the IP pin. `CURLOPT_PROXY` is now empty in both endpoints. |

### Logged, not changed

| Id | Where | What to do |
|---|---|---|
| repo-1 (medium) | `theme-template/deploy.yml:35` | The template pins the product with `ref: v1.0.0`, a movable tag, while the README says to pin a SHA. Change it to a commit SHA in phase 10 or by hand; deploy files are out of scope for the overhaul. README now says how to find the SHA. |
| M3, L11 | live Firebase project | Enforce App Check; restrict the web API key. Settings in the console, per site. |

### Residual risks and later work

- Confirm and Decline still go to whatever address the booking holds; a "Delete as spam" button in
  the bookings list (phase 6) would let the operator drop junk without mailing it.
- The calendar push by email still sends to an address the admin page passes; taking it from the
  saved settings or the secrets file would remove that last browser-chosen recipient.
- `caldavHostAllowed()` treats every host under one registrable domain as the same owner. Shared
  hosting domains (a provider that gives each customer a subdomain) would pass; the operator sets the
  CalDAV URL, so this needs a mistake as well as an attacker.
- Hardening, not fixes: `.limit()` on admin queries, signal handlers in `mutate.mjs`.

## Phase 5: Clean-up (2026-11-11)

Five area finders (index, admin, shared, PHP, tooling), each followed by a skeptic, then one fixer per
area. 34 safe items applied (14 files, 81 lines fewer); the items below were not applied.

### Deferred (safe, but each would need a mutation entry retargeted)

| Id | Where | What |
|---|---|---|
| admin-12 | `admin.html` login handler | A `resetLoginBtn()` helper would remove the line mutation entry b2 finds (`loginBtn.disabled = false;`). |
| php-11 | `hp-lib.php` `hp_data_dir()` | The `$lock` flag is always true; dropping it breaks the find `'/groveminder-data', true]`. |
| index-11 | `index.html` `DEFAULTS` | Scalar keys that `loadConfig()` always overwrites; kept as documentation of the shape. |

### Risky, logged not applied

| Id | Where | What, and why not now |
|---|---|---|
| index-4 | `index.html` `#refForm` | **Behaviour bug.** The submit label drifts ("Submit Testimonial" vs "Submit Reference"), and `notify('reference')` has no `.catch`. A fix changes copy; phase 6. |
| index-12 | `index.html` qa and rates handlers | Near-identical submit handlers; merging them touches two forms' error paths. |
| index-13 | `index.html` bot check | The 3-second bot check reads two different clocks; unify it together with the PHP `elapsed` check. |
| index-14, admin-13 | both pages | Inline `style=` attributes (about 13 in the admin repeat one style). Move to classes in phase 6. |
| admin-14, admin-15 | `admin.html` testimonials and bookings queries | Fixed by B27: both lists load `ADMIN_PAGE * pages` newest documents with a "Show more" button. |
| shared-1, 2, 4 | both pages | `esc()`/`escHtml()`, `localIso()` and the `DEFAULTS` objects are duplicated. Sharing them needs a new deployed file (or `site-core.js`) and CSP review. |
| shared-3 | `demo-firebase.js` seed | Duplicates the admin's `publicService()`; same cross-file issue. |
| shared-5 | `site-core.js` | Sets `document.title`, which the pages overwrite later; harmless, but theme repos may rely on it. |
| shared-6 | `site-core.js` `applyTheme()` | The `overrides` parameter is unused by callers; it is public API for theme repos. |
| shared-7 | `demo-firebase.js` `day(n)` | Builds seed dates in UTC; near midnight the demo's dates shift by one. Behaviour change. |
| shared-9, 13 | `demo-firebase.js` | A placeholder that does nothing and an `addBanner` `DOMContentLoaded` fallback that never runs. Low value; demo only. |
| shared-10, 11 | `firestore.rules` | Explicit deny lines and repeated `request.resource.data`; rules edits are security-sensitive for no gain. |
| php-6 | `ical-proxy.php` main | The URL is checked twice (main and `gm_fetch_following()`); the second is the real guard. |
| php-7 | `cal-push.php` `caldavRequest()` | Inlines copies of the ical-proxy IP helpers now in `hp-lib.php`; switching changes the SSRF path. |
| php-8 | `mailer.php` | Contact lines built three times. |
| php-9, php-10 | PHP endpoints | Content-Type/JSON handling and curl setup duplicated across files. |
| tooling-3 | `tests/mutate.mjs` | Restores files only on SIGINT; SIGTERM, SIGHUP, SIGBREAK and uncaught errors leave mutated files and `gm-mut` scratch folders. Hardening. |
| tooling-4 | `tests/mutate.mjs` | On Windows a timeout kills the `npm` cmd wrapper, not the process tree. |
| tooling-8 | tests and `demo-firebase.js` | The `groveminder-demo:` storage prefix is repeated. |
| tooling-9 | `tools/csp-hashes.mjs` | `--check` passes silently if the CSP `<meta>` stops matching its pattern. Worth a fix with a test. |
| tooling-10 | `tools/csp-hashes.mjs`, `tests/pages/coverage.mjs` | The inline-script regex is duplicated. |

### Refuted

- shared-12: "the demo API parts are unused". The pages and tests call them.
- tooling-5: outdated dependencies. `npm outdated` in `tests` reports none.

### Also fixed

- Mutation entry #91 (`mailer.php`) matched twice since phase 4, so the runner skipped it. Its find is
  now unique.

## Phase 6: UI (2026-11-11)

Screenshots of every section of `index.html` and every admin tab at 360, 768 and 1280 px (Playwright,
before and after). Fixed, most severe first:

| Id | Where | What was wrong, and the fix |
|---|---|---|
| ui-1 | `demo-firebase.js`, both pages | **High.** The sticky demo bar (z-index 9999) sat over the fixed public nav and the sticky admin header: the burger menu could not be tapped at phone and tablet widths. The bar now publishes its height as `--gm-bar-h`; the nav, admin header and tab bar use `top: var(--gm-bar-h, 0px)` (0 on a real site), `html` gets a matching `scroll-padding-top`. Compact bar under 600 px. |
| ui-2 | both pages `.btn-primary`, `.btn-outline:hover` | **High.** Text `--primary` on `--accent` is 3.6:1 in Grove (fails AA). Now `--primary-dark` (5.3:1). |
| ui-3 | `admin.html` header | **High at 360 px.** The brand wrapped to four lines and spilled over the tab bar. Brand now ellipsises, "View Site" shrinks to its arrow (with an `aria-label`), buttons and tabs tighten under 600 px. |
| ui-4 | `index.html` `#refForm` | index-4 from phase 5: a failed testimonial write still showed "Thank you", the label was reset to a different text, and `notify('reference')` had no `.catch`. Now the same error path as the booking form; the todo test passes. |
| ui-5 | `index.html` star picker | The five stars were `<span>`s: no keyboard access, no names. Now buttons with `aria-label` and `aria-pressed` in a labelled group. |
| ui-6 | both pages | `<button>`s rendered in the browser's default font (Arial), not Lato. `font-family: inherit` for form controls. |
| ui-7 | both pages | No visible focus style on the dark sections. Global `:focus-visible` outline in `--accent`. |
| ui-8 | `index.html` | Faint text on dark backgrounds: footer 40% white, testimonial author `--accent` on `--primary` (3.6:1), send-error red on green. Raised to 65% white, `--accent-light`, a light `--danger` tint. Admin header email and View Site link 45-50% → 70% white. |
| ui-9 | `index.html` `.nav-toggle` | Tap target 32×24 px; now 44×44. |
| ui-10 | both pages | index-14, admin-13: inline `style=` attributes moved to classes; hardcoded hex/rgba colours replaced by theme variables and `color-mix()`. |

### Logged, not fixed

| Id | Where | Why not now |
|---|---|---|
| ui-11 | `admin.html` tab bar at 360 px | Five tabs still scroll sideways (Testimonials and FAQ start off screen). Scrollable and reachable; a two-row or select layout is a design decision. |
| ui-12 | `admin.html` bookings | A "Delete as spam" action (phase 4 residual note) is a new feature that deletes data; left for the backlog. |
| ui-13 | `index.html` FAQ arrow | The arrow glyph is decorative (about 2.7:1); the question text carries the meaning. |
| ui-14 | pages | The a6 and g6 todo tests (footer email type, text-date fallback) are logic bugs, not UI; still todo. |
