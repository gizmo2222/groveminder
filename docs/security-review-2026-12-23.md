# Security review — 2026-12-23

Scope: the whole repo at `fac4fb5` (after v1.4.0) and the theme `F:\dev\holly-poppins` at `40df60a`, which
pins v1.4.0 (`8686a45`). Read line by line: `firestore.rules`; the admin sign-in and every Firestore and PHP
call in `admin.html`; `index.html` (public reads, writes and rendering); `site-core.js`; `hp-lib.php`,
`mailer.php`, `cal-push.php` and `ical-proxy.php`; `email-templates.json`; `tools/deploy.sh`, both deploy
workflows; and the theme's `site-config.js`, `deploy.yml` and `known_hosts`.

Method: a code read, checked against the code and the PHP suite (`tests/php/run.sh`). No live site, no
Firebase or Google Cloud console, nothing pushed or deployed. The theme folder was read only.

Already known and left out: everything in `docs/security-review-2026-11-06.md`, phase 4 of
`docs/overhaul-findings.md`, and B9 (App Check enforcement M3 and the API key restriction L11, waiting on
Nick's console work).

## Summary

| # | Sev | Finding | Theme too? | Status |
|---|---|---|---|---|
| SR1 | Medium | One client can use up the operator's 100-a-day notification quota, and it was spent before the App Check-gated settings read | Yes | Fixed (spent after the read; B48: IPv6 /64 key, 15 a day per address) |
| SR2 | Low | Email calendar push read `private/calendar` with no token, so it failed without a server-file address | Yes, if it uses email push | Fixed (B49) |
| SR3 | Low | Admin-only PHP actions have no throttle (mail to any address with 1000 characters of free text, iCal fetches) | Yes | Fixed (B50) |
| SR4 | Low | `mailer.php` takes any Content-Type and checks no Origin, so other sites can make their visitors' browsers post the public forms | Yes | Fixed (B51) |
| SR5 | Low | The CSP allows every script on `www.gstatic.com` (and `apis.google.com` in admin), hosts with known CSP bypass gadgets | Yes | Fixed (B52; still to try in a browser on a live site with App Check) |
| SR6 | Low | The data folder's only guard in a web root is an Apache `.htaccess`; file names follow from the install path | No (its data folder is outside the web root) | Fixed (B53) |
| SR7 | Low | `deploy.sh` refuses theme files named `calendar.php*` but not `cron.php*`, `sms.php*` or other `.php` | Yes | Fixed (B54, with Nick's yes) |

No Critical or High finding. The visitor-facing surface held up: see "Checked, not findings".

All seven were fixed on 2026-12-23, after this review was merged to `master`. The tests are in `tests/php/run.sh`
(labels SR1, SR2, B48, B50, B51, B53, B54), `tests/pages/csp-tool.test.mjs` (B52) and `tests/mutations.json`. The
designs below were followed, with these details: removing the busy feed costs nothing against the `ical` cap;
the install secret lives in `install-secret.php`, a PHP file so that a server which ignores `.htaccess` prints
nothing when asked for it; and the queue, heartbeat and busy files named the old way move to the new names on
first use. For admin, `script-src` keeps `https://apis.google.com/js/api.js` and `/_/scs/abc-static/`, the
paths Firebase Auth uses for its iframe on Safari and mobile.

## Findings

Line numbers are as of this branch.

### SR1 (Medium): the operator's notification quota can be used up by one client

Where: `mailer.php:97` (per-IP bucket), `mailer.php:171` (site-wide `mail-all`), `hp-lib.php:217-218`.

Every public form that mails the operator (booking, question, rates, quote accepted) draws on one site-wide
bucket of 100 a day. The only other limit is 5 an hour per `REMOTE_ADDR`.

Failure scenario: a script posts `{"form":"question","elapsed":5000,...}` to `mailer.php` 5 times an hour
from one IPv4 address. After 20 hours the bucket is full, and every real booking, question or rate request
gets a 429 for the next day. Questions exist only as mail, so they are lost (the visitor sees an error).
Bookings and rate requests are still in Firestore, but the operator gets no email about them. From one
IPv6 host it takes seconds, because each address in its /64 is a new per-IP bucket.

Before this branch the bucket was spent before the `config/settings` read. Once App Check is enforced (B9),
that read is what fails for a script without a token, so the script would still have used up the quota.
B9 alone would not have closed this.

Fixed here: the site-wide bucket is spent only after the settings read succeeds. A request that read refuses
costs nothing (test "SR1" in `run.sh`, mutation entry).

Left (B48), proposed design:
- Key the per-IP buckets on the /64 for IPv6 addresses (`hp_rate_limit()` `$who`).
- Add a per-IP daily cap of 15 next to the hourly 5, so one address can take at most 15% of the day.
- Keep 100 a day as the ceiling. No rules, roles or data change.

### SR2 (Low): email calendar push read `private/calendar` without the admin token

Where: `cal-push.php:10,540` (since B20, `7d72b70`).

`calPushRecipient($secrets, $adminToken)` was passed a variable that was never set. The return value of
`hp_require_admin()` was thrown away, so the read of `private/calendar` went out without a token. The rules
refuse that read (403), and `calPushRecipient()` returns null for it.

Failure scenario: an operator picks "Email" as the calendar method and saves the address in Settings, with
no `email` in `groveminder-secrets/calendar.php`. Every Confirm answers "Could not read the saved settings"
and no `.ics` is sent. It fails closed (no wrong recipient), so this is a bug, not an exposure. The B20
unit checks passed a token directly, and in `run.sh` Firestore is a closed port, so the error looked
expected.

Fixed here: `$adminToken = hp_require_admin();`. Test "SR2" in `run.sh` runs a copy whose Firestore answers
only for the admin token. Mutation entry added.

### SR3 (Low): admin-only PHP actions have no throttle

Where: `mailer.php:37-40,85` (`booking_confirmed`, `booking_declined`, `review_request`, `quote_offer`),
`mailer.php:209` (`quoteNote`), `mailer.php:67` (`busy_feed`), `ical-proxy.php`.

`cal-push.php` caps pushes at 60 a day for the case of a stolen admin token (calpush-4). The other admin
actions have no cap.

Failure scenario: an admin ID token leaks (it is good for an hour), or a future XSS lands in the admin. The
holder loops `{"form":"quote_offer","vars":{"email":"<victim>","quoteNote":"<1000 characters with links>"}}`.
Each request mails any address from the operator's domain with free text. That is unlimited spam or
phishing under the operator's name, and the domain's reputation pays for it. `ical-proxy.php` and
`busy_feed` can also be looped to make the host fetch public HTTPS URLs (up to 5 MB each).

Proposed design (B50): one shared bucket `mail-admin` of 200 a day for the four admin-only forms, and
`ical` of 60 a day for `ical-proxy.php` and `busy_feed`. Both fail closed, like `cal-push`. The admin page
shows the 429 text it already handles. No rules or roles change.

### SR4 (Low): no Content-Type or Origin check on the public mail forms

Where: `hp-lib.php:73` (`hp_input()` reads the body whatever its type), `mailer.php`.

Failure scenario: a third-party page runs
`fetch('https://hollypoppins.com/mailer.php', {method: 'POST', mode: 'no-cors', body: JSON.stringify({form: 'booking', elapsed: 5000, vars: {...}})})`.
With a `text/plain` body this is a "simple" request, so the browser sends it with no preflight. Every
visitor to that page posts from their own IP, which spreads the per-IP limit thin. It fills the operator's
inbox and helps use up the SR1 quota. Admin actions are safe from this, because their custom
`X-Firebase-Token` header forces a preflight, which fails.

Proposed design (B51): for the public forms only (not `cron`, which has its own header), refuse a body whose
`Content-Type` is not `application/json` with a 415. A cross-origin JSON post then needs a preflight, which
fails because `mailer.php` sends no CORS headers. Both pages already send `application/json`. This needs no
site config, unlike an Origin allow-list.

### SR5 (Low): CSP allows whole Google script hosts

Where: the CSP `<meta>` at `index.html:8` and `admin.html:8`.

`script-src` lists `https://www.gstatic.com` (and `https://apis.google.com` in admin) as whole hosts. Those
hosts carry old library builds and JSONP endpoints that CSP evaluators list as bypasses.

Failure scenario: an HTML injection that the escaping misses, which this review did not find, could load
such a script and run code despite the hashed inline-script policy. The CSP is the second line of
defence, and here it is thinner than it looks.

Proposed design (B52): narrow to `https://www.gstatic.com/firebasejs/10.12.0/` and
`https://www.gstatic.com/recaptcha/`, and in admin keep only the `apis.google.com` path the Auth SDK loads.
Check in a browser with an `appCheckSiteKey` set, because reCAPTCHA loads from more than one path.

### SR6 (Low): data files in a web root rely on `.htaccess`

Where: `hp-lib.php:206` (`data/` inside the site as a fallback; `groveminder-data` beside the site, which is
inside the parent web root in a subfolder install, repo-2), `mailer.php:364-365`.

The folder holds `reminders-<12 hex>.json` (visitor emails and phone numbers, and the rendered reminders)
and `busy-<12 hex>.json` (the secret address of the operator's busy calendar). Its only guard is
`Require all denied` in `.htaccess`. The 12 hex characters are `md5` of the site's absolute path.

Failure scenario: a site on an nginx host (no `.htaccess`) whose parent folder is not writable falls back
to `data/`. Anyone who guesses the path (for example `/home/<sftp user>/example.com`) downloads
`/data/busy-<hash>.json` and gets the private calendar feed, or `/data/reminders-<hash>.json` and gets the
clients' addresses. This does not apply to holly-poppins: its data folder is `/home/<user>/groveminder-data`,
outside the web root.

Proposed design (B53): add a random 32-character install secret, made once and kept in the data folder
under a fixed name. Put it in every data file name, so a name cannot be worked out from the path. Log
a warning when the folder in use is inside `$_SERVER['DOCUMENT_ROOT']`.

### SR7 (Low): deploy guard covers only `calendar.php*`

Where: `tools/deploy.sh:78`.

Failure scenario: a theme author fills real Twilio values into a copy of `sms.php.example` in the theme
folder and lists it (or a `cron.php` or `sms.php`) in `THEME_FILES`. The deploy uploads it into the web root. A `.example` file
is served as plain text, so the Twilio token or cron key is public. A served `.php` prints nothing, but it
should never be there.

Proposed design (B54): refuse any theme file matching `*.php`, `*.php.*`, `cron.*` or `sms.*`, with the
same message as `calendar.php*`. Deploy file, so it needs Nick's yes.

## Checked, not findings

- **Firestore rules:** visitors cannot read, list, update or delete bookings or testimonials. Quotes can
  only be read one at a time by their 20-character id (about 119 bits, `crypto.getRandomValues`), never
  listed. The accept batch cannot change the price, name, email or service, cannot reuse a quote and
  cannot run after `expiresAt`. A visitor `set` on an existing quote is an update and fails. `admins`
  cannot be written; `private` is admin-only; `config` refuses `icalUrl`.
- **Admin sign-in:** the panel needs an `admins/{uid}` document, and a non-admin is signed out. In the PHP
  check, Firestore verifies the token. A non-admin's read of a missing document is 404, not 200. The token
  goes only to same-origin `.php` calls.
- **Mail header injection through the templates:** the subject is one line after filling and is
  base64-encoded. The body is never a header. From comes from `mailDomain` or a checked fallback.
  Reply-To and To are validated, with quoted local parts refused. `fill()` is single pass, so a value
  holding `{name}` is not filled again. Visitor and Confirm copies carry no free text from the visitor.
- **XSS:** every visitor value rendered in both pages goes through `escHtml()`. Quote and booking ids
  in links are checked against `[A-Za-z0-9]`.
- **CSV export:** a leading `= + - @`, tab or CR gets a `'`.
- **iCal and CalDAV:** CR and LF cannot reach an iCal property. The SSRF guards, the IP pin, the redirect
  checks and the size caps all hold.
- **Clickjacking the admin `#booking=` deep link:** a framed admin page runs in partitioned storage in current
  browsers, so it is signed out, and the attacker would also need a booking id.
- **`busy_dates`:** public by design (B30): dates only, no address.
- **Theme (holly-poppins):** `site-config.js` has only the public web config (the API key is L11, in B9).
  No `appCheckSiteKey` yet (B9). `deploy.yml` pins the actions and the product by SHA and has
  `permissions: contents: read`. The host keys are pinned. No secrets are committed. Only
  `site-config.js` and `umbrella.png` are uploaded.
- **Deploy:** in demo mode the PHP is removed from the server. A theme file cannot replace a product
  file or carry a path. The key file is mode 600 and removed on exit.
