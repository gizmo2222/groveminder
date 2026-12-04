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
