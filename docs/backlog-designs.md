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
