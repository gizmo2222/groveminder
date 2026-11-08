# GroveMinder

A reusable, themable template for a personal booking and availability site: a public page where
visitors check availability and send a booking, question, rate or reference form, and a
password-protected admin panel where the operator manages it all. Static HTML/CSS/JS with no build
step, Firebase (Firestore + Auth) behind the admin panel, and four small PHP endpoints for email,
calendar push and iCal sync. A real site is a small "theme" repo (`site-config.js` plus images) laid
over this product at deploy time; this repo itself deploys the demo ("Wren's Garden Care") to
metacrystal.com/groveminder. Released as tags `v1.0.0` and `v1.2.0`.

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

### Tests (all four pass on `overhaul/phase-4`, 2026-11-08)

| Suite | Command (repo root) | Needs | Covers |
|---|---|---|---|
| PHP checks (218) | `bash tests/php/run.sh` | PHP, Python, curl, Git Bash | All four endpoints under `php -S`, Firestore pointed at a closed port, mail to a local SMTP sink |
| CSP hashes | `Set-Location tests; npm run test:csp; Set-Location ..` | Node | The sha256 hash list in each page's CSP `<meta>` matches its inline `<script>` blocks |
| Firestore rules (58) | `Set-Location tests; npm run test:rules; Set-Location ..` | Node, Firebase CLI, a JDK | Every rule in `firestore.rules` under the emulator, a pass and a fail case each, plus empty-string and wrong-type optional fields |
| Pages (286, 4 todo) | `Set-Location tests; npm run test:pages; Set-Location ..` | Node | `index.html` and `admin.html` in jsdom, demo mode, no network; `todo` tests mark known bugs not yet fixed |

Page function coverage: `npm run coverage:pages` in `tests` (lists functions no test reaches).
Mutation check: `npm run test:mutations` in `tests` applies each entry of `tests/mutations.json`
(page ones to a scratch copy, rules and PHP ones in place and restored) and fails if a suite still
passes. It needs everything the suites need and takes a long time; `MUT_JOBS` sets the parallel page
runs. If port 8099 or 2525 is busy, set `$env:PHP_TEST_PORT` / `$env:SMTP_PORT` before `run.sh`.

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

Line numbers are as of the start of the overhaul (branch `overhaul/phase-1`, cut from `master`
at `b8fb94f`). Search for the symbol if a range has drifted.

### Configuration and shared logic

| File | Lines | What is there |
|---|---|---|
| `site-config.js` | 1-96 | `SITE_CONFIG`: the one data file a site edits. `firebase` 11-18, `appCheckSiteKey` 23, identity (`siteName`, `navEmoji`, `tagline`, `heroDesc`) 26-29, `mailDomain` 35, `heroImage` 39, `theme` 45, `colors` overrides 49, `themePicker` 60, `copy` overrides 65, `defaultServices` 81, `defaultTestimonials` 89, `defaultFaq` 91 |
| `site-config.demo.js` | 1-87 | The demo's `SITE_CONFIG` with `demo: true`; deployed as `site-config.js` by this repo |
| `site-core.js` | 11-60 | `THEMES`: the five presets (grove, coastal, lavender, slate, terracotta), six colours each |
| | 62-83 | `applyTheme(themeKey, overrides)` sets the CSS variables; `siteTheme(savedKey)` picks preset vs. saved |
| | 84-112 | `SITE_COLORS`, document title, generated favicon (canvas, `navEmoji` on `--primary`) |
| | 113-147 | `startAppCheck()`: optional Firebase App Check with reCAPTCHA v3; resolves either way |
| | 148-162 | `COPY_DEFAULTS` and `siteCopy(key)`: default UI wording, overridable from `SITE_CONFIG.copy` |
| `demo-firebase.js` | 1-243 | Offline Firebase stand-in, active only when `SITE_CONFIG.demo`. `localStorage` store (`load`/`save` 19-26), `seed()` 29, `resetDemo()` 75, fake snapshots and `docRef`/`query` 83-143, `db`/`auth` objects 144-169, `fetch` override that answers the PHP endpoints 172-192, demo bar and `note()` 194-243 |
| `email-templates.json` | 1-11 | Default subject/body for the nine mail types (`booking_visitor`, `booking_admin`, `booking_confirmed`, `booking_declined`, `reference_visitor`, `question_*`, `rates_*`); `{placeholders}` filled by `mailer.php` |

### Public site: `index.html` (1530 lines)

| Lines | What is there |
|---|---|
| 1-17 | Head: CSP `<meta>` with hashed inline scripts, fonts, `site-config.js`, `site-core.js` |
| 18-841 | All CSS. Theme variables at 22; nav, hero (`.hero-image` 142), services, booking, testimonials (placeholder 578, honeypot `.website` 592), Q&A, rates, pay, footer |
| 846-862 | `<nav>` with `#navLinks`, `#navBook`, `#navAsk` |
| 864-877 | `#hero` (`#heroTitle`, tagline, floating emoji or hero image) |
| 878-886 | `#services` cards |
| 887-962 | `#book`: availability calendar and `#bookingForm` |
| 963-1013 | `#testimonials` and `#refForm` (reference submission) |
| 1014-1049 | `#qa`: FAQ accordion and `#qaForm` |
| 1050-1094 | `#rates` and `#ratesForm` |
| 1095-1114 | `#pay` (Venmo, Cash App, Zelle handles) |
| 1115-1118 | Footer |
| 1120-1156 | Inline script 1, `applyMeta()`: brand, hero and labels from `SITE_CONFIG` before Firebase loads |
| 1159-1164 | Firebase compat scripts (app, firestore) with SRI, then `demo-firebase.js` |
| 1165-1528 | Inline script 2: `firebase.initializeApp`, `appCheckReady`, `DEFAULTS` 1172; `loadConfig()` 1185 reads `config/settings`; `applyConfig(cfg)` 1194 renders services, rates, testimonials, FAQ, pay; `notify(form, vars)` 1270 posts to `mailer.php`; `esc()` 1281; `looksLikeBot()` 1288 and `validateForm()` 1293; `renderCalendar()` 1324 (month grid, `highlight()` 1459); `initFaqAccordion()` 1502 |

### Admin panel: `admin.html` (2027 lines)

| Lines | What is there |
|---|---|
| 1-17 | Head: CSP `<meta>`, fonts, `site-config.js`, `site-core.js` |
| 18-769 | All CSS. Theme variables at 22, toggle switch 357, login screen, tabs, cards, calendar grid, toast |
| 770-797 | `#screen-login` with `#loginForm` |
| 798-819 | `#screen-admin` header and `.tab-nav` (settings, calendar, services, testimonials, faq) |
| 820-949 | `#tab-settings`: contact email, payment handles, calendar push method and credentials, email template editor, `#appearance-section` theme picker |
| 950-982 | `#tab-calendar`: availability grid, "Sync from Calendar", booking requests |
| 983-995 | `#tab-services` (services and rates) |
| 996-1011 | `#tab-testimonials` (pending and approved) |
| 1012-1026 | `#tab-faq` |
| 1027-1040 | Inline script 1, `applyMeta()`: brand on the login screen; hides the theme picker when `themePicker: false` |
| 1043-1050 | Firebase compat scripts (app, auth, firestore) with SRI, then `demo-firebase.js` |
| 1052-1127 | Inline script 2 start: Firebase init, `DEFAULTS` 1060, `config` state; auth: `isAdminUser()` 1076 (checks `admins/{uid}`), `showLoginError()` 1081, `onAuthStateChanged` 1090 (signs out non-admins), login and logout handlers 1108-1126 |
| 1128-1217 | Config: `loadConfig()` 1128 (merges `config/settings` with `private/rates`), `publicService()` 1156, `saveConfig()` 1162 (splits hidden rates into `private/rates`), `populateUI()` 1191, `harvestUI()` 1205 |
| 1218-1262 | Appearance: `renderThemePicker()`, `selectTheme()` |
| 1263-1342 | Availability calendar: `renderAdminCalendar()`, `toggleDate()`, `updateCalCount()`, `clearMonth()`, `addWeekdays()` |
| 1343-1434 | Services and rates: `renderServicesList()`, `readServicesFromUI()` |
| 1435-1528 | iCal sync: `syncCalendar()` 1435 (via `ical-proxy.php`), `parseIcal()` 1481 (366-day cap per event), `isoDate()`, `fmtDate()`, `importDates()` 1519 |
| 1529-1637 | Testimonials: `loadPendingSubmissions()`, `approvePending()`, `rejectPending()`, `renderApprovedList()`, `readApprovedFromUI()` |
| 1638-1683 | FAQ: `renderFaqList()`, `readFaqFromUI()` |
| 1684-1777 | Calendar push settings in `private/calendar`: `loadCalConfig()`, `populateCalUI()`, `harvestCalUI()`, `saveCalConfig()`, `updateCalFields()` 1723 |
| 1778-1882 | Bookings: `loadBookings()`, `renderBookingList()`, `escHtml()` 1840, `authHeaders()` 1845 (`X-Firebase-Token`), `confirmBooking()`, `declineBooking()`, `updateBookingStatus()` |
| 1883-1975 | `calPush(booking)` 1883 posts to `cal-push.php`; `sendMail(form, vars)` 1950 posts to `mailer.php`; `buildVars()` 1964 |
| 1976-2017 | Email templates: `renderTemplateEditor()`, `readTemplatesFromUI()` |
| 2018-2025 | `showToast()` |

### PHP endpoints

| File | Lines | What is there |
|---|---|---|
| `hp-lib.php` | 11-25 | `hp_site_config()`: reads `siteName`, `mailDomain`, Firebase project id out of `site-config.js` |
| | 26-58 | `hp_json()`, `hp_require_post()`, `hp_input()` (64 KB JSON body cap), `hp_one_line()`, `hp_multi_line()` |
| | 59-68 | `hp_mail_from()`: `noreply@` + `mailDomain` |
| | 69-121 | `hp_http()` (curl), Firestore REST helpers `hp_fs_value()`, `hp_fs_fields()`, `hp_fs_get()` |
| | 122-147 | `hp_public_settings()` (`config/settings`), `hp_require_admin()` (reads `admins/{uid}` with the caller's token; Firestore verifies the signature) |
| | 148-187 | `hp_data_dir()` (private `groveminder-data` folder next to the web root) and `hp_rate_limit()` (file buckets, site-wide buckets fail closed) |
| `mailer.php` | 1-19 | Design note and setup |
| | 20-50 | `FORMS` map (which types go to admin, visitor, or need admin); server-side bot checks (`website`, `elapsed` >= 3 s); rate limits 5/h per IP, 100/day site-wide |
| | 51-71 | Template variables, sanitised; settings and default templates |
| | 72-116 | `visitor_copy_vars()` (no visitor text in visitor copies), `fill()`, `send_template()`; per-recipient quota 2/day, 50/day visitor copies in all |
| `cal-push.php` | 1-21 | Admin only; sanitises `booking`, reads `method` and `cal` |
| | 22-86 | `b64url()`, `icalText()`, `makeIcal()`, `pushEmail()` (.ics attachment) |
| | 87-223 | CalDAV: `caldavRequest()`, `xpathQuery()`, `caldavRegistrableDomain()`, `caldavHostAllowed()` 130, `absoluteUrl()`, `discoverCaldav()` / `discoverCaldavSteps()` 159-211, `pushCaldav()` 212 |
| | 224-301 | Google: `getGoogleToken()` (service-account JWT), `pushGoogle()` |
| | 302-329 | Server-side secrets: `calendarSecretsFile()` (`../groveminder-secrets/calendar.php`), `loadCalendarSecrets()`, `applyCalendarSecrets()` |
| | 330-370 | Main: apply secrets, pin the CalDAV host, dispatch on `method` (email, caldav, caldav_discover, google) |
| `ical-proxy.php` | 1-25 | Admin only, HTTPS only, SSRF guard notes; `fail()`, 5 MB and 3-redirect caps |
| | 26-97 | `gm_ip_is_public()`, `gm_resolve_host()`, `gm_check_url()`, `gm_redirect_target()` |
| | 98-154 | `gm_make_writer()` (size cap), `gm_curl_fetch()` (pins the resolved IP), `gm_fetch_following()` (manual redirects, re-checked each hop) |
| | 156-167 | Main: validate `url`, fetch, require `BEGIN:VCALENDAR`, echo as `text/calendar` |
| `groveminder-secrets/calendar.php.example` | 1-22 | Template for the server-side calendar credentials file (git-ignored when copied) |

### Firestore

| File | Lines | What is there |
|---|---|---|
| `firestore.rules` | 12-26 | `isAdmin()`, `isText()`, `hasText()` |
| | 27-34 | `admins/{uid}`: own entry readable, never writable from a client |
| | 35-41 | `config/{doc}`: public read, admin write, `icalUrl` refused |
| | 42-47 | `private/{doc}` (`calendar`, `rates`): admin only |
| | 48-61 | `testimonials/{doc}`: anyone creates a well-formed pending entry, admin reads/updates/deletes |
| | 62-78 | `bookings/{doc}`: same shape rules, `status` must start `pending` |
| | 79-83 | Catch-all deny |
| `firebase.json` | 1-7 | Rules path and the emulator port (8085) for the tests |

Data model: `config/settings` (public: contact email, payment handles, `availableDates`,
`services` with public rates, `testimonials`, `faq`, `theme`, `emailTemplates`), `private/rates`
(hidden rates), `private/calendar` (iCal URL, push method, credentials unless the server file
exists), `bookings` and `testimonials` collections, `admins/{uid}` allow-list.

### Tests and tools

| File | Lines | What is there |
|---|---|---|
| `tests/php/run.sh` | 1-36 | Scratch copy of the site under two `php -S` servers (one with the admin check stubbed), SMTP sink, `check`/`refute`/`post`/`jwt` helpers |
| | 38-87 | Method, size, token and `ical-proxy` checks; `calendar_unit.php` run at 66; server calendar file end to end at 70 |
| | 88-284 | Mailer: bot checks, visitor-copy content, quotas, `mailDomain`, private rate-limit folder, header injection |
| | 285-481 | Coverage pass: CalDAV/Google push and discovery branches, mailer recipients and Reply-To, operator forms, 5/h limit at 475 |
| `tests/php/calendar_unit.php` | 1-383 | Loads helpers out of the PHP files by name; address checks 32, redirect hops 48, size cap 91, CalDAV hosts 100, then secrets file, iCal text and the other helpers |
| `tests/php/ratelimit_file.php` | 1-15 | CLI helper to find and exercise a rate-limit bucket |
| `tests/php/smtp_sink.py`, `mail_to.py` | | Local SMTP sink and a reader for its log |
| `tests/rules.test.js` | 15-58 | Emulator setup, `anon`/`user`/`admin` contexts, fixtures |
| | 60-304 | 58 tests grouped by collection (admins, config, private, testimonials, bookings, catch-all); optional fields as empty strings and wrong types 182; remaining access branches 275 |
| `tests/pages/harness.mjs` | 1-170 | `loadPage(page, {now, config, storage, seed, beforeApp, fetch})` in jsdom, fixed clock, CDN scripts stubbed; `fill`, `click`, `demoData`; `GM_ROOT` points it at another copy of the product |
| `tests/pages/*.test.mjs` | | `smoke`, `index-calendar` (a1, a2, a5), `index-forms` (a3, a4, a6, g6), `admin-config` (b1-b7), `admin-bookings` (c2, c5, c8, g3), `admin-calendar` (c3, c4, c6, c7, c9), `admin-content`, `demo-core` (f1, f4, `site-core.js`) |
| `tests/pages/coverage.mjs` | 1-84 | V8 function coverage of the page scripts, inline blocks included |
| `tests/mutate.mjs` | 1-111 | Mutation runner for `tests/mutations.json` (`{file, find, replace, run, why}`) |
| `tests/package.json` | 1-18 | `test:rules`, `test:csp`, `test:pages`, `coverage:pages`, `test:mutations`; dev dependencies only |
| `tools/csp-hashes.mjs` | 1-40 | Rewrites or checks the CSP hash lists (CRLF normalised) |
| `tools/preview.ps1` | 1-66 | Local preview builder and server |
| `tools/deploy.sh` | 1-119 | SFTP upload used by both deploy workflows; env-driven, pinned host key |
| `.github/workflows/deploy.yml` | 1-33 | Demo deploy on push to `master` |
| `theme-template/deploy.yml` | 1-49 | Deploy workflow for a theme repo (four `CHANGE` values, SHA-pinned product) |

### Docs

| File | What is there |
|---|---|
| `README.md` | Stack, demo, new-site setup (Firebase, admin user, rules, theme repo, deploy key, secrets, push), file table, admin features, security, upgrade notes for v1.1.0 and v1.2.0, tests |
| `docs/security-review-2026-11-06.md` | 17 findings (1 high, 4 medium, 12 low), all fixed in code except two live settings (M3 App Check enforcement, L11 API key restriction) |
| `docs/overhaul-state.md` | Ledger for the ten-session overhaul; read first, update last |
| `.impeccable.md` | Same text as the Design Context below (kept in step by hand) |

### Conventions worth knowing

- Visitor text is escaped before rendering (`esc()` in `index.html`, `escHtml()` in `admin.html`).
- The browser never chooses mail recipients; `mailer.php` does, from the saved settings.
- The admin pages send the Firebase ID token in `X-Firebase-Token`; PHP verifies it by reading
  `admins/{uid}` through Firestore with that token.
- Demo mode (`SITE_CONFIG.demo`) swaps Firebase and `fetch` for `demo-firebase.js`; nothing else
  branches on it.
- Both pages are CRLF in the checkout; the CSP hash tool normalises line endings, so hashes match
  the LF files on the server.

## Design Context

### Project
GroveMinder — a reusable, themable template for a personal booking and availability site. A single `site-config.js` (data only; the logic that reads it is `site-core.js`) customises identity, copy, default content, and theme; the admin panel (`/admin.html`) lets the operator manage the site at runtime, including switching between named colour themes saved to Firestore.

### Users
**Visitors (public site):** People considering booking a personal service from the operator. The primary job is to feel confident enough to reach out. Trust, warmth, and credibility are the deciding factors.

**Admin (the operator):** A solo operator managing a small business or practice. Needs a calm, efficient panel for handling availability, bookings, testimonials, services, FAQ, and appearance — not a complex dashboard.

### Brand Personality
**Three words: Warm, considered, trustworthy.**

The template should feel personal rather than corporate, considered rather than templated. Each detail (serif headlines, gold-style accents, soft backgrounds, a single emoji as identity mark) is meant to read as "chosen", not "defaulted".

### Aesthetic Direction
- **Themable palette.** The system uses six theme variables: `--primary`, `--primary-light`, `--primary-dark`, `--accent`, `--accent-light`, `--bg`. Five named presets ship in `site-core.js`: **Grove** (forest green + amber), **Coastal** (navy + gold), **Lavender** (plum + dusty rose), **Slate** (charcoal + emerald), **Terracotta** (rust + sun gold). New presets go in the `THEMES` object in `site-core.js`.
- **Typography:** Playfair Display for display, headings, and anything that should feel considered or elegant. Lato for all UI, body copy, and functional text. Italic Playfair for taglines and pull quotes.
- **Spatial rhythm:** Generous. Wide section padding (5.5rem), breathing room inside cards. Never pack elements tightly.
- **Motion:** Subtle and purposeful — the floating hero emoji is the personality in code. Hover effects lift cards and buttons slightly (`translateY(-2px)` to `-3px`). Nothing bouncy, nothing aggressive.
- **Theme-aware tints.** Hardcoded `rgba()` values are avoided — translucent shades use `color-mix(in srgb, var(--accent) X%, transparent)` so they re-tint correctly when the theme changes.

### What This Should NOT Look Like
- **Corporate or cold** — never feel like a staffing agency, HR platform, or marketplace. No hard edges, no clinical white, no grid-heavy data layouts.
- **Cluttered or busy** — one focal point per section. Let silence do work.
- **Generic or template-y** — even though this *is* a template, every detail should feel chosen.

### Design Tokens
```
--primary:       theme primary dark (text on light, dark backgrounds)
--primary-light: hover/gradient partner for --primary
--primary-dark:  darker variant for hero gradient and footer
--accent:        accent colour (CTAs, active states, dividers, hover highlights)
--accent-light:  hover on accent elements
--bg:            soft warm page/card background
--white:         #FFFFFF (card surfaces on bg)
--text:          #2D2D2D (body copy)
--text-light:    #666666 (secondary text, hints, metadata)
--danger:        #e74c3c
--success:       #27ae60

Font stack: 'Playfair Display' (headings), 'Lato' (body/UI)
Border radius: 4px (inputs/buttons), 8–10px (cards), 12px (prominent cards)
Content max-width: 1100px (public), 860px (admin)
Card shadow: 0 4px 20px color-mix(in srgb, var(--primary) 8%, transparent)
```

### Design Principles

1. **Trust through restraint.** Visitors are deciding whether to invite this operator into their space. Clutter creates doubt; space creates confidence. When in doubt, remove rather than add.

2. **Personal over institutional.** Serif type, warm backgrounds, handcrafted details. Every touch point should feel like it came from a person, not a product team.

3. **Accent is precious — spend it carefully.** The accent colour signals "this matters." CTAs, active states, dividers, hover highlights. The moment it appears everywhere, it means nothing.

4. **Magical detail, practical function.** The charm lives in small decisions — italic taglines, a floating emoji, a warm success message. Not in complexity, decoration, or animation for its own sake.

5. **Theme without rewrites.** Anything visual should respond to the theme variables. Avoid hardcoded hex/rgba in component CSS — use `var(--*)` or `color-mix()` so changing themes from the admin panel actually changes the site.
