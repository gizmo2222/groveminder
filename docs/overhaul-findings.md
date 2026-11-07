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
