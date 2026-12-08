# GroveMinder

A reusable, themable template for a personal booking and availability site: a public page where
visitors check availability and send a booking, question, rate or reference form, and a
password-protected admin panel where the operator manages it all. Static HTML/CSS/JS with no build
step, Firebase (Firestore + Auth) behind the admin panel, and four small PHP endpoints for email,
calendar push and iCal sync. A real site is a small "theme" repo (`site-config.js` plus images) laid
over this product at deploy time; this repo itself deploys the demo ("Wren's Garden Care") to
metacrystal.com/groveminder. Released as annotated tags up to `v1.4.0` (2026-12-08, merge `8686a45`).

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

### Tests (all pass on `master` at `v1.4.0`, 2026-12-08)

| Suite | Command (repo root) | Needs | Covers |
|---|---|---|---|
| PHP checks (571, plus 348 calendar, 68 reminder, 58 busy and 96 sms unit checks; B46c) | `bash tests/php/run.sh` | PHP, Python, curl, Git Bash | All four endpoints under `php -S`, Firestore pointed at a closed port, mail to a local SMTP sink |
| CSP hashes | `Set-Location tests; npm run test:csp; Set-Location ..` | Node | The sha256 hash list in each page's CSP `<meta>` matches its inline `<script>` blocks |
| Firestore rules (89) | `Set-Location tests; npm run test:rules; Set-Location ..` | Node, Firebase CLI, a JDK | Every rule in `firestore.rules` under the emulator, a pass and a fail case each, plus empty-string and wrong-type optional fields |
| Pages (503) | `Set-Location tests; npm run test:pages; Set-Location ..` | Node | `index.html` and `admin.html` in jsdom, demo mode, no network; a `todo` test would mark a known bug not yet fixed (none left since phase 10) |
| Tools (15: setup and mutation runner, 1 skipped on Windows) | `Set-Location tests; npm run test:setup; Set-Location ..` | Node, Windows PowerShell, Git Bash | `tools/setup.ps1` on scratch theme folders with a fake `firebase.cmd` (skipped off Windows); `tests/mutate.mjs` restores files and kills the whole check tree on a timeout (B22; the SIGTERM case is skipped on Windows) |

Page function coverage: `npm run coverage:pages` in `tests` (lists functions no test reaches).
Mutation check: `npm run test:mutations` in `tests` applies each entry of `tests/mutations.json`
(page ones to a scratch copy, rules and PHP ones in place and restored) and fails if a suite still
passes. It needs everything the suites need and takes a long time; `MUT_JOBS` sets the parallel page
runs. If port 8099 or 2525 is busy, set `$env:PHP_TEST_PORT` / `$env:SMTP_PORT` before `run.sh`.
`npm run check:mutations` (B47) runs nothing and lists the entries whose `find` no longer occurs exactly once.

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

Line numbers were refreshed against the code in overhaul phase 9 (branch `overhaul/phase-9`,
2026-11-11). Search for the symbol if a range has drifted since.
Backlog rows since then (B4-B7, B11) moved ranges in `index.html` and `mailer.php` (the `admin.html` table was refreshed after B14c); new
symbols: `applyStructuredData()` (index.html, B7), `requestReview()` (admin.html, B11), `pay_link_line()`
(mailer.php, B6, payment link in `booking_confirmed`). See `docs/BACKLOG.md` Done.

### Configuration and shared logic

| File | Lines | What is there |
|---|---|---|
| `site-config.js` | 1-96 | `SITE_CONFIG`: the one data file a site edits. `firebase` 11-18, `appCheckSiteKey` 23, identity (`siteName`, `navEmoji`, `tagline`, `heroDesc`) 26-29, `mailDomain` 35, `heroImage` 39, `theme` 45, `colors` overrides 49, `themePicker` 60, `copy` overrides 65, `privacyUrl` 66 (B17, footer link to the privacy notice; key positions since then: search), `defaultServices` 81, `defaultTestimonials` 89, `defaultFaq` 91 |
| `site-config.demo.js` | 1-83 | The demo's `SITE_CONFIG` with `demo: true` (27); deployed as `site-config.js` by this repo; "Garden Tidy-Up" has one intake question (B29); "Lawn Care" is `repeatable` (B31) |
| `site-core.js` | 11-60 | `THEMES`: the five presets (grove, coastal, lavender, slate, terracotta), six colours each |
| | 62-82 | `THEME_VARS` 62 (theme key to CSS variable name), `applyTheme(themeKey, overrides)` 66 sets the CSS variables, `siteTheme(savedKey)` 76 picks preset vs. saved |
| | 83-112 | `SITE_COLORS` 83, document title, generated favicon (canvas, `navEmoji` on `--primary`) |
| | 113-147 | `startAppCheck()`: optional Firebase App Check with reCAPTCHA v3; resolves either way |
| | 148-162 | `COPY_DEFAULTS` 148 and `siteCopy(key)` 163: default UI wording, overridable from `SITE_CONFIG.copy` (`privacyLink` 160, B17; `accessibilityLink` B24; 5 `repeat*` keys for the B31 "How often?" select; `partAm`/`partPm`/`partDay`/`partAny` for B32 part-days; 15 keys for the wording `index.html`'s scripts write, B25); B46c `smsOptIn` (the "Text me a reminder the day before" label) |
| | 186-216 | Locale (B25): `siteLocale()` (`SITE_CONFIG.locale` if Intl knows it, else `en-US`), `monthLabel()`, `weekdayLabels()` (two letters, Sunday first), `shortDate()`; used by both calendars and admin `fmtDate()`; B33b `newToken()` near the end (20 chars `[A-Za-z0-9]`, `crypto.getRandomValues`, rejection sampling: the quote id is the token); B33c: 15 `quote*` copy keys at the end of `COPY_DEFAULTS` (accept panel wording) |
| | (search) | Shared page helpers (B44), after the Locale section: `escHtml(str)`, `localIso(d)` (local date, not UTC), `publicService(s)` (drops a hidden rate), `siteDefaultLists()` (fresh `{services, testimonials, faq}` from `SITE_CONFIG.default*`); used by `index.html`, `admin.html` and `demo-firebase.js` `seed()` |
| `demo-firebase.js` | 1-265 | Offline Firebase stand-in, active only when `SITE_CONFIG.demo`. `localStorage` store (`load`/`save` 19-26, `newId` 26), `seed()` 29 (local `day(n)` dates, B23), `resetDemo()` 77, fake Firestore (`docSnap` 85, `querySnap` 89, `resolve` 96, `docRef` 102, `query` 125), `db`/`auth` objects 146-176, `fetch` override that answers the PHP endpoints 177-205 (`cron_status` 183 answers a run an hour ago, B14c), demo bar CSS 207, `note()` 223, `addBanner()` 239 (sets `--gm-bar-h`); B30: seeded `busy` feed 69, `busy_feed`/`busy_dates`/`cron_status.busy` answered from it (`busyUpcoming` 182, `busySummary` 187); B32c: seed has two part-days (`availableParts`, one `am`, one `pm`) and booking `b2` carries `part: 'pm'`; B33c: `batch()` 159 (set/update/delete, an update of a missing doc fails before any write), `quote_accepted` answered 254; the seeded open quote `DemoQuote00000000002` can be accepted at `index.html#quote=DemoQuote00000000002`; B46c: `cron_status` gains `sms` (configured), `booking_confirmed` answers `smsQueued` from the post's `sms: true` |
| `email-templates.json` | 1-12 | Default subject/body for the eleven mail types (`booking_visitor`, `booking_admin`, `booking_confirmed`, `booking_declined`, `reference_visitor`, `question_*`, `rates_*`, `review_request`, `booking_reminder` (B14b)); `{placeholders}` filled by `mailer.php`; `booking_admin` has `{answers}` after `{notes}` (B29); `booking_admin`, `booking_visitor` and `booking_confirmed` have `{repeat}` (B31) and `{part}` right after it (B32c); B33b: `rates_admin` ends with `{requestLink}`, twelfth type `quote_offer` (`{price}` `{quoteNote}` `{validUntil}` `{quoteLink}`); B33c: `quote_accepted_admin` (`{bookingLink}`) and `quote_accepted_visitor` (`{replyWindow}`); B46b: `booking_reminder_sms` after `booking_reminder` (body only, empty subject, one line of at most 320 characters), fifteen in all; B46b `booking_reminder_sms` (body only); B46c `{sms}` in `booking_admin` after `{part}` |

### Public site: `index.html` (1631 lines)

| Lines | What is there |
|---|---|
| 1-17 | Head: CSP `<meta>` with hashed inline scripts, fonts, `site-config.js`, `site-core.js` |
| 18-874 | All CSS. Theme variables 24-33, shared tokens `--line` 34, `--on-dark` 35, `--on-dark-soft` 36, `--glass` 37, `--gm-bar-h` note 40; nav 53, hero 119 (`.hero-image` 157), buttons 201, sections 248, services 308, booking calendar 367, booking form 489, Q&A form 550, rates form 558, testimonials 602 (placeholder 619, honeypot `.website` 633), star picker 706, Q&A 722, rates 775, pay 792, footer 836, mobile 848 |
| 879-894 | `<nav>` with `#navLinks`, `#navBook`, `#navAsk` |
| 897-908 | `#hero` (`#heroTitle`, tagline, floating emoji or hero image) |
| 911-917 | `#services` cards |
| 920-993 | `#book`: availability calendar and `#bookingForm` 957; `#b-questions` 982 (B29, under the service row), then `#b-repeat-wrap` 983 with the `#b-repeat` select (B31, hidden unless the service is repeatable); `#b-part-wrap` 1008 with the `#b-part` "Time of day" select under the date row (B32c, hidden until a date is picked); B46c `#b-sms-wrap` (hidden) with the checkbox `#b-sms` under `#b-phone` |
| 996-1044 | `#testimonials` and `#refForm` 1009 (reference submission, keyboard star picker) |
| 1047-1080 | `#qa`: FAQ accordion and `#qaForm` 1059 |
| 1083-1125 | `#rates` and `#ratesForm` 1095 |
| 1128-1145 | `#pay` (Venmo, Cash App, Zelle handles) |
| 1150-1153 | Footer; `#footerPrivacyWrap` / `#footerPrivacy` 1152 (B17, hidden unless `privacyUrl` is set) |
| 1153-1189 | Inline script 1, `applyMeta()`: brand, hero and labels from `SITE_CONFIG` before Firebase loads; privacy link 1195-1201 (B17: an https address or a bare page name only) |
| 1192-1197 | Firebase compat scripts (app, firestore) with SRI, then `demo-firebase.js` |
| 1198-1629 | Inline script 2: `appCheckReady` 1201, `db` 1202, `DEFAULTS` 1205 (`siteDefaultLists()`, B44); `loadConfig()` 1224 reads `config/settings`; `applyConfig(cfg)` 1233 renders services, rates, testimonials, FAQ, pay; `notify(form, vars)` 1314 posts to `mailer.php`, `showSendError()` 1330, `clearSendError()` 1342; `esc()` 1346; `looksLikeBot()` 1353 (B37: reads `sinceLoad()`, the same number `notify()` sends as `elapsed`; `BOT_MIN_MS` 3000 as in `mailer.php`) and `validateForm()` 1358; `renderCalendar()` 1398 (month grid; prev/next 1446); mobile nav 1454; booking submit 1462, Q&A and rates submits through one `mailForm(successId, send)` (B38); Zelle copy button 1533; `highlightStars()` 1554; reference form submit 1568; `initFaqAccordion()` 1603. B29 intake questions: `SERVICE_QUESTIONS` 1247 (filled in `applyConfig()` 1316, keyed by service name), `renderQuestions()` 1539 (on `#b-service` change, one `.form-group` per question, slots `b-q1`..`b-q5`), `readAnswers()` 1565; the booking submit saves `answers` only when non-empty and sends them to `mailer.php` as a list. B31 repeat visits: `SERVICE_REPEAT` 1263 (services with `repeatable: true`), `renderRepeat()` 1599 (called from `renderQuestions()`), `readRepeat()` 1604; `repeat` saved and sent only when chosen; copy keys set in `applyMeta()`. B30: `BUSY_DATES` 1246, `loadBusyDates()` 1266 (posts `busy_dates`, drops those days from `AVAILABLE_DATES`, ignores any failure). B32c part-days: `AVAILABLE_PARTS` 1279 (from `availableParts` in `applyConfig()`), `keptParts()` 1579 (as admin), `partOf()` 1589, `renderPart()` 1595 (all three choices for an all-day day, only its part for a part-day), `readPart()` 1610; `renderCalendar()` adds `.part-am`/`.part-pm` (CSS 463) and the part to the title; `part` saved and sent only when "am"/"pm". B33c quote accept (index.html now 2052 lines; CSS `.quote-card` 583, markup `#quote` 947 before `#services`): `QUOTE_ID` 1911, `quoteHashId()` 1915, `quoteMillis()`, `quoteDates()` 1926 (first 60 open days from today, busy days already out), `renderQuoteDates()` 1935 (also from `loadBusyDates()`), `quoteState()` 1956 (open / accepted / closed), `quoteFacts()`, `renderQuote()` 1972 (focus to `#quoteTitle`), `openQuoteLink()` 1994 (after `loadConfig()`, and on `hashchange`), `notifyQuoteAccepted()` 2007 (only `quote` and the bot fields), `#quoteForm` submit 2015 (one `db.batch()`: booking with `quoteId`/`price`/`part`, quote accept update). B46c text opt-in (search): `applyConfig()` shows `#b-sms-wrap` only for `cfg.smsReminders === true`, `readSms()` (shown and ticked), `validateForm()` makes `#b-phone` required when ticked, `smsOptIn: true` saved and sent to `notify()` only when ticked; CSS `.check-row` after the form-group CSS |

### Admin panel: `admin.html` (2351 lines, ranges refreshed after backlog B14c, 2026-12-04; B27 added about 40 lines after line 1105 and 2036, so later ranges drift by up to 40: `ADMIN_PAGE`, `bookingPages`, `testimonialPages`, `setMoreButton()` before `loadPendingSubmissions()`, "Show older bookings" and "Show more submissions" handlers before `renderBookingList()`; B28 added about 150 lines in the iCal sync block, so rows after it drift by up to 190 more: search the symbol)

| Lines | What is there |
|---|---|
| 1-17 | Head: CSP `<meta>`, fonts, `site-config.js`, `site-core.js` |
| 18-836 | All CSS. Theme variables 24-34, shared tokens `--line` 35 and `--line-strong` 36, `--gm-bar-h` note 107; login 49, admin layout 89, form elements 181, calendar grid 259, services 352, toggle switch 368, buttons 422, inline error/success 471, toast 494, calendar sync 515, testimonial cards 582, FAQ rows 607, rates 619, booking cards 649 (`.booking-badge.reminder` 717, B14c), theme picker 719, responsive 768 (tab bar wraps under 600 px 775, B15). Utility classes from 781 that replaced inline styles: `.note` (hint text), `.ctl` (form control, with `bold`, `fs-85`, `gap`, `area`, `min-60`, `mono`, `lg`, `stars` variants), plus `.btn-block`, `.btn-danger-outline`, `.err`, `.field-group`, `.flex-1`, `.row-center`, `.tmpl-hint` and similar one-liners; first-run `.setup-card` 795 (B12), `.switch-label` 807 (B14c) |
| 841-862 | `#screen-login` with `#loginForm` 848 |
| 864-886 | `#screen-admin` header and `.tab-nav` 875 (settings, calendar, services, testimonials, faq) |
| 887-1032 | `#tab-settings`, in page order: `#setup-card` 888 (B12 "Finish setting up" checklist, `#setup-list`, `#setup-hide`), `#appearance-section` theme picker 894, contact email, payment handles, import available dates (iCal URL), auto-add to calendar (push method and credentials), Reminders 1015 (B14c: switch `#cfg-reminders` 1018, timer status line `#cron-status` 1024), email template editor 1026; B30 busy calendar under the iCal import: `#cfg-busy` 976, `#busySaveBtn`/`#busyRemoveBtn`, `#busy-status` 983; B46c under `#cron-status`: switch `#cfg-sms`, hint, `#sms-status` |
| 1033-1065 | `#tab-calendar`: availability grid, "Sync from Calendar", booking requests |
| 1066-1078 | `#tab-services` (services and rates) |
| 1079-1094 | `#tab-testimonials` (pending and approved) |
| 1095-1102 | `#tab-faq` |
| 1110-1123 | Inline script 1, `applyMeta()`: brand on the login screen; hides the theme picker when `themePicker: false` |
| 1126-1133 | Firebase compat scripts (app, auth, firestore) with SRI, then `demo-firebase.js` |
| 1135-1224 | Inline script 2 start: Firebase init, `DEFAULTS` 1143 (`reminders: false`, lists spread from `siteDefaultLists()`, B44), `config` state; auth: `isAdminUser()` 1160 (checks `admins/{uid}`), `showLoginError()` 1165, `onAuthStateChanged` 1174 (signs out non-admins; calls `loadCronStatus()` 1192), login and logout handlers; B46c `smsReminders: false` in `DEFAULTS`, `#cfg-sms` in `populateUI()`/`harvestUI()` |
| 1225-1361 | Config: `loadConfig()` 1225 (merges `config/settings` with `private/rates`), `publicService()` now in `site-core.js` (B44), `saveConfig()` 1262 (splits hidden rates into `private/rates`), `populateUI()` 1296; setup card (B12): `setupHidden()` 1316 (localStorage `groveminder-setup-hidden`), `missingSetup()` 1320, `renderSetupCard()` 1333; `harvestUI()` 1348 |
| 1362-1390 | Appearance: `renderThemePicker()` 1362, `selectTheme()` 1383 |
| 1391-1487 | Availability calendar: `renderAdminCalendar()` 1407, `toggleDate()` 1446, `updateCalCount()` 1459, `clearMonth()` 1465, `addWeekdays()` 1472. B32b part-days (ranges drift, search): `toggleDate()` cycles closed / all day / am / pm, `DAY_PARTS`, `dayPart()`, `keptParts()` (load and save: valid parts of listed days only), `clearParts()` (whole-day helpers and `importDates()`), `markDay()` (`.part-am`/`.part-pm` half fill, part in the title); `saveConfig()` leaves `availableParts` out when empty; legend `#calLegend` under the grid |
| 1517-1640 | Services and rates: `renderServicesList()` 1517, intake questions (B29) `MAX_QUESTIONS` 1584, `addQuestionRow()` 1585, `updateQuestionAdd()` 1602, `readQuestions()` 1605 (trimmed, empty dropped, 100 chars, five), `readServicesFromUI()` 1612, `withQuestions()` 1630 (no key when none); B31 "Offer repeat visits" checkbox `.svc-repeat`, `withRepeat()` 1664 (key only when ticked); tab switching after |
| 1601-1878 | iCal sync: `syncCalendar()` 1601 (via `ical-proxy.php`; note for recurring events not expanded 1620), `MAX_EVENT_DAYS` 1653 (366-day cap per event and recurrence window), `MAX_RRULE_OCCURRENCES` 1655 (500 per event), `noonDate()` 1663, `parseIcal()` 1669, `eventDays()` 1705, `addSpan()` 1715, `icalExdates()` 1726; B28 `RRULE` expansion: `parseRrule()` 1740 (DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH; anything else null = not expanded), `expandRrule()` 1768 (today to +366 days, COUNT from DTSTART, EXDATE removed), `rrulePeriodsBefore()` 1790, `rrulePeriod()` 1803, `monthDays()` 1832; `icalDT()` 1851, `fmtDate()` 1866, `importDates()` 1870 |
| 1707-1832 | Testimonials: `loadPendingSubmissions()` 1707, `approvePending()` 1745, `rejectPending()` 1772, `renderApprovedList()` 1788, `readApprovedFromUI()` 1816 |
| 1833-1868 | FAQ: `renderFaqList()` 1833, `readFaqFromUI()` 1854 |
| 1869-1975 | Calendar push settings in `private/calendar`: `loadCalConfig()` 1877, `populateCalUI()` 1889, `harvestCalUI()` 1902, `saveCalConfig()` 1914, `updateCalFields()` 1920; CalDAV "Find my calendars" handler 1930 |
| 1977-2008 | Deep link (B13b): `pendingBookingId` 1977, `readBookingHash()` 1978 (`#booking=<id>`), `openBookingLink()` 1986, `handleBookingLink(rows)` 1989 (highlight, focus Confirm, not-found/decided toasts), `hashchange` listener 2007 |
| 2009-2175 | Bookings: `loadBookings()` 2009, `renderBookingList()` 2049, `noteHtml()` 2086, `showPendingEmptyIfNone()` 2090, `authHeaders()` 2100 (`X-Firebase-Token`), `setBookingStatus()` 2105, `confirmBooking()` 2120 and `declineBooking()` 2132 (both send the booking `id`, B14c), `REMINDER_BADGE` 2140, `remindersQueued` 2141 and `noteReminderQueued()` 2143 (B14c: saves `reminderQueued` on the booking, "Reminder queued" note), `CAL_RETRY_BTN` 2170, `calPushResult` 2171, `calPushFailed()` 2173, `addCalRetry()` 2178 and `retryCalPush()` 2185 (B18: "Retry adding to calendar" on a confirmed card with `calPushed: false`), `requestReview()` (B11); `bookingAnswers()` 2349 and `answersHtml()` 2355 (B29: answers under the notes, `.booking-answers`, escaped); B31 `REPEAT_COPY` 2403, `bookingRepeat()`, `repeatBadge()` 2407 (`.booking-badge.repeat` after the status badge); `buildVars()` passes `repeat`; B32c `PART_COPY` 2489, `bookingPart()`, `partBadge()` 2493 (`.booking-badge.part` after the repeat badge), `buildVars()` passes `part`; B46c (search): card note `.sms-optin` "Text reminder" when `smsOptIn === true`, `confirmBooking()` adds `sms: true` only then, `SMS_BADGE`/`smsQueued`/`noteSmsQueued()` ("Text queued", saves `smsQueued`), `.booking-badge.sms` CSS with `.reminder` |
| 2176-2301 | `calPush(booking)` 2219 posts to `cal-push.php`; `EMAIL_TEMPLATE_TYPES` 2217 (eleven, `booking_reminder` B14c); `sendMail(form, vars, extra)` 2240 posts to `mailer.php` and returns its reply; `fmtAgo()` 2257 and `loadCronStatus()` 2266 (B14c, admin-only `cron_status`, fills `#cron-status`); `buildVars()` 2290; B46c `booking_reminder_sms` entry with `bodyOnly: true`, `renderSmsStatus()` after `loadCronStatus()` (from `cron_status.sms`) |
| (search) | Quotes tab (B33b, `#tab-quotes` after Calendar): `QUOTE_LIMIT` 50, `readQuoteHash()`/`openQuoteLink()`/`handleQuoteLink()` (`#quote=<id>`), `quoteMillis()`, `loadQuotes()` (requested / open / accepted lists, rules-redeploy note on a read failure), `quoteCard()`, `quoteVars()`, `mailQuote()` (`quote_offer`, failed mails in `quoteMailFailed`), `sendQuote()`, `resendQuote()`, `askDeleteQuote()`; `.quote-card`/`.quote-fields` CSS after the booking badges. B33c: `quotedBadge()` 2519 ("Quoted <price>", escaped, after the part badge; `.booking-badge.quoted`), `bookingRows()` CSV adds `price`, `quoteId` after `part`; `EMAIL_TEMPLATE_TYPES` has the two `quote_accepted_*` types last |
| 2302-2341 | Email templates: `renderTemplateEditor()` 2302, `readTemplatesFromUI()` 2331; B46c: a `bodyOnly` type has no subject input and saves `{body}` only |
| 1030-1036 | Settings → Backup (B16): `#exportBookingsBtn`, `#exportTestimonialsBtn`, `#exportSettingsBtn` |
| 2351-2424 | CSV backup (B16): `csvCell()` 2354 (quotes, defuses `= + - @` tab CR), `toCsv()` 2363, `downloadCsv()` (BOM, CRLF), `exportCsv()`, `bookingRows()` 2737 (all, not 100; `answers` column after `notes`, B29; `repeat` after `answers`, B31; `part` after `repeat`, B32c), `testimonialRows()` 2408, `settingsRows()` 2416 (no `private/calendar`); B46c `smsOptIn` after `phone` |
| 2425-2432 | `showToast()` |

### PHP endpoints

| File | Lines | What is there |
|---|---|---|
| `hp-lib.php` | 1-25 | Direct-access guard 6; `hp_site_config()` 11: reads `siteName`, `mailDomain`, `siteUrl` (B13c, https only), Firebase project id out of `site-config.js`; `dayParts` via `gm_day_parts()` after it (B32d: `HH:MM` pairs, start before end, per-part fallback to 09-12 / 13-17) |
| | 26-59 | `hp_json()` 27, `hp_require_post()` 35, `hp_input()` 39 (64 KB JSON body cap), `hp_one_line()` 47, `hp_multi_line()` 53 |
| | 60-69 | `hp_mail_from()`: `noreply@` + `mailDomain` |
| | 103-160 | `hp_curl()` 107 (B45: one https request, `{code, body, error}`; also used by the Google calls in `cal-push.php`, never by the IP-pinned fetches), `hp_http()` 124 (its `[code, body]` wrapper), Firestore REST helpers `hp_fs_value()` 131, `hp_fs_fields()`, `hp_fs_get()` 152 |
| | 124-153 | `hp_public_settings()` 124 (`config/settings`), `hp_require_admin()` 136 (reads `admins/{uid}` with the caller's token; Firestore verifies the signature) |
| | 154-198 | `hp_data_dir()` 154 (private `groveminder-data` folder next to the web root) and `hp_rate_limit()` 174 (file buckets, site-wide buckets fail closed) |
| | 199-246 | Shared address checks: `gm_ip_is_public()` 199, `gm_resolve_host()` 236 (used by `ical-proxy.php` and the CalDAV code) |
| | 268-372 | B30: the iCal fetch helpers moved here from `ical-proxy.php` unchanged: `GM_ICAL_MAX_BYTES`/`GM_ICAL_MAX_REDIRECTS` 268, `gm_check_url()` 273, `gm_redirect_target()` 291, `gm_make_writer()` 305, `gm_curl_fetch()` 316 (pins the resolved IP), `gm_fetch_following()` 347 |
| | 374-600 | B30 busy-calendar parser, a PHP port of admin `parseIcal()`: date helpers `gm_iso_*` 377-395, `gm_ical_dt()` 401, `gm_ical_event_days()` 418, `gm_ical_add_span()` 426, `gm_ical_exdates()` 436, `gm_rrule_parse()` 446, `gm_rrule_expand()` 476, `gm_rrule_month_days()` 534, `gm_ical_busy_days()` 559 (skips `TRANSP:TRANSPARENT` and `STATUS:CANCELLED`) |
| `mailer.php` | 1-29 | Design note; CLI timer entry 22 (`php mailer.php cron`, runs before `hp_require_post()`); input 29 |
| | 30-92 | `FORMS` map 31; keyed web timer `form: cron` 46 (404 without `../groveminder-secrets/cron.php` or a key under 32 chars, `hash_equals` on `X-Cron-Key`, site-wide bucket `cron` 12/h); `cron_status` 56 (admin only); bot checks 69-73 (`website`, `elapsed` >= 3 s); rate limits 78-79: 5/h per IP, 100/day site-wide; B33c public form `quote_accepted` 41: `$raw` replaced from `gm_accepted_quote()` 117 (404 unless accepted), `{price}` and the admin `{bookingLink}` from the document, sent 557 (bucket `quote-<id>` 1/h site-wide, both copies through `admin_copy_vars()`); `gm_read_quote()` 329 (the PHP tests swap it for `quotes/<id>.json`), `gm_accepted_quote()` 335 (accepted, `acceptedAt` within 30 minutes) |
| | 93-161 | Template variables, sanitised; `{answers}` 104 (B29: booking form only, at most five `{q, a}`, `hp_one_line` 100/300, empty skipped); `REPEAT_WORDING` 135 and `{repeat}` (B31: "\nRepeats: every week" from the three values only, kept in visitor copies); `PART_WORDING` 139 and `{part}` (B32c: "\nTime of day: morning" from `am`/`pm` only, kept in visitor copies); B33b `{requestLink}` after `{bookingLink}` (rates form, valid id, operator copy only) and the `quote_offer` admin form's `$quote` vars (price 40, note 1000, `validUntil` date, `{quoteLink}` `<siteUrl>#quote=<id>`), passed by `admin_copy_vars()`; settings and default templates; `{bookingLink}` (B13c); B46c `{sms}` after `{part}` ("\nText reminder: yes", booking form, `smsOptIn === true` only) |
| | 162-242 | `visitor_copy_vars()` 162 (no visitor text in visitor copies; `answers` '' 169), `admin_copy_vars()` 168, `pay_link_line()` 179, `recipient_key()` 193, `fill()` 200, `render_template()` 205, `send_template()` 211, `gm_send_mail()` 218 |
| | 230-358 | Reminders (B14b): `gm_now()` 236 (`GM_NOW` honoured on the CLI only), `gm_valid_id()` 320, `gm_link_line()` 326 (B45: the `{bookingLink}`/`{requestLink}`/`{quoteLink}` line, '' without `siteUrl` or a valid id), `gm_valid_date()` 348, `gm_reminder_paths()` 251 (per-site `reminders-<hash>.json`, `.lock`, `cron-last-<hash>.json` in the data folder), `gm_write_json()` 264 (tmp + rename), `gm_with_queue()` 273 (flock), `gm_queue_reminder()` 286, `gm_drop_reminder()` 291, `gm_cron_run()` 410 (purge before today, tomorrow's from 09:00, 3 tries, 50 a run, heartbeat; B46b: the email part only with a `to`, the `sms` part on its own `sms.tries`/`sms.sentAt`, the 50 counts both, counts and heartbeat gain `sms`), `gm_cron_status()` 464 (B46b: `sms: {configured, sent, failed, waiting}`), `gm_cron_secrets_file()`, `gm_cron_key()` (ranges drift, search) |
| | 476-555 | B46b text reminders: `gm_sms_secrets_file()` 482 (`../groveminder-secrets/sms.php`), `gm_sms_settings()` 490 (twilio only, `AC`+32 hex, token, E.164 or `MG`+32 hex `from`, optional `countryCode`; else null), `gm_sms_number()` 510 (+8-15 digits as is, ten digits with the code), `gm_sms_text()` 523 (`booking_reminder_sms`), `gm_send_sms()` 533 (reads the file at send time; `GM_SMS_LOG_FILE` on the CLI only; one `hp_curl()` POST to the fixed Twilio host, Basic auth, 201 = sent; token never logged) |
| | 61-75 | B30 forms before the bot checks: `busy_feed` 64 (admin only, `{url}`, empty removes), `busy_dates` 71 (public, dates from today only, never the address) |
| | 383-471 | B30 busy calendar: file `busy-<hash>.json` in `gm_reminder_paths()`, `gm_busy_upcoming()` 389, `gm_busy_host()` 395, `gm_busy_summary()` 401 (host, never the address), `gm_busy_fetch()` 411 (`GM_BUSY_FEED_FILE` on the CLI only), `gm_busy_refresh()` 426 (failure keeps the last good days), `gm_busy_import()` 443 (run by `gm_cron_run()` after the reminders; heartbeat and `cron_status` gain `busy`), `gm_busy_save()` 456 |
| | 360-399 | Visitor send 361 with per-recipient quota 2/day and 50/day visitor copies in all (366-367); admin send 373; reminder queued on `booking_confirmed` with a valid `id`, `reminders: true` and a future date, dropped on `booking_declined` 381-397 (reply gains `reminderQueued`); B46b (search `B46: the same entry`): with `sms: true`, `smsReminders: true`, the provider file and a number, the entry gains `sms: {to, body}` (email part only with the email switch), reply gains `smsQueued` |
| `cal-push.php` | 1-22 | Admin only; rate limit 11; sanitises `booking` (`repeat` 19, B31; `part` and server-set `partHours` 21, B32d), reads `method` and `cal` 13 |
| | 23-96 | `b64url()` 23, `icalText()` 28, `bookingEnd()` 34, `repeatRule()` 57 (B31: `RRULE` for weekly/fortnightly/monthly, else ''), `bookingSpan()` (B32d: a valid `time` wins with a two-hour end, else `partHours`, else all day), `makeIcal()` 62 (RRULE after DTEND), `pushEmail()` 70 (.ics attachment) |
| | 97-296 | CalDAV (ranges drift, search): B41 `$caldavExactHost` before the caps (exact host only, set from `cal.caldavExactHost` or the server file, only tightens), size and redirect caps 97-98, `caldavRequest()` 105 (B42: the hop loop; `caldavHop()` after it is the one curl request, the body is re-sent on every hop), `xpathFor()` 171, `xpathQuery()` 180, `caldavStepError()` 185, `caldavRegistrableDomain()` 193, `caldavHostAllowed()` 203, `absoluteUrl()` 215, `discoverCaldav()` 232 / `discoverCaldavSteps()` 243, `pushCaldav()` 284 |
| | 384-475 | Google: `googleTokenRequest()` 385, `getGoogleToken()` 391 (service-account JWT), `googleEventBody()` 423 (B31 `recurrence`), `pushGoogle()` 456; both requests go through `hp_curl()` (B45) |
| | 400-425 | Server-side secrets: `calendarSecretsFile()` 400 (`../groveminder-secrets/calendar.php`), `loadCalendarSecrets()` 405, `applyCalendarSecrets()` 416 |
| | 506-554 | Main: apply secrets, pin the CalDAV host, dispatch on `method` at 538 (email, caldav, caldav_discover, google); every reply goes through `hp_json()` (B45) |
| `ical-proxy.php` | 1-20 | Admin only, HTTPS only, SSRF guard notes; `fail()` 14 (the fetch helpers and caps moved to `hp-lib.php` in B30) |
| | 21-34 | Main: `Missing url`, then `gm_fetch_following()` (its `gm_check_url()` is the only https check, B45), require `BEGIN:VCALENDAR`, echo as `text/calendar` |
| `groveminder-secrets/calendar.php.example` | 1-23 | Template for the server-side calendar credentials file (git-ignored when copied) |
| `groveminder-secrets/cron.php.example` | | Template for the web timer's `X-Cron-Key` (B14b; empty key = URL form off; git-ignored when copied) |
| `groveminder-secrets/sms.php.example` | | Template for the Twilio text-reminder file (B46b: provider, account SID, token, from, country code; empty = texts off; git-ignored when copied) |

### Firestore

| File | Lines | What is there |
|---|---|---|
| `firestore.rules` | 81-149 | B33c `isQuoteBooking()` 85 (booking `quoteId`/`price`: `get()` quote `open`, `getAfter()` `accepted` with this `bookingId`, name/email/service/price equal); bookings create allows `price` only with `quoteId` 112; B33b `quotes/{id}`: public create of a `requested` request (id `^[A-Za-z0-9]{20}$`, name/email/service/details), `get` anyone, `list`/`delete` admin; `update` admin or the B33c accept 137 (open, before `expiresAt`, only `status`/`acceptedAt`/`bookingId`/`acceptedDate`, `getAfter()` booking with this `quoteId` and date) |
| | 12-43 | `isAdmin()`, `isText()`, `hasText()`, `isAnswer()` 28 and `isAnswers()` 35 (B29: slots `q1`..`q5`, each exactly `{q, a}`, `q` 1-100, `a` up to 300); bookings `repeat` is one of `weekly`, `fortnightly`, `monthly` (B31); bookings `part` is `am` or `pm` (B32c, 95); bookings `smsOptIn` is `true` with a non-empty `phone` (B46b, 113) |
| | 45-52 | `admins/{uid}`: own entry readable, never writable from a client |
| | 53-59 | `config/{doc}`: public read, admin write, `icalUrl` refused |
| | 60-65 | `private/{doc}` (`calendar`, `rates`): admin only |
| | 66-81 | `testimonials/{doc}`: anyone creates a well-formed pending entry, admin reads/updates/deletes |
| | 82-98 | `bookings/{doc}`: same shape rules, `status` must start `pending`, optional `answers` (B29) and `repeat` (B31) |
| | 99-103 | Catch-all deny |
| `firebase.json` | 1-7 | Rules path and the emulator port (8085) for the tests |

Data model: `config/settings` (public: contact email, payment handles, `availableDates`, optional `availableParts` (B32: `{date: "am"|"pm"}` for part-days only),
`services` with public rates, `testimonials`, `faq`, `theme`, `emailTemplates`), `private/rates`
(hidden rates), `private/calendar` (iCal URL, push method, credentials unless the server file
exists), `bookings` (optional `answers` map, B29; optional `repeat`, B31; optional `part` `am`/`pm`, B32c; optional `smsOptIn`, only `true` and only with a non-empty `phone`, B46b), `testimonials` and `quotes` (B33: id is the token; `requested` from the rates form, then `open` with `price`, `note`, `expiresAt`, `quotedAt` from the admin, then `accepted` with `acceptedAt`, `bookingId`, `acceptedDate` from the visitor, B33c; a booking from a quote has `quoteId` and `price`) collections, `admins/{uid}` allow-list.

### Tests and tools

| File | Lines | What is there |
|---|---|---|
| `tests/php/run.sh` | 1-39 | Scratch copy of the site under two `php -S` servers (one with the admin check stubbed), SMTP sink 17, `check` 26 / `refute` 30 / `post` 35 / `jwt` 36 helpers |
| | 40-96 | Method and size 40, admin-only 46, private addresses 62, `calendar_unit.php` run at 70, server calendar file end to end at 73 |
| | 97-307 | Mailer: settings copy 97, bot checks 112, visitor-copy content 129, quotas 163, `mailDomain` 204, private rate-limit folder 220, header injection 247, phase 2 fixes d1/d3/d4 270-307 |
| | 308-520 | Coverage pass: CalDAV/Google push and discovery branches, mailer recipients and Reply-To 353, operator forms 394, 5/h limit at 514 |
| | 676-779 | B14b reminders: confirm queues (switch, id, date checks), decline drops, CLI timer with `GM_NOW` (09:00, tomorrow only, once only, tries, purge), `cron_status`, keyed web timer (404, 403, 429), `reminders_unit.php`; B46b text reminders after it (search `B46b: text reminders`): confirm with `sms: true` queues only with the file, the switch and a number, CLI timer with `GM_SMS_LOG_FILE`, decline, purge, `cron_status.sms` without the token or SID, `sms_unit.php` |
| `tests/php/calendar_unit.php` | 1-406 | Loads helpers out of the PHP files by name (`load` 15); address checks 32, redirect hops 50, size cap 93, CalDAV hosts 102, secrets file 121, phase 2 fixes e1-e5 139-198, coverage pass 199-406 |
| `tests/php/ratelimit_file.php` | 1-17 | CLI helper to find and exercise a rate-limit bucket; `reminders` mode prints a copy's queue file |
| `tests/php/reminders_unit.php` | | B14b unit checks, loaded out of `mailer.php` by name: ids and dates, queue, 09:00, tomorrow only, once only, tries, 50 cap, purge, status, `GM_NOW`, key file, template |
| `tests/php/sms_unit.php` | | B46b unit checks, loaded out of `mailer.php` by name with `hp_curl()` stubbed: provider file refusals, numbers, the text, timer rules for the `sms` part (09:00, tomorrow only, 3 tries, shared 50 cap, purge, email-less entry), status, the Twilio request, `GM_SMS_LOG_FILE` |
| `tests/php/busy_unit.php` | | B30 unit checks: the busy parser (all-day, timed, UTC, TRANSP, CANCELLED, RRULE, EXDATE, caps), import, save |
| `tests/php/smtp_sink.py`, `mail_to.py` | | Local SMTP sink and a reader for its log |
| `tests/rules.test.js` | 15-58 | Emulator setup, `anon`/`user`/`admin` contexts, fixtures |
| | 60-304 | 58 tests grouped by collection (admins, config, private, testimonials, bookings, catch-all); optional fields as empty strings and wrong types 183; remaining access branches 276 |
| `tests/pages/harness.mjs` | 1-168 | `loadPage(page, {now, config, storage, seed, beforeApp, fetch})` 47 in jsdom, fixed clock, CDN scripts stubbed; `fill` 142, `toastText` 151, `submit` 153, `click` 157, `demoData` 165; `DEMO_PREFIX` (B39, read out of `demo-firebase.js`); `GM_ROOT` (30) points it at another copy of the product |
| `tests/pages/*.test.mjs` | | `smoke`, `index-calendar` (a1, a2, a5), `index-forms` (a3, a4, a6, g6), `admin-config` (b1-b7), `admin-bookings` (c2, c5, c8, g3, B18 retry), `admin-calendar` (c3, c4, c6, c7, c9, B28 recurring events), `admin-content`, `admin-export` (B16 CSV), `index-privacy` (B17 footer link and `theme-template/privacy.html`), `a11y` (B24: WCAG 2.2 AA colour pairs per preset, 24 px targets, login autocomplete, `accessibilityUrl` and `theme-template/accessibility.html`), `admin-paging` (B27 Show more on both lists), `locale` (B25 month/day names and moved copy keys), `admin-bookings` also covers B26 "Delete as spam", `intake` (B29 questions on the booking form, admin editor, booking card, CSV), `repeat` (B31 "How often?", admin checkbox, badge, CSV, cal-push payload), `busy` (B30 public calendar hides busy days, admin busy field, status and `.busy` mark), `quotes` (B33b `newToken()`, rates request saved, Quotes tab; B33c accept panel states, bad ids, the batch, the id-only mail, escaping, card badge, CSV), `parts` (B32 part-of-day: admin click cycle, half fill, save pruning, bulk helpers; B32c public half fill, "Time of day" choice, `part` saved only when chosen, busy part-day hidden, card badge, CSV, `{part}` hints), `demo-core` (f1, f4, `site-core.js`), `csp-tool` (`tools/csp-hashes.mjs` on scratch copies), `sms` (B46c: checkbox shown only with `smsReminders`, phone required when ticked, `smsOptIn` saved only when ticked, admin switch, `sms: true` on Confirm, "Text queued", status line, body-only template, CSV, demo answers). |
| `tests/pages/coverage.mjs` | 1-84 | V8 function coverage of the page scripts, inline blocks included (split with `INLINE_SCRIPT` from `tools/csp-hashes.mjs`, B39) |
| `tests/mutate.mjs` | 1-175 | Mutation runner (`--check` lists stale entries only, B47) for `tests/mutations.json` (256 entries, `{file, find, replace, run, why}`); `cleanup()` restores the in-place file, removes `gm-mut-` copies and kills running checks on exit, SIGINT/TERM/HUP/BREAK and uncaught errors; `killTree()` (taskkill `/T`, or the process group) on a timeout; `MUT_ROOT` for its own tests (B22) |
| `tests/package.json` | 1-21 | `test:rules`, `test:csp`, `test:pages`, `coverage:pages`, `test:mutations`; dev dependencies only |
| `tools/csp-hashes.mjs` | 1-77 | Rewrites or checks the CSP hash lists (line endings normalised); `processPage()` 37 exits 1 naming the page when the `<meta>`, its `script-src 'self'` list or the inline scripts cannot be found, or an inline `<script>` has attributes; `--root` 58 points it at a copy |
| `tools/preview.ps1` | 1-66 | Local preview builder and server |
| `tools/setup.ps1` | 1-173 | Read-only checklist for a theme repo (README steps 1-8): `[ok]`/`[todo]`/`[skip]`/`[manual]` lines, exit 0/1/2; `-DeployRules` runs the firebase rules deploy, honours `-WhatIf` |
| `tools/README.md` | | Script index: one line per tool with an example |
| `tests/tools/setup.test.mjs` | | `setup.ps1` on scratch theme folders with a fake `firebase.cmd` (Windows only) |
| `tests/tools/mutate.test.mjs` | | `mutate.mjs` on scratch roots with fake `tests/php/run.sh` checks: survived/killed, a timeout kills a background process bash started, SIGTERM restores (B22) |
| `tools/deploy.sh` | 1-119 | SFTP upload used by both deploy workflows; env-driven, pinned host key |
| `.github/workflows/deploy.yml` | 1-33 | Demo deploy on push to `master` |
| `theme-template/accessibility.html` | 1-62 | Accessibility statement template (B24), same shape as `privacy.html`; README → Accessibility |
| `theme-template/privacy.html` | 1-89 | Privacy notice template for a theme repo (B17): no scripts, `default-src 'none'` CSP, `[bracketed]` placeholders, README → Privacy; B46c text-reminder lines (Twilio as processor), in the "keep only if" comments |
| `theme-template/deploy.yml` | 1-49 | Deploy workflow for a theme repo (three `CHANGE` values; the product pin at 35 is the `v1.4.0` commit SHA with a `# v1.4.0` comment, B8) |

### Docs

| File | What is there |
|---|---|
| `README.md` | Stack, demo, new-site setup (Firebase, admin user, rules, theme repo, deploy key, secrets, push), file table, admin features, security, upgrade notes for v1.1.0 and v1.2.0, tests |
| `docs/security-review-2026-11-06.md` | 17 findings (1 high, 4 medium, 12 low), all fixed in code except two live settings (M3 App Check enforcement, L11 API key restriction) |
| `docs/overhaul-state.md` | Ledger for the ten-session overhaul; read first, update last |
| `docs/overhaul-findings.md` | Per-phase findings: refuted, deferred and risky items not applied, logged UI issues |
| `docs/overhaul-summary.md` | What the overhaul changed per phase, what was left, and the top ten next steps |
| `docs/research.md` | Comparable tools, pricing, where GroveMinder is ahead, 17 ranked features, cited sources |
| `.impeccable.md` | Same text as the Design Context below (kept in step by hand) |

### Conventions worth knowing

- Visitor text is escaped before rendering with `escHtml()` (`site-core.js`, shared by both pages, B44).
- The browser never chooses mail recipients; `mailer.php` does, from the saved settings.
- The admin pages send the Firebase ID token in `X-Firebase-Token`; PHP verifies it by reading
  `admins/{uid}` through Firestore with that token.
- Demo mode (`SITE_CONFIG.demo`) swaps Firebase and `fetch` for `demo-firebase.js`; nothing else
  branches on it.
- Both pages are LF in the checkout, as on the server; the CSP hash tool normalises line endings
  anyway, so a CRLF checkout would still hash the same.
- Component CSS uses the theme variables and the shared tokens (`--line`, `--on-dark`, ...), not
  hex or `rgba()`; admin markup uses the utility classes (`.ctl`, `.note`, ...) instead of inline
  `style=` attributes, except the `display:none` ones that scripts toggle.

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
--danger:        #c0392b
--success:       #1d7a45
--line:          color-mix(in srgb, var(--primary) 10%, var(--bg)) (hairline borders, dividers)
--line-strong:   color-mix(in srgb, var(--primary) 18%, var(--bg)) (admin: stronger borders)
--on-dark:       color-mix(in srgb, var(--white) 88%, transparent) (public: text on dark sections)
--on-dark-soft:  color-mix(in srgb, var(--white) 65%, transparent) (public: secondary text on dark)
--glass:         color-mix(in srgb, var(--white) 5%, transparent) (public: card fill on dark)
--gm-bar-h:      demo bar height, set by demo-firebase.js; unset (0) on a real site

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
