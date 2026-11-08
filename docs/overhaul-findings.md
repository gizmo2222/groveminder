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
| c9 | `admin.html` (`parseIcal`) | Events with an `RRULE` are counted and the sync result says how many were not expanded. | Recurring events are still not expanded into dates. |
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
| `cal-push.php` 198, 208 | The CalDAV discovery 401 messages contain an invalid UTF-8 byte, so `json_encode` fails and the body is empty. |
| `cal-push.php` 306 | The Google event summary has the same invalid byte; the event JSON is `false`. |
| `ical-proxy.php` 60 | The 502 "could not find that calendar address" branch is dead: an unresolvable name already returns 400. |
| `site-core.js` favicon | Throws if `canvas.getContext('2d')` returns null (some locked-down browsers). |

### Not testable here

- PHP success paths that need the network: `hp_http` against a real host, `hp_fs_get` 200 and the
  App Check header, real `hp_public_settings` / `hp_require_admin`, Google token and event POSTs,
  `gm_curl_fetch` with IP pinning. The checks cover every failure and shape branch around them.
- `hp_rate_limit` lock and write failures (need a faulty filesystem).
- RRULE expansion in `parseIcal()` (not implemented), the Reset demo reload, focus after Add.
- Still open from phase 2: libcurl PUT bodies on a CalDAV redirect, 75-octet `.ics` line folding.

### For phase 4

- `npm audit` in `tests`: 5 high in `@grpc/grpc-js` <= 1.13.5, pulled in by `firebase` (dev only).
