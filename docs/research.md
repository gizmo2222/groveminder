# GroveMinder: comparable tools, pricing and what to build next

Overhaul phase 8, written 2026-11-11. Five research passes covered about 35 tools in four
segments, plus a pass on evidence for which booking features change outcomes. Numbers in square
brackets point to the source list at the end.

**How far to trust the figures.** Vendor pages were read on 2026-11-11 through a fetch tool that
returns a model summary of each page, not its raw text. Prices are as stated on those pages on
that date, in USD unless marked. "Not confirmed" means the vendor page did not show the figure (it
was blocked, did not render, or contradicted itself), and any figure from a third party is labelled
as such. Check a price on the live page before quoting it anywhere public. Annual prices for
Calendly and Cal.com are worked out from the discount percentage the page gives.

## 1. Where GroveMinder sits

GroveMinder is a whole small-business site, not just a scheduler: services and rates (some
hidden), a month calendar of available **days**, a booking **request** the operator confirms or
declines, question and rate-request forms, moderated testimonials, an FAQ, and payment handles
shown as text. It is self-hosted (static pages, Firebase free tier, four PHP endpoints), carries no
subscription, and is themed from one config file.

The tools it competes with fall into four groups:

| Segment | Examples | How they make money |
|---|---|---|
| Scheduling links | Calendly, Cal.com, Acuity, Google appointment schedules, Zoho Bookings, TidyCal, YouCanBookMe, Microsoft Bookings | Per-seat subscription; free tiers capped |
| Service-business booking apps | Square Appointments, Setmore, SimplyBook.me, Vagaro, Fresha, Booksy, GlossGenius, Appointy | Subscription, card processing, marketplace fees on new clients |
| Home and field service software | Jobber, Housecall Pro, LawnPro, Yardbook, Time To Pet, Pet Sitter Plus; marketplaces Thumbtack, Rover | Subscription and processing; marketplaces charge per lead or a share of each booking |
| Site builders, WordPress plugins, self-hosted | Wix Bookings, Squarespace + Scheduling, Square Online, Carrd; Amelia, Bookly, Simply Schedule Appointments, BookingPress; Easy!Appointments, Cal.diy, Tymeslot | Builder plans, plugin licences; open source is free apart from hosting |

The closest like-for-like tools are the self-hosted ones. **Easy!Appointments** (PHP + MySQL,
GPL-3.0, active releases) [39] is a scheduler with a setup wizard, but no site around it. **Cal.diy**
is what remains of open-source Cal.com: in April 2026 Cal.com moved its production code to a private
repo and relicensed the community edition as MIT "Cal.diy", without Teams, Workflows, Insights or
SSO [3][4]. Its README recommends it for personal, non-production use, and it needs Node and
PostgreSQL [5]. **Tymeslot** (Elixir + PostgreSQL, AGPL-3.0) has booking themes, reminders,
CalDAV two-way sync and Stripe, but it is a small project (about 300 stars) [40]. None of the three
describes testimonials, an FAQ, rate requests or a services page.

## 2. Pricing

The cheapest tier a solo operator would actually use, as shown on each vendor page on 2026-11-11.

### Scheduling links

| Tool | Free tier | Solo paid tier | Source |
|---|---|---|---|
| Calendly | 1 event type, 1 calendar | Standard $10/seat/mo monthly; about $8.30 yearly (17% off); reminders, Stripe/PayPal | [1] |
| Cal.com (hosted) | $0 for 1 user: unlimited links, email and SMS notifications, Stripe/PayPal | Teams $12/user/mo (25% off yearly) | [2] |
| Acuity Scheduling | None (7-day trial) | Starter $16/mo yearly, $20 monthly: payments, email reminders, intake forms. Text reminders, waitlist and packages from Standard ($27/$34) | [6] |
| Google appointment schedules | With a personal account; some features need a paid Workspace or Google One plan (tiers not confirmed) | n/a | [7] |
| Zoho Bookings | 1 user, email reminders, two-way calendar sync | Basic $6/user/mo yearly, $8 monthly | [8] |
| TidyCal | Unlimited bookings; 1% platform fee on paid bookings | Pro $12/mo or $99/yr: no platform fee, custom domain, unlimited SMS | [9] |
| YouCanBookMe | 1 calendar, 30 bookings/month | Paid prices not confirmed | [10] |
| Microsoft Bookings | Only bundled with Microsoft 365; vendor price not confirmed (third party: about $22/user/mo with Business Premium) | | [11] |

### Service-business booking apps

| Tool | Free tier | Solo paid tier | Extra fees | Source |
|---|---|---|---|---|
| Square Appointments | Free plan "for solo professionals": booking site, reminders | Plus adds cancellation policy, no-show fees, waitlist. US price not confirmed (UK GBP 29, Australia AUD 40) | Card processing (US rate not confirmed) | [12][13] |
| Setmore | Up to 4 users, one email reminder, payments, Setmore branding stays | Pro price not confirmed (page contradicts itself); adds 500 SMS/mo, deposits, two-way sync, Google review requests | | [14] |
| SimplyBook.me | 50 bookings/month, 1 provider | Basic $11.90/mo yearly, $13.90 monthly, 100 bookings; deposits from Basic | SMS credits extra (100 for $8) | [15] |
| Vagaro | None (30-day trial) | $23.99/mo intro (normally $30), 1 location | Processing and texts not confirmed | [16] |
| Fresha | None (7-day trial) | Independent $19.95/mo | 2.79% + $0.20 online; 20% one-time fee (minimum $6) on new marketplace clients | [17] |
| Booksy | None (14-day trial) | $29.99/mo, everything included, 2,000 SMS/mo | 2.49-2.69% + fixed fee; Boost takes 30% of a new client's first visit (cap $100) | [18] |
| GlossGenius | None (14-day trial) | Standard $24/mo yearly, $28 monthly, 500 texts | 2.9% + $0.30 online | [19] |
| Appointy | Vendor page blocked; third party lists Free, then $29.99/mo | | | [20] |

### Home and field service software

| Tool | Free tier | Solo paid tier | Source |
|---|---|---|---|
| Jobber | None (14-day trial) | Core $29/mo yearly, $49 monthly: online booking, quotes, invoices, website. Automated reminders and follow-ups from Connect ($99-$139) | [21] |
| Housecall Pro | None | Basic $59/mo yearly, $79 monthly: online booking, estimates, invoices, review management. Recurring plans only on Max | [22] |
| LawnPro | Free plan advertised | Paid "from $39/mo"; Grow $99/mo yearly with recurring programs and review requests (from a marketing comparison page) | [23] |
| Yardbook | Free tier reported by third parties; vendor site blocked, prices not confirmed | | [28] |
| Time To Pet | None (14-day trial) | Lite $25/mo or $250/yr: client requests, recurring bookings, client app | [24] |
| Pet Sitter Plus | None (30-day trial) | Solo $30/mo (the page shows affiliate rates only) | [25] |
| Thumbtack | No subscription | Pays per lead; vendor gives no per-lead price | [26] |
| Rover | No subscription | Keeps 20% of each US sitter booking (help pages, read via search snippets) | [27] |

### Site builders, WordPress plugins, self-hosted

| Tool | Cost for one solo site | Source |
|---|---|---|
| Wix | Core $29.77/mo billed yearly (about $357/yr) is the first plan with booking and payments | [29] |
| Squarespace | Website from $19/mo yearly ($25 monthly); Scheduling is a separate product, price not confirmed | [30][31] |
| Carrd | Pro Standard from $19/yr; no booking, so a scheduler gets embedded | [32] |
| Amelia | Lite is free (email and SMS notifications, 20+ languages); paid prices unclear on the page | [33][34] |
| Bookly | Lite free (5 services, no payments); Pro $199 one-time on CodeCanyon, add-ons extra | [35][36] |
| Simply Schedule Appointments | Basic free; Plus $99 first year ($129 renewal); SMS and payments from Professional ($199) | [37] |
| BookingPress | Free with PayPal; Standard $89/yr or $229 lifetime, with email/SMS/WhatsApp reminders | [38] |
| Easy!Appointments | Free (GPL-3.0); PHP 8.2+ and MySQL host | [39] |
| Cal.diy | Free (MIT); Node 18+, PostgreSQL 13+; "personal, non-production use" | [5] |
| Tymeslot | Free (AGPL-3.0); Docker, Elixir, PostgreSQL 14+ | [40] |
| **GroveMinder** | $0 licence; any PHP host plus a Firebase project. Hosting cost and Firebase free-tier limits were not researched | |

**What the price range means.** A solo operator pays $0 for a capped or branded free tier, then
roughly $100-$360 a year for a hosted tool with reminders and payments, or $300-$950 a year for home-service
software (Jobber Core yearly to Housecall Pro Basic monthly). Marketplaces cost nothing up front but
take 20-30% of a new client's booking [17][18][27] or charge per lead [26]. GroveMinder's
running cost is whatever the operator already pays for hosting.

## 3. What they do better

Each theme is ranked by how many tools have it and how much evidence backs it.

1. **Reminders and no-show control.** Almost every paid tool sends reminders: Calendly Standard,
   Acuity Starter, Square Free, Jobber Connect, Booksy, BookingPress Standard
   [1][6][12][21][18][38]. Cal.com's free tier includes SMS [2]. The evidence is strong though
   all clinical: reminder trials show attendance gains (Cochrane RR about 1.14 for text vs none;
   a 13-RCT meta-analysis OR 1.62) [41][43][45]. No credible trial compares email with SMS. Deposits
   and card holds appear in Square Plus, Setmore Pro, SimplyBook Basic and GlossGenius
   [12][14][15][19], but the evidence for them is only observational (restaurant data: 0.8% no-shows
   with a deposit vs 2.5% without) [47].
2. **Online payment.** Stripe or PayPal is free on Cal.com and Google, and entry-tier on nearly
   everything else [2][7][1][6]. GroveMinder shows Venmo, Cash App and Zelle handles only.
3. **Time slots, durations and buffers.** Every tool in segments 1, 2 and 4 books by timed slot
   [7][39][40]. This is the one gap GroveMinder should not simply copy: day-booked trades such as
   gardening, house sitting and cleaning do not sell 30-minute slots, and that is GroveMinder's niche.
4. **Reviews and discovery.** Setmore Pro, LawnPro Grow and Housecall Pro automate review requests
   [14][23][22]. Booksy wires in Reserve with Google [18]. BrightLocal 2026 (1,002 US adults): 97%
   read reviews of local businesses, 47% won't use a business with fewer than 20, 74% look only at
   the last three months, and 89% expect the owner to reply [51]. GroveMinder collects testimonials
   on its own site, which Google treats as self-served and ineligible for star snippets [52].
5. **Client self-service.** Clients can reschedule or cancel from a link, fill in per-service intake
   forms (Acuity, Google, Booksy waivers, GlossGenius Gold), and, in home-service tools, use a client
   hub or app (Time To Pet, LawnPro, Jobber) [6][7][18][19][24][23][21].
6. **Home-service workflow.** Quotes and estimates (Jobber, Housecall Pro, LawnPro), recurring
   visits (Time To Pet Lite, LawnPro programs, Housecall Pro Max), and invoices with card payment
   [21][22][23][24]. For GroveMinder's demo trade (garden care) these matter more than slots.
7. **Two-way calendar sync.** Free on Zoho, a Setmore Pro feature, and paid add-ons in SSA and Amelia
   [8][14][37][34]. GroveMinder imports iCal busy dates by hand and pushes confirmed bookings.
8. **Setup and upkeep.** Hosted builders handle hosting, updates and backups. Self-hosted rivals
   ship a browser setup wizard (Easy!Appointments) or a Docker one-liner (Tymeslot) [39][40].
   GroveMinder's setup needs a theme repo, a GitHub Action, a Firebase project, rules, an admin user
   and SFTP secrets. No source supports calling that easier.
9. **Translations.** Amelia (20+ languages), Easy!Appointments, Tymeslot (nine) [33][39][40].
   GroveMinder's copy can be overridden but is English, and dates are not localised.
10. **Distribution.** Marketplace listings (Vagaro, Fresha, Booksy) and booking buttons on
    Instagram, Facebook and Apple Maps (Vagaro) [16][17][18]. These are out of reach for a
    self-hosted template.

## 4. Where GroveMinder is ahead

- **No fee, cap or branding.** Free rivals cap bookings (YouCanBookMe 30/month, SimplyBook 50),
  take a platform fee (TidyCal 1%), or keep their logo (Setmore Free; Acuity until Premium; TidyCal
  until Pro) [10][15][9][14][6]. GroveMinder has none of these.
- **No cut of new clients.** Fresha takes 20% of a new marketplace client, Booksy 30%, Rover about
  20% of every booking [17][18][27].
- **A whole site, not a widget.** Moderated testimonials, FAQ, a rate-request form and hidden rates
  are not on the scheduling tools' pricing pages or in the self-hosted READMEs read for this report.
  That is an absence in what was read, not proof they lack them.
- **Ownership.** The operator owns the code and the Firebase data. Cal.com's April 2026 move
  shows that a vendor, even an open-source one, can change terms [3][4].
- **Day-level requests fit day-booked work.** Request-to-book adds a human step. In a marketplace
  that step has been shown to add bias (hosts accepted 50% vs 42% of requests by name) [50]. For a
  solo operator the request step pays off only if replies are fast: an audit of 2,241 US firms found
  a 42-hour average reply to web leads and 23% never replied [49].
- **Light hosting.** Any PHP host is enough. Easy!Appointments needs MySQL; Cal.diy and Tymeslot need
  Node or Elixir with PostgreSQL [39][5][40].

## 5. Features worth building here, ranked

Ranked by evidence of impact, fit with a day-booked solo operator, and effort in this stack (static
pages, Firebase rules, four PHP endpoints, CSP-hashed inline scripts). S/M/L is rough effort.

| # | Feature | Why | Effort | Where it lands |
|---|---|---|---|---|
| 1 | **Reply fast: one-click confirm or decline from the admin email, and an expected reply time in the visitor's "request received" mail** | Request-to-book only works with quick replies [49]. The visitor copy already exists (`booking_visitor`), so the default text can promise a reply window today | M (signed, single-use links in `mailer.php`; a new endpoint or a token check in `admin.html`) | `mailer.php`, `email-templates.json`, `admin.html` bookings |
| 2 | **Email reminder the day before a confirmed booking, with a "need to change?" reply link** | Best-evidenced feature in the research [41][42][43][45]; offered by nearly every rival | M (needs a scheduler: host cron or a scheduled GitHub Action calling a new admin-only PHP endpoint; a new template) | new PHP endpoint, `email-templates.json`, setup docs |
| 3 | **Post-job review request** pointing to the operator's Google review link (`googleReviewUrl` in `site-config.js`), sent to every client with no screening by sentiment | Reviews drive local trust [51]; Google ignores self-served ratings [52]; the FTC rule bans fake or sentiment-gated incentives [53] | S-M (template plus a "job done" button on a confirmed booking) | `admin.html` bookings, `mailer.php` `FORMS`, `site-config.js` |
| 4 | **Cancellation policy and deposit note**: a config text shown on the booking form and in the confirmation mail, plus an optional "deposit requested" line using the existing payment handles | Cheapest no-show step; deposit evidence is weak, so text before money [47] | S | `site-config.js` `copy`, `index.html` booking form, templates |
| 5 | **Optional payment link per service** (e.g. a Stripe Payment Link URL) shown after a booking is confirmed | Online payment is standard everywhere [1][2][6]; a link needs no server code or keys | S | `admin.html` services, `index.html` pay section, rules for the new field |
| 6 | **LocalBusiness/Service JSON-LD from `site-config.js`**, plus a README step to put the booking URL in the Google Business Profile "appointment link" field with UTM tags | Documented by Google, low effort, no guaranteed rich result [56][57]. Reserve with Google needs an approved partner and a real-time API, so it is out of reach [58] | S (an `application/ld+json` block does not run, but check `tools/csp-hashes.mjs` skips it) | `index.html`, `README.md` |
| 7 | **Privacy notice template and data-request how-to**; check what App Check / reCAPTCHA sets before claiming no cookie banner is needed | Any site holding names and emails needs a notice [59]; GDPR access and erasure requests get one month [60] | S | `README.md`, `theme-template/`, a footer link |
| 8 | **Booking data export** (CSV of bookings, testimonials and settings from the admin panel) | Ownership is the main pitch, so make it real; also a backup | S | `admin.html` |
| 9 | **Guided setup**: a `tools/setup.ps1` checklist (Firebase project, rules deploy, admin uid, secrets) and a first-run panel in admin that flags missing settings | The one area where every rival is plainly ahead [39][40]; it decides whether anyone but the author can use the template | M | `tools/`, `admin.html`, `README.md` |
| 10 | **Per-service intake questions** (e.g. garden size, pet details) defined in admin and shown on the booking form | Acuity, Google, Booksy, GlossGenius have them [6][7][18][19]; saves a question round-trip | M (Firestore rules must accept a bounded `answers` map) | `admin.html` services, `index.html` form, `firestore.rules` |
| 11 | **Recurring request**: "weekly / fortnightly / monthly" on the booking form, shown on the admin card and in the calendar push | Table stakes in home-service software [24][23][22]; fits garden care and dog walking | M | `index.html` form, `admin.html`, `cal-push.php` (RRULE) |
| 12 | **Part-of-day availability** (morning / afternoon / all day) as an option per date, instead of full time slots | Gives some of the slot benefit [7] without leaving the day-booked niche | M-L (data model change for `availableDates`, both calendars, rules) | `index.html` calendar, `admin.html` calendar, `firestore.rules` |
| 13 | **Scheduled iCal import** so busy dates block themselves (same scheduler as #2) | Two-way sync is common [8][14]; manual sync goes stale | M | `ical-proxy.php` logic reused server side |
| 14 | **Quote reply to a rate request**: the operator answers with a price and the visitor accepts it as a booking | Core of Jobber, Housecall Pro and LawnPro [21][22][23] | L | new flow across both pages and `mailer.php` |
| 15 | **Locale for dates and month names** (`Intl.DateTimeFormat` with a `locale` config) and a translated `COPY_DEFAULTS` | Common in self-hosted rivals [33][39][40]; cheap because the copy is already overridable | S-M | `site-core.js`, both calendars |
| 16 | **WCAG 2.2 AA check across all five themes**, plus an optional accessibility statement template | Expected under ADA guidance and the EAA [61][62]; phase 6 fixed the main issues, and 2.5.8 (24 px targets) and 3.3.8 (accessible login) are the new criteria to check | S | both pages, `site-core.js` `THEMES` |
| 17 | **SMS reminders** through the operator's own Twilio (or similar) account, off by default | Rivals bundle SMS [18][19][14], but it brings a paid account and keys, and no trial shows it beats email | L | new PHP endpoint, secrets file |

**Not worth building:** Reserve with Google (partner-only [58]), marketplace listing, POS or card
readers, multi-staff and routing, packages, gift cards and memberships, client log-in accounts.
Each serves salons or teams, needs a payment processor, or breaks the no-subscription, self-hosted
model.

**Already in place, keep it:** the instant "request received" email covers the out-of-hours case.
Vendor-only figures put 65-80% of bookings on phones and 22-48% outside business hours [54][55], so
the mobile layout and fast confirmation from phase 6 matter more than any new feature.

## 6. Open questions for whoever builds these

- Reminders (#2), scheduled import (#13) and SMS (#17) all need something to run on a timer. A host
  cron job is the simplest. A scheduled GitHub Action would mean a new workflow file, and the deploy
  and CI files are off limits for routine work, so that choice belongs to the operator.
- One-click email links (#1) are a new way into admin actions without a Firebase token. They need
  their own review in the style of `docs/security-review-2026-11-06.md`: single use, expiry, and
  safe to fetch twice (mail scanners open links).
- Several prices above are "not confirmed" (Square US, Setmore Pro, Squarespace Scheduling, Amelia,
  YouCanBookMe, Microsoft Bookings, Yardbook). Check them before using them in marketing copy.

## Sources

All read 2026-11-11. "(secondary)" marks third-party pages used only where the vendor gave no
figure; "(snippet)" marks pages that blocked the fetch and were read from search results.

Scheduling links
1. Calendly pricing. https://calendly.com/pricing
2. Cal.com pricing. https://cal.com/pricing
3. Cal.com blog, "Cal.diy: open source to closed source". https://cal.com/blog/cal-diy-open-source-to-closed-source
4. It's FOSS, Cal.com goes proprietary. https://itsfoss.com/news/cal-com-goes-proprietary/
5. Cal.diy repository README. https://github.com/calcom/cal.com
6. Acuity Scheduling pricing. https://acuityscheduling.com/pricing
7. Google Calendar Help, appointment schedules. https://support.google.com/calendar/answer/10729749
8. Zoho Bookings pricing. https://www.zoho.com/bookings/pricing.html
9. TidyCal pricing. https://tidycal.com/pricing
10. YouCanBookMe pricing. https://youcanbook.me/pricing
11. Zeeg, Microsoft Bookings cost (secondary). https://zeeg.me/en/blog/post/microsoft-bookings-cost

Service-business booking apps
12. Square Appointments pricing (US). https://squareup.com/us/en/appointments/pricing
13. Square Appointments pricing (UK; Australia at /au/en/) (snippet). https://squareup.com/gb/en/appointments/pricing
14. Setmore pricing. https://www.setmore.com/pricing
15. SimplyBook.me pricing. https://simplybook.me/en/pricing
16. Vagaro pricing. https://www.vagaro.com/pro/pricing
17. Fresha pricing. https://www.fresha.com/pricing
18. Booksy Biz pricing (US). https://biz.booksy.com/en-us/pricing
19. GlossGenius pricing. https://glossgenius.com/pricing
20. Capterra, Appointy pricing (secondary). https://www.capterra.com/p/122249/Appointy/pricing/

Home and field service
21. Jobber pricing. https://www.getjobber.com/pricing/
22. Housecall Pro pricing. https://www.housecallpro.com/pricing/
23. LawnPro comparison page (October 2026). https://www.lawnprosoftware.com/compare
24. Time To Pet pricing. https://www.timetopet.com/pricing
25. Pet Sitter Plus pricing. https://www.petsitterplus.com/pricing
26. Thumbtack for pros. https://www.thumbtack.com/pro/
27. Rover Help, "Is Rover free?" (snippet). https://support.rover.com/hc/en-us/articles/203062400-Is-Rover-free
28. TrustRadius, Yardbook pricing (secondary). https://www.trustradius.com/products/yardbook/pricing

Site builders, WordPress plugins, self-hosted
29. Wix plans. https://www.wix.com/upgrade/website
30. Squarespace pricing. https://www.squarespace.com/pricing
31. Squarespace Scheduling. https://www.squarespace.com/scheduling
32. Carrd Pro. https://carrd.com/pro
33. Amelia on WordPress.org. https://wordpress.org/plugins/ameliabooking/
34. Amelia pricing. https://wpamelia.com/pricing/
35. Bookly on WordPress.org. https://wordpress.org/plugins/bookly-responsive-appointment-booking-tool/
36. Bookly Pro on CodeCanyon. https://codecanyon.net/item/bookly-booking-plugin-responsive-appointment-booking-and-scheduling/7226091
37. Simply Schedule Appointments pricing. https://simplyscheduleappointments.com/pricing/
38. BookingPress pricing. https://bookingpressplugin.com/pricing/
39. Easy!Appointments repository and releases. https://github.com/alextselegidis/easyappointments
40. Tymeslot repository. https://github.com/tymeslot/tymeslot

Evidence
41. Gurol-Urganci et al., Cochrane review of text reminders, 2013 (snippet). https://pubmed.ncbi.nlm.nih.gov/24310741/
42. Robotham et al., BMJ Open, 2016 (snippet). https://bmjopen.bmj.com/content/6/10/e012116.full
43. Boksmati et al., Journal of Medical Systems, 2016 (snippet). https://link.springer.com/10.1007/s10916-016-0452-2
44. Review of phone and SMS reminders, PMC, 2011. https://pmc.ncbi.nlm.nih.gov/articles/PMC3188816/
45. JHMHP review of 10 outpatient RCTs, 2026 (snippet). https://jhmhp.amegroups.org/article/view/10215/html
46. A/B testing of SMS reminder wording, PMC, 2020. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7310733/
47. Resos, restaurant cancellation and deposit data (vendor). https://resos.com/restaurant-cancellation-policy/
48. Square Help, Reserve with Google limits (vendor). https://squareup.com/help/ca/en/article/6567-reserve-with-google
49. Oldroyd, McElheran and Elkington, "The Short Life of Online Sales Leads", HBR, 2011. https://scholarsarchive.byu.edu/facpub/9711
50. Edelman, Luca and Svirsky, "Racial Discrimination in the Sharing Economy", AEJ: Applied Economics, 2017. https://doi.org/10.1257/app.20160213
51. BrightLocal, Local Consumer Review Survey 2026 (vendor-run survey). https://www.brightlocal.com/research/local-consumer-review-survey/
52. Google Search Central, review snippet structured data. https://developers.google.com/search/docs/appearance/structured-data/review-snippet
53. FTC, final rule banning fake reviews and testimonials, 2024. https://www.ftc.gov/news-events/news/press-releases/2024/08/federal-trade-commission-announces-final-rule-banning-fake-reviews-testimonials
54. Square, how customers use Square Appointments, 2018 (vendor). https://squareup.com/us/en/townsquare/how-customers-use-square-appointments
55. SchedulingKit, mobile booking statistics 2026 (aggregator). https://www.schedulingkit.com/statistics/mobile-booking-statistics
56. Google Search Central, LocalBusiness structured data. https://developers.google.com/search/docs/appearance/structured-data/local-business
57. Google Business Profile Help, booking links. https://support.google.com/business/answer/6218037
58. Google Actions Center, appointments integration policies. https://developers.google.com/actions-center/verticals/appointments/e2e/policies/integration-policies
59. UK ICO, cookies and privacy notices for small organisations. https://ico.org.uk/for-organisations/advice-for-small-organisations/cookies-and-privacy-notices/cookies-and-privacy-notices-in-detail/
60. GDPR Article 12. https://gdpr-info.eu/art-12-gdpr/
61. US DOJ, guidance on web accessibility and the ADA. https://www.ada.gov/resources/web-guidance/
62. W3C, what's new in WCAG 2.2. https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/
63. Whitespark, Local Search Ranking Factors 2026 (expert survey, read via summaries). https://whitespark.ca/local-search-ranking-factors/
64. Airbnb Engineering, Smart Instant Book filter (vendor). https://medium.com/airbnb-engineering/smart-instant-book-filter-book-with-confidence-ab3d6dace0b2
