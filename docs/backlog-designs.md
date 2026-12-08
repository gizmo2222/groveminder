# Backlog designs

Designs for the `docs/BACKLOG.md` rows that change the data model or who may do what. Each one waits
for Nick's approval. Once approved, the row goes back to `todo` and code follows.

## B6: optional payment link per service

Written 2026-12-04. Status: approved with its recommendations (public `config/settings`, any https host) and built 2026-12-04.

**What the visitor sees.** When the operator confirms a booking, the confirmation email gets one more
paragraph, but only if the booked service has a link:

```
Pay online: https://buy.stripe.com/abc123
```

The link appears nowhere else. The public page does not show it, because a request is not yet a
booking, and the booking request copy (`booking_visitor`) does not include it either.

**Data.** There is one new optional field on each entry of `services` in `config/settings`:
`payLink`, a string. Missing or empty means no link. It is not a secret: a payment link is made to be
handed out, and paying through it without a booking does no harm. So it sits with the public service,
next to `name` and the public rate. The rates in `private/rates` stay as they are. In admin,
`publicService()` keeps `payLink` on the public copy.

**Who may write it.** Only an admin, as today. `config/{doc}` already allows admin writes and does not
check the shape of `services`, so `firestore.rules` needs no change. A rules test would show that an
admin can save a service with `payLink` and that anonymous and signed-in non-admin users cannot.

**Where it is checked.** The check is in `mailer.php`, never in the browser:
- The link comes only from the saved settings (`hp_public_settings()`), found by the booked service
  name. That name must already be one of the saved services (`visitor_copy_vars()`). The browser
  never sends the URL.
- It must pass `FILTER_VALIDATE_URL`, start with `https://`, be at most 500 characters, and contain
  no whitespace, quotes or angle brackets. Anything else is dropped without a word.
- It reaches the template as `{payLink}`. That placeholder is either empty or `"\n\nPay online: <url>"`,
  so a template reads the same when the service has no link. This works the same way as
  `{policy}{deposit}` in B5.

**Admin panel.** Each service row in the Services tab gets a "Payment link (optional)" field, with
the hint "e.g. a Stripe, Square or PayPal payment link. Sent in the confirmation email." The
`booking_confirmed` hint in the template editor lists `{payLink}`.

**Themes such as holly-poppins.** No `SITE_CONFIG` key is added. A service without `payLink` behaves
exactly as today. A saved `booking_confirmed` template needs `{payLink}` added by hand, which the
README copy note will say, as it does for B5.

**Tests planned.**
- PHP: a link is sent for the matching service. No line appears for another service, for a service
  without a link, or for a request copy. An `http://` link, a `javascript:` link and one with a
  newline are dropped.
- Pages: admin saves and reloads `payLink`, and `publicService()` keeps it.
- Rules: the admin, anonymous and non-admin cases above.
- Mutations: the `https://` check and the service-name lookup.

**Questions for Nick.**
1. Should the link sit in the public `config/settings`, or in `private/rates` next to the hidden
   rates? Recommend **public**. It is not secret, and the mailer already reads settings without an
   admin token. Moving it to private would mean a second Firestore read in the confirm path.
2. Should any `https://` host be allowed, or only a list of known payment hosts (`buy.stripe.com`,
   `square.link`, `paypal.me`, ...)? Recommend **any https host**. Only the admin can write it, and
   the admin can already edit every email template. A host list would turn away small providers and
   would need upkeep.

## B13: one-click confirm or decline from the admin email

Written 2026-12-04. Status: approved under the standing decision (recommendations taken), steps B13b and
B13c rewritten to match.

**The row's plan and why it changes.** The row proposed a PHP endpoint that checks an HMAC token from the
`booking_admin` mail and writes the booking's status. That endpoint would need to write to Firestore with
no signed-in admin behind it. Today every PHP write or read goes through the caller's Firebase ID token and
the page's App Check token (`hp_fs_get()`). A link clicked in a mail client has neither. So the server would
need a Google service account with write access to the whole database, stored on shared hosting. It would
also have to repeat the browser's confirm path: the calendar push (`calPush()` runs in the admin page with
the credentials in `private/calendar`), the `calPushed` flag, and the `booking_confirmed` mail. That is a
large new privilege and a second copy of the confirm logic, all to save one sign-in.

**Recommended design: a deep link into the admin panel.**
- The `booking_admin` mail gets one more line, `Review it: {bookingLink}`, where `{bookingLink}` is
  `<siteUrl>admin.html#booking=<id>`.
- `admin.html` reads `#booking=<id>` on load. If the admin is signed out, the login screen shows as today.
  After sign-in (or straight away if already signed in) it opens the Calendar tab, scrolls to that booking's
  card, highlights it and moves focus to its Confirm button. Confirm and Decline then run the existing
  `confirmBooking()` / `declineBooking()`, so the calendar push and the mails stay exactly as they are. One
  click after the mail, plus a sign-in when the session has expired.
- A booking that is not found, or is no longer pending, gets a toast ("This booking was already confirmed"
  or "Booking not found") and the hash is cleared.
- The hash fragment never reaches the server or its logs. A mail scanner that fetches the link gets the
  static page, which can do nothing without a sign-in. No token, no new secret and no new endpoint.

**Data and inputs.**
- `index.html` already gets the new document's id from `db.collection('bookings').add()`. It sends it to
  `mailer.php` as `id` in the `booking` notify call. Old pages send no `id`; the mailer then leaves the
  line out. Nothing else changes for what pages post.
- `mailer.php` accepts `id` only if it matches `^[A-Za-z0-9]{20}$` (a Firestore auto-id). Anything else
  means no link. A forged id can only point the admin at a booking that does not exist.
- The base address comes from a new optional `SITE_CONFIG.siteUrl` (for example
  `"https://example.com/"`), read by `hp_site_config()`. It must be `https://`, at most 300 characters, no
  spaces or control characters, and it gets a trailing `/` if missing. It is never taken from the request's
  `Host` header, because a forged header would put an attacker's address into the operator's mail. Empty
  (every theme today) means no link line: old themes see no change.
- No Firestore field and no rules change. `{bookingLink}` is filled in `admin_copy_vars()` only, never in a
  visitor copy.

**Steps.**
- B13b: `admin.html` deep link (hash parsing, after-login handling, focus, the not-found and not-pending
  toasts), page tests, and mutation entries.
- B13c: `index.html` sends `id`. `mailer.php` builds `{bookingLink}` from `siteUrl` and the id and adds
  the line to the default `booking_admin` template. Also `run.sh` tests (good id, bad id, no `siteUrl`,
  not in the visitor copy), a README note that saved templates need `{bookingLink}` added by hand, and a
  `site-config.js` comment.

**Left open.** No question for Nick here. If Nick wants confirming with no sign-in at all, that is the
service-account version above. It would be its own row with a security review.

## B14: day-before reminder, and the timer shared with B30 and B46

Written 2026-12-04. Status: approved under the standing decision (recommendations taken), steps B14b and
B14c rewritten to match.

**Two limits shape the design.**
1. A timer job has no signed-in admin, so it has no Firebase ID token and no App Check token. Under App
   Check enforcement (README step 8) it cannot read `bookings` or `config/settings` through Firestore. The
   only way around that is a service account with access to the whole database, which this design avoids.
2. `tools/deploy.sh` uploads a fixed list of four PHP files (`PHP=(...)`, line 33). A new `cron.php` would
   mean changing a deploy file, which needs Nick's yes.

**Recommended design: the server keeps its own reminder queue, and the timer enters through `mailer.php`.**

*Queue (written while an admin is signed in).* When the admin confirms a booking, the page already posts
`booking_confirmed` to `mailer.php` with the admin's token. If `config/settings.reminders` is true and the
post carries a valid booking `id` (`^[A-Za-z0-9]{20}$`) and `date`, the mailer renders the new
`booking_reminder` template there and then (saved or default template, the same visitor-safe vars as
`booking_confirmed`). It stores one entry per booking id in `hp_data_dir()/reminders.json` under `flock`:
`{date, time, to, subject, body, replyTo, queuedAt}`. Confirming again overwrites the entry, and
`booking_declined` with that id removes it. The reply to the page gains `reminderQueued: true|false`. Old
pages send no `id`, so nothing is queued and nothing changes.

*Timer entry.* Preferred is a host cron line that runs `php /path/to/site/mailer.php cron` (cPanel and most
shared hosts run shell commands). `mailer.php` checks `PHP_SAPI === 'cli'` and `$argv[1] === 'cron'`
before `hp_require_post()`. For hosts whose cron can only call a URL, there is also
`POST mailer.php` with `{"form": "cron"}` and the header `X-Cron-Key`. The key is in
`../groveminder-secrets/cron.php` (`return ['key' => '...'];`, 32 or more characters, compared with
`hash_equals`). With no file, the web entry answers 404. It shares a site-wide rate-limit bucket `cron`
(12 an hour). The key never goes in a URL, so it never lands in access logs. `form: "cron"` is not in
`FORMS`, so nothing that today's pages send changes meaning.

*Reminder job.* On each run it locks the queue and does three things:
- It drops entries whose `date` is before today. That keeps the visitor's address no longer than the
  booking needs.
- It sends each unsent entry whose `date` is tomorrow, once the local time has passed 09:00. The zone is
  `hp_site_config()['timezone']` once B19 lands, otherwise the server's.
- It sets `sentAt` when `mail()` accepts the message. A `false` from `mail()` is retried on the next run,
  at most three tries.
Nothing is sent for a past or same-day booking. Each run sends at most 50 reminders. Each run writes a
heartbeat, `cron-last.json` (`ranAt` and per-job counts), to the data folder.

*Admin.* The Settings tab gets a switch, "Email a reminder the day before" (`config/settings.reminders`,
default off; public, admin-write; `config` rules allow it already, so no rules change). A status line under
the switch comes from an admin-only `form: "cron_status"` that reads the heartbeat: "Last run: 2 hours
ago", or "never: see README" when the cron line is missing. A confirmed booking card shows "Reminder
queued" when the page got `reminderQueued: true`. The page records that as `reminderQueued` on the booking,
which is an admin write and allowed today.

*When the timer does not run.* No reminders go out and nothing else breaks. The status line says so.
Entries pile up only until their date passes, and the next run purges them.

**How a theme turns it on.** It needs no `SITE_CONFIG` key. The operator adds the cron line (README gets a
cPanel example), adds `groveminder-secrets/cron.php` only for the URL form (a `.example` file ships next to
`calendar.php.example`), and turns the switch on. Themes that never do this see no change, since the switch
is off by default.

**Shared with later rows.**
- B30 (scheduled iCal import) runs as a second job from the same entry and heartbeat. It cannot write
  `config/settings` either, so its design has to keep busy dates server side (for example a data file the
  public page reads through a new `form`). That is settled in B30's own design.
- B46 (SMS) adds a phone channel to the same queue entry, behind the visitor's opt-in.

**Rejected.**
- A service account in the secrets folder that reads bookings and writes `remindedAt`. It is full database
  access on shared hosting, and the confirm-time queue avoids it.
- A new `cron.php`. It is cleaner, but it needs the deploy file change. If Nick says yes later, the job
  functions move there unchanged.

**Steps.**
- B14b: in `mailer.php`, the CLI and `form: "cron"` entry with the key check and rate limit, queueing on
  `booking_confirmed` and removal on `booking_declined` (accepting optional `id`), the send job, the
  purge, the heartbeat and `cron_status`. Also `email-templates.json` `booking_reminder` (the eleventh
  type, with a "Need to change? Just reply to this email." line), `groveminder-secrets/cron.php.example`,
  and `run.sh` and unit tests (queue, once only, purge, 09:00 rule, key, 404 with no file).
- B14c: in `admin.html`, the switch, the status line, sending `id` with confirm and decline, and the
  "Reminder queued" note, with page tests and mutation entries. Also the README setup step (cron line,
  secrets file, privacy note for B17) and the template editor entry.

## B26: "Delete as spam" on booking cards

Written 2026-12-06. Status: approved under the standing decision (recommendations taken).

**Who may do it.** Nothing new: `firestore.rules` already lets an admin `delete` a `bookings` document and
nobody else (`allow read, update, delete: if isAdmin()`, covered by the rules tests). No rules, PHP or
`SITE_CONFIG` change, so holly-poppins is unaffected.

**Where it shows.** On pending and declined cards only. A confirmed booking may have a calendar event, a
queued reminder and a review request; deleting it would leave those behind, so it is declined first. The
button is a quiet text button ("Delete as spam", danger colour) after the other actions.

**Confirm step.** In the card, not a browser dialog: the first click swaps the actions for "Delete this
request for good? It cannot be undone." with "Yes, delete" (danger) and "Cancel"; focus moves to Cancel,
Escape cancels. "Yes, delete" disables both, calls `db.collection('bookings').doc(id).delete()`, then removes
the card, toasts "Request deleted." and shows "None." when the list empties. On failure the buttons come back
and the toast says "Couldn't delete this request — try again." No email is sent (a spam address should get
nothing), and no reminder can exist for a pending or declined booking (the mailer queues one on confirm and
drops it on decline). A `#booking=<id>` link to a deleted request already lands on the "not found" toast.

**Not in scope (later, if needed).** A blocklist of spam addresses, and an undo. Paging (B27) will reuse the
same card removal.

## B29: per-service intake questions

Written 2026-12-06. Status: approved under the standing decision (recommendations taken) and built in the same batch.

**What the visitor sees.** When a service has questions, picking it in the booking form shows them under
the service list, one text field each (for example "Roughly how big is the garden?"), marked `*` when the
operator made them required. Changing the service swaps the fields; a service without questions shows
none, so the form looks exactly as today. Required questions use the form's existing required check
(`validateForm()`), and each answer is at most 300 characters.

**Data.**
- `config/settings` → each entry of `services` gets an optional `questions` array, at most five entries of
  `{ label, required }` (`label` at most 100 characters, `required` a boolean). It is public on purpose: the
  booking form has to show it. `publicService()` keeps it. Missing or empty means no questions. No
  `firestore.rules` change for this part (`config/{doc}` is admin write and does not check `services`).
- `bookings/{doc}` → one new optional field, `answers`: a map with keys only from `q1`..`q5` (the slot of the
  question in the service's list), each value a map `{ q, a }`: `q` the question's label as the visitor saw
  it (1-100 characters), `a` the answer (a string, at most 300 characters; an unanswered optional question is
  left out rather than saved empty). The label is stored with the answer so a question the operator renames,
  reorders or removes later still reads right on old bookings.

**Who may write it.** Unchanged: anyone may create a pending booking, only an admin reads, updates or
deletes it. The create rule adds `answers` to `hasOnly` and, when present, requires it to be a map whose keys
are a subset of `q1`..`q5`, and each present slot to be a map with exactly `q` and `a`, `q` text of 1-100,
`a` text of at most 300 (a rules function `isAnswer()`). Rules cannot know which questions a service marks
required, so "required" is a form check only; the operator sees a missing answer on the card.

**Admin panel.** In each service row of the Services tab, under the payment link: "Intake questions
(optional)", one row per question with the label field, a "Required" checkbox and a remove button, and
"+ Add question" (hidden at five). Saved with the services as today. Booking cards show the answers under the
notes as "label: answer" lines, escaped like every visitor field. The CSV backup gains an "Answers" column
("label: answer" pairs joined with " | ").

**Email.** The browser sends the answers to `mailer.php` as `vars.answers`, a list of `{q, a}`. The mailer keeps
at most five, each through `hp_one_line()` (`q` 100, `a` 300), and fills a new `{answers}` placeholder for the
operator's copy only: empty, or a blank line then one "label: answer" line each. Visitor copies get `''`
(`visitor_copy_vars()`: nothing the visitor typed goes into them). The default `booking_admin` body gains
`{answers}` after the notes; a saved template needs it added by hand, as the README says for B5 and B6.
Today's pages send no `answers`, so the endpoint accepts exactly what it did.

**Themes such as holly-poppins.** No `SITE_CONFIG` key is required. A service without `questions` behaves
exactly as today, and an old `site-config.js` works unchanged. The demo's `site-config.demo.js` gives one
default service a question so the demo shows the feature.

**Not in scope (later, if needed).** Question types other than one-line text (choices, numbers, yes/no),
answers in the calendar push (that would touch `cal-push.php`), and questions on the rates form.

**Tests planned.**
- Rules: a booking with valid answers is accepted; refused: a sixth or unknown key (`q6`, `x`), an answer
  over 300, a `q` over 100 or empty, a slot with an extra key, `answers` not a map, a slot value not a map.
- Pages: the fields follow the selected service; required questions block the submit; the saved booking has
  the `answers` map with labels, optional blanks left out; admin edits, adds, removes (max five) and saves
  questions, `publicService()` keeps them; the booking card shows the answers escaped; the CSV column.
- PHP: `{answers}` in the admin copy, empty in the visitor copy, capped at five, header-injection-safe.
- Mutations: the rules key check, the visitor-copy blanking, the five-question cap.

## B30: scheduled busy-calendar import

Written 2026-12-06. Status: approved under the standing decision (recommendations taken).

**What it does.** The operator gives a second iCal address, their own busy calendar. Every hourly timer run
(B14's cron line) the server fetches it, works out which days have an event, and the public booking
calendar stops offering those days. Nothing is written to Firestore. The existing "Sync from Calendar"
(feed events become available dates, imported by hand) is unchanged.

**Limits that shape it** (from B14's design): the timer has no admin token and, under App Check enforcement,
cannot read or write Firestore; a new PHP file would change `tools/deploy.sh`. So the busy feed and its dates
live in the server's private data folder, and every new entry point goes through `mailer.php`.

**Server (`hp-lib.php`, `mailer.php`, `ical-proxy.php`).**
- The fetch helpers (`gm_check_url`, `gm_redirect_target`, `gm_make_writer`, `gm_curl_fetch`,
  `gm_fetch_following` and the two `GM_ICAL_*` caps) move from `ical-proxy.php` to `hp-lib.php` unchanged, so
  the timer gets the same SSRF guard (https only, public addresses only, each redirect hop rechecked, IP
  pinned, 5 MB). `ical-proxy.php` keeps its admin check, `fail()` and main block.
- A PHP port of the admin page's parser, `gm_ical_busy_days($text, $today)` in `hp-lib.php`, with the same
  rules as `parseIcal()`: unfolded lines, DTSTART/DTEND dates or date-times (a trailing `Z` converted to the
  site's zone, `hp_site_config()['timezone']` or the server's; TZID and floating times read as written),
  DTEND exclusive for all-day events, a timed event past midnight covering its last day, the B28 `RRULE`
  subset (DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH) with EXDATE,
  from today to 366 days ahead, 366 days per event, 500 occurrences per event. Two extra rules for a busy
  calendar: an event with `TRANSP:TRANSPARENT` ("show as free") or `STATUS:CANCELLED` blocks nothing. A rule
  it cannot read counts its first occurrence only and is counted as `notExpanded`.
- One file per site in `hp_data_dir()`: `busy-<hash>.json` (same hash as the reminder files) holding
  `{url, savedAt, dates, importedAt, error, notExpanded}`. Written with `gm_write_json()` (tmp + rename).
- `form: "busy_feed"`, admin only (`hp_require_admin()`), body `{url}`: an https address is checked with
  `gm_check_url()`, saved, and imported at once; the reply is `{ok, host, count, importedAt, error}`. An empty
  `url` deletes the file, so nothing is blocked any more. The address is never sent back, only its host.
- `form: "busy_dates"`, public, answered before the bot checks and the mail rate limits (it sends no mail and
  reads one small file): `{ok: true, dates: [...]}` with today and later only, `[]` with no file. Never the
  address, the error or anything else.
- The timer: `gm_cron_run()` runs `gm_busy_import()` after the reminders when the file exists. A failed fetch
  or a body without `BEGIN:VCALENDAR` keeps the last good dates (past ones dropped) and records the error; a
  good one replaces them. The heartbeat and `cron_status` gain `busy: {set, host, count, importedAt, error}`.
- Tests can point the import at a local file with `GM_BUSY_FEED_FILE`, honoured on the command line only (as
  `GM_NOW` is), so `run.sh` can run the timer end to end without the network.

**Pages.**
- `index.html`: after `loadConfig()`, one POST `{form: "busy_dates"}` to `mailer.php`; the dates it returns
  are taken out of the available dates before the calendar renders. Any failure (no PHP, an old server, the
  preview) is ignored and the calendar shows what it shows today.
- `admin.html` Settings, under "Import available dates": "Block busy dates automatically" with a URL field
  (`#cfg-busy`), Save and Remove buttons and a status line from `cron_status` ("12 busy days from
  calendar.google.com, checked 20 minutes ago", the last error, or "Needs the timer: see the README" when it
  has never run). The address is not kept in Firestore. The admin calendar marks a busy day that is also
  available (`.busy`, title "Busy in your calendar, hidden from visitors").
- `demo-firebase.js` answers the three forms from its local store (two seeded busy days in the demo).

**Who may do what.** Only a signed-in admin can set or remove the feed. Anyone can read the busy dates, the
same way anyone can see which days the calendar offers. That does show which future days have something in
that calendar, never titles or times; the README says to use a calendar holding only what should block
bookings, or to mark private events as free.

**holly-poppins and old themes.** No `SITE_CONFIG` key. Nothing changes until an operator saves a busy feed;
an old page never sends the new forms; the existing forms and `ical-proxy.php` behave as before.

**Rejected.** Writing `availableDates` (needs a service account, see B14). Reusing the "available dates"
feed (opposite meaning). Serving the dates from a JSON file in the web root (writes into the web root;
`mailer.php` already has the data folder). Intersecting with the offered dates on the server (it cannot read
them under App Check, and a script could ask for every date anyway).

**Proof.** PHP unit checks for the parser (all-day, timed past midnight, UTC conversion, TRANSP, CANCELLED,
RRULE cases, EXDATE, caps) and the import (keeps last good dates on failure, purges past days); `run.sh`:
`busy_feed` admin only, https and private-address refusals, clear, `busy_dates` never leaks the address, the
CLI timer with `GM_BUSY_FEED_FILE`, `cron_status.busy`. Pages: busy days hidden on the public calendar, a
failed fetch ignored, the admin save/remove/status and the `.busy` mark. Mutation entries for the admin check,
the address never returned, TRANSP and the past-day purge.

## B31: recurring booking requests

Written 2026-12-06. Status: approved under the standing decision (recommendations taken).

**What it does.** For a service the operator marks as repeatable, the booking form asks "How often?" (just
once, every week, every two weeks, every month). The choice is saved on the booking, shown on the admin card,
named in the emails, and a confirmed booking goes into the operator's calendar as a repeating event.

**Data.**
- `config/settings.services[].repeatable: true` (absent means no). Set in the admin Services tab with a
  checkbox, "Offer repeat visits", next to the intake questions. `publicService()` keeps it. The `config`
  rules already allow any admin write, so no rules change there.
- `bookings.repeat`: optional, one of `'weekly'`, `'fortnightly'`, `'monthly'`; absent for a one-off. The
  booking rules add `repeat` to `hasOnly` and `(!('repeat' in data) || data.repeat in ['weekly',
  'fortnightly', 'monthly'])`. The page writes the key only when the visitor picked a repeat, so a page that
  never sends it, and a site whose rules are not redeployed, behave as today.

**Public page (`index.html`).** A `<select id="b-repeat">` in the booking form under the service row, hidden
unless the selected service is repeatable (the same change listener as B29's questions). Its wording comes from
`siteCopy()` keys (`repeatLabel`, `repeatOnce`, `repeatWeekly`, `repeatFortnightly`, `repeatMonthly`), so a
theme or locale can change it. `form.reset()` hides it again. The booking submit sends `repeat` to `mailer.php`
in the vars.

**Emails (`mailer.php`, `email-templates.json`).** `{repeat}` is `''` for a one-off, otherwise a line such as
"\nRepeats: every week", built on the server from the three allowed values only (anything else is `''`). Since
it is fixed wording and never the visitor's text, it is allowed in visitor copies too. Default templates:
`booking_admin` and `booking_visitor` after the date line, `booking_confirmed` likewise. Saved templates need
it added by hand (README upgrade note).

**Admin (`admin.html`).** The booking card shows a small badge ("Every week") next to the status, the CSV export
gains a `repeat` column after `answers`, and `buildVars()` passes `repeat` to `calPush()` and the mails.

**Calendar push (`cal-push.php`).** `booking.repeat` is read against the same three values. `makeIcal()` adds
`RRULE:FREQ=WEEKLY`, `RRULE:FREQ=WEEKLY;INTERVAL=2` or `RRULE:FREQ=MONTHLY` after `DTEND` (so email .ics and
CalDAV get it); `googleEventBody()` adds `recurrence: ['RRULE:...']`. The series is open-ended: the operator
ends it in their calendar when the arrangement stops (README says so). A monthly booking on the 29th-31st
follows RFC 5545 and skips months without that day; the README mentions it.

**Not covered (left as is).** Day-before reminders (B14) go out for the first visit only. Later visits are not
checked against availability. Both are noted in the README.

**holly-poppins and old themes.** No `SITE_CONFIG` key. Services without `repeatable` show no select; old pages
send no `repeat`; `mailer.php` and `cal-push.php` treat a missing `repeat` as a one-off. Rules must be
redeployed only by a site that turns repeat visits on (README upgrade note).

**Rejected.** A free-text or custom interval (needs validation everywhere, and RRULE injection risk). A fixed
COUNT or end date on the series (the operator cannot pick it; a calendar edit is easier). A site-wide switch
instead of per service (a one-off tidy-up and a weekly mow are both common on one site).

**Proof.** Rules: each allowed value passes, another string, a number and an empty string fail. Pages: the select
appears only for a repeatable service, a booking saves `repeat` only when chosen, reset hides it, the admin
checkbox round-trips through save and `publicService()`, the card badge, the CSV column, `calPush()` sends
`repeat`. PHP: `makeIcal()` RRULE for each value and none for a missing or bad one, `googleEventBody()`
recurrence, `{repeat}` in the admin and visitor copies only from the allowed values, a crafted value gives `''`.
Mutation entries for the rules value check, the cal-push value check and the mailer value check.

## B32: part-of-day availability (morning / afternoon / all day)

Written 2026-12-06 (step B32a). Status: approved under the standing decision (recommendations taken); B32b-d build it.

**Shape: keep `availableDates`, add a side map.** `config/settings.availableDates` stays what it is today, a sorted
list of `YYYY-MM-DD` strings, each a day with at least some time open. A new optional map
`config/settings.availableParts` holds only the days that are open for part of the day: `{"2027-01-05": "am",
"2027-01-06": "pm"}`. A day in the list and not in the map is all day. So:
- an old list with no map reads as all day everywhere (holly-poppins and every site saved before B32);
- an older page that reads only `availableDates` still shows a part-day as open, which over-offers by half a day
  but never hides an open day or breaks;
- nothing that reads `availableDates` today changes meaning (the B30 busy filter, the iCal import, the demo seed).
Values are `"am"` or `"pm"`; anything else, or a key not in the list, is ignored on read and dropped on the next
admin save. The `config` rules already allow any admin write, so the rules do not change for this.

**Rejected shapes.** Turning the list into objects (`[{date, part}]`) or a map of every day: an old page would
read objects as dates and break, and the B14/B30 code would all need changing. Two more lists (`amDates`,
`pmDates`): a day could be in both or neither, so the meaning would rest on three lists agreeing.

**Default hours.** Morning is 09:00-12:00 and afternoon 13:00-17:00. An optional `SITE_CONFIG.dayParts`
(`{am: ['08:00', '12:00'], pm: ['12:30', '17:30']}`) overrides them; a missing or malformed value falls back to
the defaults. Labels come from `siteCopy()` keys `partAm`, `partPm`, `partDay`, `partAny`.

**B32b, admin calendar.** A click cycles a day: closed, all day, morning, afternoon, closed. A part-day shows half
filled (top half for morning, bottom for afternoon) with the part in its title and a legend under the grid; the
count line counts days. "Add weekdays", "Clear month" and the iCal "Replace/Merge" work on whole days (they clear
the part of a day they touch). `saveConfig()` writes `availableParts` only for days still in the list, and leaves
the key out when it is empty.

**B32c, public page and bookings.** The public calendar draws a part-day half filled with the same title. Picking a
day shows "Morning / Afternoon / Any time" under the date: for an all-day day all three (default "Any time"),
for a part-day only that part, preselected. The booking gains an optional `part`, `"am"` or `"pm"` (left out for
"Any time"); the booking rules add it to `hasOnly` with that value check. `{part}` reaches `booking_admin` (and the
visitor copies, being fixed wording) the same way B31's `{repeat}` does, and the admin card and CSV show it.
Rules must be redeployed by a site that uses part-days (README upgrade note). A B30 busy day still blocks the
whole day.

**B32d, calendar push.** A booking with a `part` and no preferred time becomes an event over that part's hours
(timezone handling as for a timed booking today); a booking with a preferred time keeps today's two-hour event;
neither stays an all-day event. `cal-push.php` reads the part against `am`/`pm` only and the hours from
`hp_site_config()` (a new `dayParts` read, same fallback).

**Proof (across the steps).** b: the click cycle, half-filled cells, save drops stale parts and leaves the key out
when empty, bulk helpers clear parts. c: the old list with no map reads all day, part-days drawn and limited in
the form, `part` saved only when chosen, rules pass/fail cases, `{part}` from the allowed values only. d: event
hours for am/pm, override from `dayParts`, a bad override falls back, a booking with a time unchanged.

## B33: quote reply to a rate request

Written 2026-12-07 (step B33a). Status: approved under the standing decision (recommendations taken); B33b and
B33c build it.

**What it does.** A visitor's rate request is saved, the operator answers it in the admin panel with a price, the
visitor gets the quote by email with a link, and the link opens the public page where the visitor picks a date and
accepts. Accepting creates an ordinary pending booking, which the operator confirms or declines as today.

**Why not a signed link (B13's idea).** B13a found that a PHP endpoint writing to Firestore needs a service account on
shared hosting. The same holds here, so the accept step is a client write checked by the rules, and the quote's own
document id is the secret: whoever has the link can read that one quote and accept it once.

**Data: a `quotes` collection.** The document id is the token: 20 characters from `[A-Za-z0-9]`, drawn with
`crypto.getRandomValues()` and rejection sampling (about 119 bits) by a new `newToken()` in `site-core.js`, and written
with `doc(token).set()`, never `add()`. The same shape as a Firestore auto-id, so the mailer's existing id check fits.
- From the rates form (visitor): `name` (1-100), `email` (as the booking rule, at most 200), `service` (1-100),
  optional `details` (at most 2000), `status: 'requested'`, `createdAt == request.time`. Nothing else.
- Added by the admin: `price` (text, 1-40, such as "$120" or "$45 an hour"), optional `note` (at most 1000),
  `expiresAt` (timestamp, quote date plus 1-90 days, default 14), `quotedAt`, `status: 'open'`. The admin may also
  correct `service` (a saved service) and `name`.
- Added by the accept step (visitor): `status: 'accepted'`, `acceptedAt == request.time`, `bookingId`,
  `acceptedDate` (`YYYY-MM-DD`).

**Rules.**
- `create`: admin, or the public shape above with the path id matching `^[A-Za-z0-9]{20}$`.
- `get`: anyone (holding the id is the permission). `list`: admin only, so nobody can page through quotes.
- `update`: admin, or the accept transition only: before `status == 'open'` and `request.time < expiresAt`; after,
  `diff().affectedKeys().hasOnly(['status', 'acceptedAt', 'bookingId', 'acceptedDate'])`, `status == 'accepted'`,
  `acceptedAt == request.time`, `acceptedDate` a date, and `getAfter()` of `bookings/{bookingId}` has
  `quoteId` equal to this quote's id and `date == acceptedDate`. `delete`: admin.
- `bookings` create gains optional `quoteId` and `price`. `price` only with `quoteId`. With `quoteId`: `get()` of the
  quote (state before the write) has `status == 'open'`; `getAfter()` has `status == 'accepted'` and `bookingId` equal
  to this booking's id; `name`, `email`, `service` and `price` equal the quote's. So the two writes only succeed
  together in one batch, a quote is accepted once, an expired or never-priced quote cannot be accepted, and the
  visitor cannot change the price or who the booking is for.
- Rate requests are a new public write of the same kind as bookings: rules bound their shape and size, App Check
  (M3, B9) is the guard against volume, and the admin list has a Delete button for spam.

**Public page, rates form (B33b).** After the checks, the submit writes the request with `newToken()` and then
notifies `mailer.php` as today, adding `id`. A failed write (rules not redeployed, offline) is ignored and the mail
still goes, so an old setup works as before.

**Mail (`mailer.php`, `email-templates.json`).**
- `rates_admin` gains `{requestLink}`: "\n\nAnswer it with a quote: <siteUrl>admin.html#quote=<id>", built like
  B13c's `{bookingLink}` (valid id, `siteUrl` set, operator copy only).
- B33b: new admin-only form `quote_offer` (visitor template of the same name) sent to the quote's address, as
  Confirm is. Vars: name (the `admin_copy_vars()` name rule), service (checked against the saved list), `{price}`
  (one line, 40), `{quoteNote}` (multi-line, 1000, with its own blank line), `{validUntil}` (a real date) and
  `{quoteLink}` ("\n\nSee and accept it here: <siteUrl>#quote=<id>", '' without `siteUrl` or a valid id, when the
  default text says to reply instead).
- B33c: new public form `quote_accepted` (`quote_accepted_admin` to the operator, `quote_accepted_visitor` to the
  quote's address). The page sends only `quote: <id>` plus the bot fields. The mailer reads `quotes/<id>` itself
  (public `get`, no token, as `hp_public_settings()` does) and sends only if `status == 'accepted'` and `acceptedAt`
  is within the last 30 minutes, once per quote (site-wide bucket `quote-<id>`, 1 per hour, fails closed). Every
  value in both mails comes from that document, so the visitor chooses neither the recipient nor the wording; the
  admin copy gets `{bookingLink}` to `admin.html#booking=<bookingId>`. Normal per-IP and site-wide limits apply.
- Fourteen mail types in all; `EMAIL_TEMPLATE_TYPES` in the admin editor gains the three.

**Admin panel.**
- B33b: a "Quotes" tab after Calendar. Rate requests first (name, email, service, details escaped), each with a
  price field, a note, "Good for" days and "Send quote" (writes `status: 'open'` and the admin fields, then sends
  `quote_offer`; a failed mail leaves the quote open with a "Mail not sent, try again" note), and Delete. Open quotes
  show price and expiry ("Expired" once past) with Resend and Delete; accepted ones show the date and a link to the
  booking (`#booking=<bookingId>`). `admin.html#quote=<id>` opens the tab and highlights the card, as B13b does.
  If the list cannot be read (rules not redeployed), the tab says to redeploy the rules.
- B33c: a booking with `quoteId` shows a "Quoted <price>" badge; the CSV gains `price` and `quoteId` after `part`.

**Public accept (B33c).** `index.html#quote=<id>` (id checked against the pattern; anything else is ignored) reads
the quote and opens a panel: service, price, note, good until. Open and not expired: a date select of the next 60
open days (after the B30 busy filter; a part-day's part goes on the booking as `part`), the honeypot, and "Accept
quote", which commits the batch and sends `quote_accepted`. Accepted: "Already accepted for <date>". Expired, missing
or still a request: a short note pointing at the rates form. All visitor-visible text goes through `esc()`, wording
through `siteCopy()` keys. The hash never reaches the server.

**Demo mode.** `demo-firebase.js` gains `doc(id).set/get/update`, `batch()` and the quotes collection; the seed holds
one rate request and one open quote; the fetch stand-in answers the two new mail forms.

**holly-poppins and old themes.** No new `SITE_CONFIG` key (links need the existing optional `siteUrl`). Old pages
send no `id` and write no quote, and the mailer treats that as today. Using quotes needs the rules redeployed
(README upgrade note); saved `rates_admin` templates need `{requestLink}` added by hand; the three new mail types
fall back to the defaults.

**Rejected.** An HMAC link with a PHP write (service account, see B13). Quote ids from `add()` (the SDK's id is
random too, but the token's strength should be stated in our own code). Accepting with no date (the operator would
have to chase one). Letting the accept page send the visitor's details to the mailer (the recipient must come from
the stored quote).

**Left open.** A quote made from scratch without a rate request, and reopening an accepted quote whose booking was
declined (the admin can delete and resend). Both can be later rows.

**Proof (across the steps).** Rules: the public request create passes and every wrong shape, extra key, bad id and
non-`requested` status fails; public `list` fails and `get` passes; the accept batch passes; accepting twice, after
expiry, a `requested` quote, a changed price, name, email or service, a mismatched date or booking id, or the quote
update alone or the booking alone fail; admin writes pass. Pages: the rates submit writes the request and sends
`id`, a failed write still mails; the Quotes tab lists, sends (vars and status), deletes, deep-links; the accept
panel for each status, the batch contents, the mail call, `esc()` on quote text. PHP: `{requestLink}` only with id
and `siteUrl`, admin copy only; `quote_offer` admin only with its vars checked; `quote_accepted` refuses a missing,
not-accepted, stale or already-mailed quote and builds both mails from the document. Mutation entries for the
accept-rule checks, the once-only mailer check and the `newToken()` alphabet.

## B46: SMS reminders through the operator's own provider account

Written 2026-12-08. Status: approved under the standing decision (recommendations taken), built in B46b and B46c.

**What it does.** A visitor who gives a phone number can tick "Text me a reminder the day before" on the booking
form. When the operator confirms that booking, the server queues a text next to B14's reminder email, and the
same hourly timer sends it the day before, from 09:00, through the operator's own Twilio account. Off by default
in two places: the provider file must exist on the server, and the Settings switch must be on.

**Limits that shape it** (from B14): the timer has no admin or App Check token, so it cannot read bookings; a new
PHP file would change `tools/deploy.sh`. So the text is rendered at Confirm time into the existing queue entry,
and everything goes through `mailer.php`.

**Provider credentials (server only).** `../groveminder-secrets/sms.php`, next to `calendar.php` and `cron.php`,
with a `.example` template:
`return ['provider' => 'twilio', 'accountSid' => 'AC...', 'authToken' => '...', 'from' => '+15550001111', 'countryCode' => '1'];`
- `gm_sms_settings($file)` in `mailer.php` returns the array or `null`: no file, an include error, `provider` other
  than `twilio`, `accountSid` not `^AC[0-9a-fA-F]{32}$`, an empty `authToken`, or `from` not E.164
  (`^\+[1-9][0-9]{7,14}$`) or a Twilio Messaging Service id (`^MG[0-9a-fA-F]{32}$`). `countryCode` (1-3 digits) is
  optional. The file is never read by the browser and nothing from it is ever returned.
- Only Twilio is built. "Or similar" is one more `provider` value and one send function later; an unknown value
  counts as not configured.

**Phone number.** `gm_sms_number($phone, $countryCode)`: drop spaces, dots, dashes and brackets. `+` and 8-15
digits is used as is. Exactly ten digits with a `countryCode` (or eleven starting with that code) gets `+` and the
code. Anything else is no number, so nothing is queued.

**Data model (Firestore).** One new optional booking field, `smsOptIn`, which may only be `true` and only when
`phone` is a non-empty string (the visitor's own words "yes, text me" and the number they typed already). Nothing
else is stored: no provider ids, no delivery status, no copy of the text. `config/settings.smsReminders` (boolean,
default off; public read, admin write, allowed by today's `config` rules) is the operator's switch; the public page
reads it to show the checkbox. Rules: bookings `create` allows `smsOptIn` in `hasOnly`, with
`(!('smsOptIn' in data) || (data.smsOptIn == true && hasText(data.phone, 40)))`. Tests: pass with a phone, fail
when `false`, a string, or without a phone, or with an empty phone.

**Queue (server, at Confirm).** The admin page already posts `booking_confirmed` with the admin's token, the vars
(including `phone`) and the booking `id`. It adds `sms: true` when the booking has `smsOptIn: true`. The mailer
queues a text when all hold: a valid `id`, `in.sms === true`, `settings.smsReminders === true`, `gm_sms_settings()`
is not null, `gm_sms_number()` gives a number, and the date is after today. The text is the template
`booking_reminder_sms` (saved in `emailTemplates` or the default in `email-templates.json`, body only, filled from
the same visitor-safe vars as `booking_confirmed`, kept to one line and 320 characters). The default reads:
"Reminder from {siteName}: your {service} is tomorrow, {date}{time}. To change it, reply to our email. Reply STOP
to opt out." It goes into the same queue entry as `sms: {to, body}`. The email part is now optional in an entry:
with the email switch off, the entry holds only `date`, `queuedAt` and `sms`. Confirming again replaces the entry;
Decline drops it, text included. The reply gains `smsQueued: true|false`. Old pages send no `sms`: nothing changes.

**Timer.** `gm_cron_run($now, $paths, $send, $fetch, $sms)`: the email part works as today, but only when the entry
has a `to`. The text part follows the same rules on its own fields: from 09:00, tomorrow's entries only, `sms.sentAt`
when the provider accepts it, `sms.tries` at most three, and the 50-a-run cap counts emails and texts together. The
past-day purge removes the whole entry, so the number is kept no longer than the booking needs. Counts and the
heartbeat gain `sms: {sent, failed, waiting}`. `gm_send_sms($to, $body)` reads the provider file at send time
(removing the file stops all texts at once), then one `hp_curl('POST', 'https://api.twilio.com/2010-04-01/Accounts/<sid>/Messages.json', ...)`
with HTTP Basic auth and the form fields `To`, `From` (or `MessagingServiceSid`) and `Body`; HTTP 201 is success.
The host is fixed, so no address from a user or a file is fetched. The token is never logged.

**Tests never reach Twilio.** Unit tests pass a stub `$sms` to `gm_cron_run()`. For `run.sh`, `GM_SMS_LOG_FILE`
(honoured on the command line only, as `GM_NOW` and `GM_BUSY_FEED_FILE` are) makes `gm_send_sms()` append
`{to, body}` to that file after the provider file has been read and checked, instead of the request.

**Admin (B46c).** Settings → Reminders gets a second switch, "Text a reminder the day before, to visitors who ask
for one" (`#cfg-sms`), and a status line from `cron_status`, which gains `sms: {configured, sent, failed, waiting}`
(`configured` is whether `gm_sms_settings()` is not null; never any value from the file): "Needs the provider file:
see the README, Text reminders" when it is not. A confirmed card shows "Text queued" when the reply said so (kept as
`smsQueued` on the booking, an admin write). The template editor lists `booking_reminder_sms` with its body only.
CSV adds `smsOptIn` after `phone`.

**Public page (B46c).** Under the phone field, `#b-sms-wrap` with the checkbox `#b-sms`, hidden unless
`config.smsReminders === true`. Ticking it makes the phone field required (`validateForm`). `smsOptIn: true` is
saved only when ticked; the booking mail to the operator gets `{sms}` ("\nText reminder: yes"). `demo-firebase.js`
answers `smsQueued` and `cron_status.sms` (configured in the demo).

**Privacy.** `theme-template/privacy.html` adds, in the commented "keep only if" style, that the phone number is
used for one text the day before when the visitor asks for it, sent through Twilio (a processor, with a link to
its privacy notice), and deleted from the server's queue after the booking date. README: a "Text reminders"
section (Twilio account, the secrets file, the switch, cost, STOP handling by Twilio, the privacy line).

**holly-poppins and old themes.** No `SITE_CONFIG` key. Without the provider file or the switch, nothing is queued
and the checkbox stays hidden; old pages send neither `sms` nor `smsOptIn`; every existing form and reply keeps its
meaning (`smsQueued` is an extra key).

**Rejected.** Storing the text or its status in Firestore (the timer cannot write it). Credentials in `private/`
(the timer cannot read it, and the design keeps secrets off Firestore). Sending at Confirm time with a provider's
scheduled send (ties the design to one provider and leaves nothing to cancel on Decline). A public SMS form (costs
money per message; only an admin's Confirm can queue one).

**Steps.**
- B46b: `mailer.php` (`gm_sms_settings`, `gm_sms_number`, `gm_send_sms`, queue at Confirm, timer, counts,
  `cron_status.sms`), `groveminder-secrets/sms.php.example`, `email-templates.json` `booking_reminder_sms`,
  `firestore.rules` `smsOptIn` with rules tests, `tests/php/sms_unit.php` (settings checks, numbers, timer rules,
  stub send, request shape with a stubbed `hp_curl`), `run.sh` end to end with `GM_SMS_LOG_FILE`, mutation entries
  (the switch, the opt-in, the provider check, CLI-only stub, purge).
- B46c: the admin switch, status, `sms: true` on Confirm, "Text queued", editor entry, CSV; the public checkbox and
  `{sms}`; demo answers; `privacy.html`; README; page tests and mutations; CSP hashes.
