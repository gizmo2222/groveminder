# GroveMinder — Availability & Booking Site

A personal booking and availability site with a Firebase-backed admin panel. Built as a reusable product: `site-config.js` holds everything specific to one site, and a real site is a small "theme" repo (that file plus its images) laid over this one at deploy time — see [Making a theme](#4-making-a-theme).

## Stack

- Static HTML/CSS/JS — no build step
- Firebase Firestore for settings, bookings and testimonial submissions
- Firebase Auth (email/password) for admin login
- PHP endpoints for email, calendar push and iCal sync
- GitHub Actions SFTP deploy with an SSH key

## Demo

**Live demo: [metacrystal.com/groveminder](https://metacrystal.com/groveminder/)** — "Wren's Garden Care", a fictional business, with a working admin panel at [`admin.html`](https://metacrystal.com/groveminder/admin.html). No login is needed.

The demo has no backend:

- `site-config.demo.js` is the demo's settings (fictional business, sample services, FAQ and testimonials) with `demo: true`. The deploy uploads it **as `site-config.js`**.
- `demo-firebase.js` is loaded on both pages but does nothing unless `demo: true`. In demo mode it stands in for Firebase: it seeds sample bookings, availability and a pending testimonial into the visitor's own browser (`localStorage`, keys starting `groveminder-demo:`), signs them straight into the admin panel, and shows a note instead of sending emails or calendar updates.
- A bar at the top says it's a demo and offers **Reset demo**, which restores the sample data.
- The PHP endpoints are not deployed with the demo (the deploy removes them from the server), so the public demo can't send email.

Everything a visitor changes — bookings, settings, theme, testimonials — stays in their browser and affects nobody else.

To run the demo locally (needs Python; it serves a temporary copy on `http://localhost:8080/`):

```powershell
.\tools\preview.ps1
```

**A real site** is a theme repo with its own `site-config.js`, deployed with the PHP endpoints — see [Making a theme](#4-making-a-theme). `demo-firebase.js` ships with it too; it stays inactive.

## Setting up a new site

Once you have a theme folder, `tools\setup.ps1` checks it against steps 1-8 below and prints `[ok]`, `[todo]` (with the step to follow), `[skip]` or `[manual]` for each. It changes nothing; add `-DeployRules` to also publish `firestore.rules` with the Firebase CLI (step 3), and `-WhatIf` to see that without running it.

```powershell
.\tools\setup.ps1 -Theme ..\my-site
```

### 1. Create a Firebase project

1. Go to [console.firebase.google.com](https://console.firebase.google.com) and create a project
2. Add a **Web app** and copy the config object
3. Enable **Firestore** (start in production mode)
4. Enable **Authentication → Email/Password**
5. **Turn off public sign-ups:** Authentication → Settings → User actions → uncheck **Enable create (sign-up)**. Otherwise anyone can create an account using the site's public API key.
6. Create the admin user under Authentication → Users, and copy their **User UID**
7. Add your domain to **Authentication → Settings → Authorized domains**

### 2. Make that user an admin

In Firestore → Data, create a collection named `admins` with one document whose **document ID is the admin's User UID**. Fields don't matter; add one such as `name` = your name.

Only users listed here can use the admin panel, read bookings or calendar credentials, or call the admin-only PHP endpoints. Being signed in is not enough.

### 3. Publish the Firestore security rules

Copy the contents of [`firestore.rules`](firestore.rules) into Firestore → Rules and click **Publish** (or run `firebase deploy --only firestore:rules`). Do step 2 first, or the admin panel will lock you out.

The rules:

- let anyone read the public `config` settings, so nothing secret goes there; they refuse an `icalUrl` in `config`
- let visitors **create** bookings and testimonials, but only well-formed ones with sensible lengths, a valid email and status `pending` / `approved: false`
- keep `bookings`, `testimonials`, `private` (the iCal address and calendar credentials) and config writes admin-only

### 4. Making a theme

A site lives in its own small repo, a **theme**. It holds only what is specific to that site; the pages, `site-core.js` and the PHP stay here and are fetched at a pinned version on every deploy, so a theme never carries a copy of the product.

| In the theme repo | What it is |
|---|---|
| `site-config.js` | A copy of this repo's `site-config.js`, filled in (below) |
| Images, e.g. `logo.png` | Optional. The `heroImage` named in `site-config.js` is uploaded automatically; list any others in `THEME_FILES` in the workflow |
| `privacy.html` | Optional. The privacy notice, from [`theme-template/privacy.html`](theme-template/privacy.html); list it in `THEME_FILES` and set `privacyUrl` (see [Privacy](#privacy)) |
| `accessibility.html` | Optional. The accessibility statement, from [`theme-template/accessibility.html`](theme-template/accessibility.html); list it in `THEME_FILES` and set `accessibilityUrl` (see [Accessibility](#accessibility)) |
| `.github/workflows/deploy.yml` | A copy of [`theme-template/deploy.yml`](theme-template/deploy.yml) with the four values marked `CHANGE` set |
| `.github/known_hosts` | Your server's SSH host keys (below) |

With this repo and the new one side by side (here `my-site`, hosted at `example.com`):

```powershell
New-Item -ItemType Directory -Force my-site\.github\workflows
```

```powershell
Copy-Item groveminder\site-config.js my-site\
```

```powershell
Copy-Item groveminder\theme-template\deploy.yml my-site\.github\workflows\
```

```powershell
cmd /c "ssh-keyscan example.com > my-site\.github\known_hosts"
```

Then edit `my-site\site-config.js`. It is data only:

```js
const SITE_CONFIG = {
    firebase: { /* paste your Firebase config here */ },

    siteName: "Your Name",
    navEmoji: "🌳",
    tagline:  "Your tagline here",
    heroDesc: "A short description of what you offer.",
    heroImage: "",             // optional image shown in the hero instead of navEmoji

    // Pick one of the named themes (grove, coastal, lavender, slate, terracotta)
    // — or override individual colors in the `colors` block.
    theme: "grove",
    colors: {},
    themePicker: true,         // false: fix the theme here and hide the admin's picker

    // Optional wording. Anything left out keeps the product's neutral default.
    copy: {
        // navBook: "Book", navAsk: "Ask", testimonialsEmpty, notesPlaceholder,
        // roleExample, ratesIntro, rateDetailsPlaceholder, rateNotesExample
        // replyWindow: "within 24 hours" (the reply promise on the forms and, through
        // {replyWindow}, in the default visitor emails)
        // cancellationPolicy, depositNote: empty by default. When set, each shows under
        // the booking form and, through {policy} and {deposit}, in the confirmation email
        // (the deposit line lists the saved Venmo, Cash App and Zelle handles). A saved
        // "Booking confirmed" template needs {policy}{deposit} added to its body by hand.
    },

    // Optional search-engine details (step 9): type, url, areaServed, telephone,
    // address, priceRange. Left out, the page still describes itself from the
    // values above; business: false leaves that description out.
    business: {},

    // Optional: the Google Business Profile "Ask for reviews" link (step 9). Set, it
    // adds a "Job done — ask for a review" button to confirmed bookings. Empty = no button.
    googleReviewUrl: "",

    // Optional: the site's public address, e.g. "https://example.com/" (https only).
    // Set, the new-booking email to you gets a "Review it:" link into the admin panel.
    siteUrl: "",

    // Optional: your time zone, e.g. "America/Chicago". Calendar events and the
    // reminder timer use it. Empty = the admin browser's zone (calendar), the server's (timer).
    timezone: "",

    defaultServices: [ /* edit or replace */ ],
    defaultTestimonials: [],   // real ones are approved in the admin panel
    defaultFaq: [ /* edit or replace */ ],
};
```

Themes can also be switched at runtime from the admin panel — that choice is saved in Firestore and overrides the file-level default. The `colors` overrides stay on top of whichever theme is active. With `themePicker: false` the theme in this file always wins and the admin's Appearance section is hidden.

The PHP endpoints read `projectId` and `siteName` from this file too, so there is nothing to configure on the server. Keep those two values in double quotes.

A theme only adds files. The deploy refuses a theme file with the same name as a product file, so the pages and PHP on a site are always exactly this repo's at the pinned version.

**Preview** the theme over this product before pushing (run from this repo's folder; needs Python). PHP is not run, so no emails are sent, but the pages do talk to the theme's real Firebase project:

```powershell
.\tools\preview.ps1 -Theme ..\my-site
```

**Upgrading** a site to a newer GroveMinder: change `ref` in the theme's `deploy.yml` to the new release's commit SHA and push the theme. Use the SHA, not the tag name: a tag can be moved, a SHA cannot. To find it, run `git rev-parse vX.Y.Z^{commit}` in a clone of this repo.

Until the first testimonial is approved, the Testimonials section shows a short "kind words … will be shared here soon" note, so the space is held without inventing reviews.

### 5. Deploy key (SSH)

The deploy signs in to the server with an SSH key, not a password.

1. Create a key pair for this site only (no passphrase, since GitHub Actions uses it unattended):
   ```sh
   ssh-keygen -t ed25519 -N "" -C "groveminder-deploy (GitHub Actions)" -f ~/.ssh/groveminder_deploy
   ```
2. Install the **public** key on the server for the SFTP user (asks for that user's password once; the user needs shell access, or use your host's panel to add the key):
   ```sh
   cat ~/.ssh/groveminder_deploy.pub | ssh USER@metacrystal.com "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ```
3. Add the **private** key as a GitHub secret (run this in the theme repo's folder, so the secret lands on that repo):
   ```sh
   gh secret set SSH_PRIVATE_KEY < ~/.ssh/groveminder_deploy
   ```
   In Windows PowerShell, which has no `<` redirect, run it through cmd instead:
   ```powershell
   cmd /c "gh secret set SSH_PRIVATE_KEY < %USERPROFILE%\.ssh\groveminder_deploy"
   ```
4. Push (or use **Run workflow** on the Actions tab). The deploy log says "Deploy key: accepted by the server" when the key works. Then delete the `SFTP_PASSWORD` secret.

The server's host keys are pinned in the repo's `.github/known_hosts` (this repo's is [here](.github/known_hosts)), so the deploy refuses to upload anywhere else. If your host ever changes its keys, refresh that file with `ssh-keyscan` as in step 4.

### 6. GitHub secrets

Set these on the theme repo:

| Secret | Value |
|---|---|
| `SFTP_USER` | Your hosting (SFTP) username |
| `SSH_PRIVATE_KEY` | The deploy key from step 5 |
| `SFTP_PASSWORD` | Optional. Only used if the key is refused; delete it once the key works |

Where the site goes is set by `DEPLOY_HOST` and `DEPLOY_DEST` in the theme's `deploy.yml`. All requests use relative paths, so the site works from a subfolder.

### 7. Push to deploy

In the theme repo:

```powershell
git push
```

GitHub Actions checks out the theme and GroveMinder at the pinned version, then [`tools/deploy.sh`](tools/deploy.sh) uploads the product's pages and PHP, the theme's `site-config.js` and its images. The admin panel is at `admin.html` in the same folder.

**Note:** pushing *this* repo publishes the **demo** to `metacrystal.com/groveminder/` (see [Demo](#demo)) through the same script in demo mode. It does not change any site built on it: a site moves to a newer version only when its theme's pinned `ref` is changed.

### 8. Lock down the live project (console only)

The code can't do these two steps; they are settings in the Firebase and Google Cloud consoles. Without them, anyone can use the site's public API key from their own script (security review M3 and L11).

1. **Restrict the web API key to your site.** In Google Cloud console → APIs and Services → Credentials, open the **Browser key** that Firebase created for the project (its value is `apiKey` in `site-config.js`).
   - Under **Application restrictions**, choose **Websites** and add the site's address with `/*`, for example `https://hollypoppins.com/*` and `https://www.hollypoppins.com/*`.
   - Also add the sign-in domain, `https://<project-id>.firebaseapp.com/*` (the `authDomain` in `site-config.js`), or the admin login stops working.
   - If you preview the theme against the live project (`.\tools\preview.ps1 -Theme ..\my-site`), add `http://localhost:8080/*` too, or leave it out and preview only the demo.
   - Click **Save**, wait five minutes, then check that the public site loads its calendar and the admin panel signs in.
   - While you are there, check that public sign-ups are still off (step 1.5).
2. **Turn on App Check and enforce it for Firestore.** This stops scripts that skip the page from writing bookings and testimonials in bulk.
   1. Create a reCAPTCHA v3 key at [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin/create) for the site's domain. It gives a site key and a secret key.
   2. In the Firebase console → App Check → Apps, register the web app with reCAPTCHA and paste the **secret** key.
   3. In the theme repo's `site-config.js`, set `appCheckSiteKey` to the **site** key, then commit and push to deploy:

      ```powershell
      git commit -am "Turn on App Check"; if ($?) { git push }
      ```

   4. Wait a few days, then open App Check → APIs → Cloud Firestore. Nearly all requests should be verified. Check that a booking from the site still emails you and that the admin's calendar sync and push still work.
   5. Click **Enforce** for Cloud Firestore. A visitor whose browser still has a page from before App Check was turned on gets errors until they reload it.

   A site whose `authDomain` is its own domain must also add that domain to `frame-src` in `admin.html`'s CSP (see the v1.2.0 notes).

### 9. Search and Google Business Profile (optional)

The public page describes the site to search engines as a schema.org `LocalBusiness`: a JSON-LD block built from `siteName`, `heroDesc`, `heroImage`, the saved contact email and the active services. Add what a search result should also show in `business` in `site-config.js` (`type`, `url`, `areaServed`, `telephone`, `address`, `priceRange`); set `business: false` to leave the block out. Check it with Google's [Rich Results Test](https://search.google.com/test/rich-results) after the deploy.

If the business has a [Google Business Profile](https://business.google.com/), point its booking button at the site's booking section, tagged so the visits can be told apart in analytics:

1. In the profile, open **Edit profile** → **Contact** → **Appointment links** (or **Bookings**, depending on the business type).
2. Add the site's address with `#book` on the end and UTM tags before it, for example:

   ```text
   https://example.com/?utm_source=google&utm_medium=organic&utm_campaign=gbp_booking#book
   ```

3. Save, then open the profile in a private window and check that the button lands on the calendar.

To ask clients for a Google review after a job:

1. In the profile, open **Ask for reviews** and copy the link it shows (it starts `https://g.page/r/`).
2. Paste it as `googleReviewUrl` in `site-config.js` and push the theme.
3. In the admin panel, each confirmed booking with an email now has a **Job done — ask for a review** button. It sends the "Review request" email (editable under Settings → Email templates; `{reviewUrl}` is the link) and then shows "Review requested", so a client is asked once. Every client gets the same button: Google does not allow asking only the happy ones.

The server only sends the link from `site-config.js`, and only an `https://` address of at most 500 characters with no spaces.

### 10. Day-before reminders (optional)

The site can email a visitor the day before a confirmed booking. That needs a timer on the server: a cron job that calls `mailer.php` once an hour. Sites that skip this step see no change, since the switch is off by default.

1. **Add the cron line.** In cPanel, open **Cron Jobs**, choose **Once Per Hour** (`0 * * * *`) and enter the command below, with the path to your site's web folder:

   ```text
   php /home/you/public_html/mailer.php cron
   ```

2. **Only if the host's cron can call a URL but not run a command**, use the URL form instead: a POST to `https://your-site/mailer.php` with the body `{"form":"cron"}` and the header `X-Cron-Key` set to a key. Never put the key in the URL. The key lives on the server only:
   1. Make a key in PowerShell:

      ```powershell
      [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
      ```

   2. Copy `groveminder-secrets/cron.php.example` to `cron.php`, paste the key as `'key'`, and upload it by SFTP to the `groveminder-secrets` folder next to the web folder, beside `calendar.php` (for a site in `/home/you/public_html`, that is `/home/you/groveminder-secrets/cron.php`). `tools/deploy.sh` never uploads it.

   Without that file, or with a key shorter than 32 characters, `mailer.php` answers 404 to the URL form. It accepts at most 12 runs an hour.

3. **Turn the switch on.** In the admin panel, open **Settings** → **Reminders**, turn on **Email a reminder the day before**, and save. From then on, a confirmed booking with an email address and a date after today queues a reminder, and its card shows "Reminder queued". Declining the booking drops it. The wording is the "Day-before reminder" email under Settings → Email templates.

4. **Check the status line** under the switch. It reads the timer's last run:
   - "Last run: 20 minutes ago." The timer works. With an hourly cron line it should never say more than about an hour.
   - "The timer has not run yet: see the README, Day-before reminders." No run has reached `mailer.php`: check the cron line and its path (or the key, for the URL form).
   - "Couldn't check the reminder timer." The page could not ask the server (offline, or the sign-in expired). Reload the page.

Each run sends the reminders for tomorrow's bookings once it is past 09:00 in the site's `timezone` (from `site-config.js`; the server's own zone when that is empty), at most 50 a run. A message the server could not send is tried again on the next run, three tries in all. Nothing is sent for a booking made for the same day.

**When the timer does not run**, no reminders go out and nothing else breaks: bookings, emails and the admin panel work as before, and the status line says when the last run was. Queued reminders wait until their booking date passes, and the next run that does happen deletes them unsent.

**Privacy.** Each queued reminder keeps the visitor's email address, name, service and booking date (inside the rendered message) in a file in the private `groveminder-data` folder next to the web folder, the same folder as the rate limits; only on a host where that folder cannot be written does it fall back to a `data` folder inside the site. Nothing of it goes to Firestore. It stays there until the day after the booking, when the next run deletes it.


| File | Purpose |
|---|---|
| `site-config.js` | Everything specific to one site. Data only; a theme repo supplies its own |
| `site-core.js` | Product logic shared by both pages: theme presets, favicon, default wording |
| `index.html` | Public site |
| `admin.html` | Password-protected admin panel |
| `mailer.php` | Sends the emails for form submissions, built from the saved templates |
| `cal-push.php` | Adds confirmed bookings to a calendar: email (.ics), Google Calendar, Apple iCloud/CalDAV. Admin only |
| `ical-proxy.php` | Fetches an iCal feed for "Sync from Calendar" (works around CORS). Admin only |
| `hp-lib.php` | Shared PHP helpers: admin check, rate limits, Firestore reads |
| `site-config.demo.js` | The demo's settings (`demo: true`); uploaded as `site-config.js` by this repo's deploy |
| `demo-firebase.js` | Offline Firebase stand-in, active only in demo mode |
| `email-templates.json` | Default email templates, shared by `mailer.php` and the admin editor |
| `firestore.rules` | Firestore security rules (publish in the Firebase console; not deployed to the server) |
| `tools/deploy.sh` | The SFTP upload, used by this repo's demo deploy and by every theme's deploy |
| `tools/preview.ps1` | Local preview of the demo, or of a theme laid over this product |
| `theme-template/deploy.yml` | Deploy workflow to copy into a theme repo |
| `theme-template/privacy.html` | Privacy notice to fill in and upload with a theme (see [Privacy](#privacy)) |
| `theme-template/accessibility.html` | Accessibility statement to fill in and upload with a theme (see [Accessibility](#accessibility)) |
| `.github/workflows/deploy.yml` | Deploys the demo on push to `master` |
| `.github/known_hosts` | Pinned SSH host keys for the demo's server |

### 11. Busy calendar (optional)

The same hourly cron line from step 10 can keep the booking calendar clear of days you are busy. Give the admin panel the secret iCal address of your own calendar (Settings → **Block busy dates automatically**, then **Save busy calendar**). The server fetches it at once and then on every timer run, and the public calendar stops offering any day that has an event in it. Your available dates in Firestore are not changed: remove the address (**Remove**) and those days are offered again.

- An event marked "show as free" (`TRANSP:TRANSPARENT`) or cancelled blocks nothing. A timed event blocks its whole day. Recurring events are expanded for the coming year, as in the manual import.
- The status line under the field shows how many busy days were found, from which host, and when the feed was last read, or the last error. A failed read keeps the last good list.
- The address is kept only on the server, in the private `groveminder-data` folder (never in Firestore, never sent back to the page; the field shows only its host). The fetch has the same checks as "Sync from Calendar": `https://` only, no private or internal addresses, at most 5 MB.
- **Privacy.** Anyone can ask the server for the list of busy days, the same way anyone can see which days the calendar offers. The list has dates only, never titles or times, but it does show which future days have something in that calendar. Use a calendar that holds only what should block bookings, or mark private events as free.
- This is separate from **Sync from Calendar** above it, which reads a calendar of the days you *are* available and copies them into the availability grid when you click it.

## Admin features

- **Settings** — email, Venmo, Cash App, Zelle, iCal sync URL, busy calendar (blocks busy days automatically, see setup step 11), email templates, auto-add to calendar
- **Emailed .ics recipient** — with the "email me an .ics" method, `cal-push.php` sends the booking to the address saved in Settings → Auto-add to calendar (or, if that is blank, the contact email), read from Firestore on the server; what the page posts is ignored. An `email` in the server calendar file (`groveminder-secrets/calendar.php`) overrides both. Save the address before confirming a booking.
- **Calendar time zone** — set `timezone` in `site-config.js` (an IANA name such as `"America/Chicago"`) and bookings added to your calendar are placed in that zone, whichever browser you confirm from. Empty, Google events use the admin browser's zone and the emailed or CalDAV `.ics` uses a floating time your calendar reads as its own. A name PHP does not know counts as empty.
- **Part-day events** — a confirmed booking for a morning or an afternoon (and no preferred time) goes into your calendar over that part's hours, 09:00-12:00 or 13:00-17:00, in the same time zone as above. Set `dayParts` in `site-config.js` (`{ am: ["08:00", "12:00"], pm: ["12:30", "17:30"] }`) to change them; a part that is missing, not two `HH:MM` times or ends before it starts keeps its default. A booking with a preferred time keeps its two-hour event.
- **Calendar push retry** — when adding a confirmed booking to your calendar fails, its card shows "Retry adding to calendar" until a try succeeds. The button needs a method set in Settings → Auto-add to Calendar; a retry sends no email.
- **Reminders** — a switch in Settings, "Email a reminder the day before" (off by default), with a line showing when the server timer last ran; it needs the cron line from step 10 of the setup. Confirmed bookings show "Reminder queued" when one was queued.
- **Calendar** — click-to-toggle availability, import from Google/Apple/Outlook (recurring events are expanded into their dates for the coming year, `EXDATE` exceptions removed; a rule it cannot read, such as hourly, keeps its first date and the result says how many were not expanded), and booking requests (with an optional "ask for a review" email once a job is done)
- **Services** — toggle on/off, edit icon, name, description, and an optional payment link (an `https://` Stripe, Square or PayPal link) that the "Booking confirmed" email adds as a "Pay online:" line for that service. The link is saved in the public `config/settings`, so use a link you are happy for anyone to see. A saved "Booking confirmed" template needs `{payLink}` added to its body by hand; the default template has it.
- **Booking link in the new-booking email** — set `siteUrl` in `site-config.js` (for example `"https://example.com/"`, `https://` only, never read from the request) and the "New booking request" email to you ends with "Review it: <siteUrl>admin.html#booking=<id>". The server adds the line only when `siteUrl` is valid and the page sent a real booking id; it is never put in the visitor's copy. A saved "New booking request" template needs `{bookingLink}` added to its body by hand; the default template has it.
- **Delete as spam** — pending and declined booking cards have a quiet "Delete as spam" button; it asks "Delete this request for good?" in the card (Escape cancels) and removes the request, with no email. Confirmed bookings are declined first.
- **Paging** — the booking lists and the pending testimonials load the newest 100 and show "Show older bookings" / "Show more submissions" when there may be more; each click adds 100 and a reload after Confirm keeps them. The CSV backup is not paged.
- **Intake questions** — each service can have up to five one-line questions ("Intake questions (optional)" under its payment link), each with a "Required" box. Picking that service on the booking form shows them; answers (up to 300 characters each) are saved with the booking, shown on its card under the notes, added to the "New booking request" email to you as "question: answer" lines, and exported in the bookings CSV's `answers` column. The visitor's own copy never includes them. The questions are saved in the public `config/settings`. A saved "New booking request" template needs `{answers}` added to its body by hand (after `{notes}`); the default template has it. Bookings with answers need the current `firestore.rules` published (see the v1.3.0 notes).
- **Repeat visits** — tick "Offer repeat visits" on a service and its booking form asks "How often?" (just once, every week, every two weeks, every month; the wording comes from the `repeatLabel`, `repeatOnce`, `repeatWeekly`, `repeatFortnightly` and `repeatMonthly` copy keys). The choice is saved with the booking, shown as a badge on its card ("Every week"), exported in the bookings CSV's `repeat` column and named in the emails as a "Repeats: every week" line (the visitor's copy too, since the wording is fixed). A confirmed repeat booking goes into your calendar as a repeating event (`RRULE`, by email `.ics`, CalDAV or Google). The series has no end: end it in your calendar when the arrangement stops. A monthly booking on the 29th, 30th or 31st skips months without that day, as calendars do. The day-before reminder goes out for the first visit only, and later visits are not checked against your availability. Saved "New booking request", "Booking request received" and "Booking confirmed" templates need `{repeat}` added by hand (after the date line); the defaults have it. Repeat bookings need the current `firestore.rules` published (see the v1.3.0 notes).
- **Part-of-day availability** — clicking a day in the availability calendar cycles it through closed, all day, morning and afternoon; a morning or afternoon day is drawn half filled on both calendars, with the part in its title. Picking a day on the booking form shows "Time of day": "Any time", "Morning" and "Afternoon" for an all-day day, only that part for a part-day. The choice is saved on the booking (left out for "Any time"), shown as a badge on its card, exported in the CSV and named in the emails by `{part}`. The wording comes from the `partAm`, `partPm` and `partAny` copy keys. A busy day from the busy calendar is still hidden whole.
- **Quotes** — a rate request from the public form is saved too, and shows on the Quotes tab (after Calendar). Give it a price, an optional note and how many days it is good for (1-90, 14 by default), then **Send quote**: the visitor gets the "Quote" email with the price and, when `siteUrl` is set, a link to see and accept it on the public page. A failed email leaves the quote open with "Mail not sent, try again"; **Resend** sends it again. Open quotes show "Expired" once past their date; accepted ones link to the booking. **Delete** removes a request or quote for good (for spam). The "Rate info request" email to you ends with "Answer it with a quote: <siteUrl>admin.html#quote=<id>", which opens the tab at that request; a saved "Rate info request" template needs `{requestLink}` added by hand, the default has it. Quotes need the current `firestore.rules` published (see the v1.3.0 notes); until then the tab says so and rate requests are emailed only, as before.
  The quote link (`#quote=<id>` on the public page) shows the service, price, note and the date it is good until. While the quote is open, the visitor picks one of the next 60 open days (busy days left out; on a morning or afternoon day that part goes on the booking) and presses **Accept quote**. That saves a pending booking with the quoted price, marks the quote accepted, and sends "Quote accepted" to you (with a link to the booking) and to the visitor. You confirm or decline the booking as usual; its card shows "Quoted <price>", and the bookings CSV has `price` and `quoteId` columns. An accepted quote's link says for which date; an expired or unknown one points at the rates form. The wording comes from the `quote*` copy keys.
- **Rates** — private reference rates (shown publicly only if you choose)
- **Testimonials** — approve or dismiss submitted ones, edit or remove approved ones
- **FAQ** — add, edit, delete questions and answers
- **Backup** — at the bottom of Settings, download bookings (every one, not just the newest 100), testimonials (approved and pending) and settings (hidden rates included) as CSV files for Excel, Numbers or Google Sheets. Calendar passwords and keys are never in them. Cells that start with `=`, `+`, `-` or `@` get a leading `'` so a spreadsheet never runs visitor text as a formula.
- **Appearance** — pick a colour theme (Grove, Coastal, Lavender, Slate, Terracotta); hidden when the site sets `themePicker: false`

## Language

`locale` in `site-config.js` is an optional BCP 47 tag such as `de-DE` or `fr-CA`. It sets the month and weekday names in both calendars (the public booking calendar and the admin's availability grid) and the short dates in the admin. Empty, missing or a tag the browser does not know means English, as before. Dates stored in Firestore and sent in emails stay in ISO form (`2026-03-05`).

Every visitor-facing sentence the scripts write is a key in the `copy` block (see `COPY_DEFAULTS` in `site-core.js` and the commented list in `site-config.js`): form checks, the send error, the "Sending..." button text, the service dropdown's first and last options, the calendar tooltip and the Zelle button. Text written directly in `index.html` is not a key; edit the page for that. The admin panel is English. Email wording is set by the templates in the admin.

## Privacy

A site that takes names and email addresses should say what it does with them. [`theme-template/privacy.html`](theme-template/privacy.html) is a privacy notice to fill in: a plain page with no scripts that loads nothing from elsewhere.

**Publishing it.** Copy it into the theme repo, replace every highlighted `[bracketed]` part and delete the paragraphs that do not apply (each says when it applies). Add `privacy.html` to `THEME_FILES` in the theme's deploy workflow, and set `privacyUrl: "privacy.html"` in `site-config.js`. The footer then shows a "Privacy" link (the wording is `copy.privacyLink`). `privacyUrl` takes a page name next to `index.html` or an `https://` address; anything else, or leaving it empty, shows no link.

**What the site keeps, and where.** This is what the template describes:

| What | Where | How long |
|---|---|---|
| Booking requests (name, email, phone, service, date, time, notes) | Firestore `bookings` | Until you delete them |
| Submitted reviews (name, role, stars, quote; the optional email is only mailed, never stored) | Firestore `testimonials`, then `config/settings` once approved | Until you delete them |
| Questions and rate requests | Your mailbox only | Your choice |
| A copy of every form, and every email sent | Your mailbox, and the host's mail logs | Your choice; the host's log policy |
| Queued reminders (step 10) | The private `groveminder-data` folder on the host | Until the day after the booking |
| Spam counters per internet address and per visitor email | `groveminder-data`, filed under a hash of the address | Only the last hour or day is counted |
| Confirmed bookings, when auto-add to calendar is on | Your calendar | Your choice |

**The visitor's browser.** The public page sets no cookie of its own and has no analytics. Three things still reach the visitor's browser or Google:
- Google Fonts: the fonts load from Google, which sees the visitor's internet address.
- Firebase: its code keeps a small record in IndexedDB (`firebase-heartbeat-database`) of the days it ran, and reports it to Google with its requests.
- Only with `appCheckSiteKey` set: reCAPTCHA v3, whose documentation says it sets a necessary cookie, `_GRECAPTCHA`, for its risk analysis, and App Check caches its token in IndexedDB (`firebase-app-check-database`). Google's reCAPTCHA terms require the site to tell visitors it uses reCAPTCHA; the template has that sentence.

**Cookie banner.** Under the UK and EU rules, storage that a service the visitor asked for strictly needs does not need consent. The site has no advertising or analytics cookies, and reCAPTCHA's cookie is there to keep spam out of the forms, so the recommendation is no consent banner, with all three items listed in the notice (the template does). The Firebase record is the least clear-cut of the three. If you or your clients want to be stricter, leave App Check off. This is guidance, not legal advice.

**Answering a data request.** Anyone can ask what you hold about them, ask for it to be corrected, or ask for it to be deleted. Under the UK and EU rules you have one month to answer, and it is free. Reply from the email address you use for the site, and only to the address the person used with you, so you do not hand someone's details to a stranger.
1. Find their details: in the admin panel, Calendar → booking requests; Testimonials, pending and approved; and your mailbox (search for their email address). Settings → Backup → **Download bookings** gives every booking ever made, which is quicker to search than the panel.
2. To give them a copy: send them their rows from that CSV and a list of the emails you hold, in a reply.
3. To delete:
   - Bookings: Firebase console → Firestore Database → `bookings`, open each of their documents and delete it. (Declining a booking in the panel keeps it.)
   - Pending reviews: Testimonials → **Dismiss**. Approved reviews: **Remove** it in Testimonials, then **Save Changes**.
   - Their emails in your mailbox, and the calendar entry if the booking was added to your calendar.
   - A queued reminder goes by itself the day after the booking; declining the booking first deletes it straight away.
   - Old CSV backups you downloaded: delete their rows there too, or the whole file.
4. Reply to say what you did, within the month, and note the date for your own records.

## Accessibility

The public page and the admin panel were checked against WCAG 2.2 level AA in all five theme presets (backlog B24, December 2026): text keeps 4.5:1 contrast (3:1 for large text, control parts and the focus ring), controls are at least 24 by 24 px or spaced as if they were, the login form can be filled by a password manager, and the floating hero emoji stops when the device asks for reduced motion. `tests/pages/a11y.test.mjs` recomputes the colour pairs from `THEMES` in `site-core.js`, so a new preset that falls short fails the tests.

**Your own colours.** A `colors` override in `site-config.js` is not covered by that check. Keep `accentLight` at 4.5:1 or more against `primary` (it is used for text on the dark sections), `primaryLight` at 4.5:1 against white and `bg`, and `primaryDark` at 4.5:1 against `accent`. Any contrast checker will do.

**Publishing a statement.** [`theme-template/accessibility.html`](theme-template/accessibility.html) is an accessibility statement to fill in, built like the privacy notice: no scripts, nothing loaded from elsewhere. Replace the highlighted `[bracketed]` parts, add `accessibility.html` to `THEME_FILES` and set `accessibilityUrl: "accessibility.html"`. The footer then shows an "Accessibility" link (the wording is `copy.accessibilityLink`); the same address rules as `privacyUrl` apply.

## Security and spam protection

- **Email can't be used as a relay.** The page only tells `mailer.php` which form was sent and what the visitor typed. The server picks the recipients: notifications go only to the contact email in Settings, and confirmations only to the visitor's own address, using the saved templates. Confirm/decline emails need a signed-in admin.
- **Rate limits.** Each visitor IP can trigger 5 form emails an hour, with a ceiling of 100 a day for the whole site.
- **Spam trap.** Each form has a hidden field that people never see but bots fill in, and submissions made within 3 seconds of loading the page are ignored. Both checks run in the browser, so a script posting straight to `mailer.php` skips them.
- **Database validation.** The Firestore rules reject malformed or oversized bookings and testimonials.
- **Admin-only endpoints.** `cal-push.php` and `ical-proxy.php` require the signed-in admin's Firebase token, which the server checks against the `admins` list. They only make HTTPS requests.
- **Escaping.** Everything visitors submit is escaped before it is shown, on both the public site and the admin panel.
- **The iCal address is private.** It is Google's secret address, which shows your whole calendar, so it lives in `private/calendar` and not in the public settings.
- **Hidden rates are private.** A rate with **Show rate publicly** unticked is saved to `private/rates`, so only the admin can read it.
- **Admins only.** The admin panel signs out any account that has no entry in `admins`.
- **Locked-down scripts.** The Firebase scripts carry Subresource Integrity hashes, and both pages set a Content-Security-Policy that allows only this site, Firebase, Google sign-in and reCAPTCHA, and Google Fonts. Inline scripts are allowed by hash (see Tests).
- **App Check (optional).** With `appCheckSiteKey` set in `site-config.js`, the pages run Firebase App Check with reCAPTCHA v3. Once it is enforced for Firestore, scripts that use the public API key directly are refused. The steps are in setup step 8, together with restricting the API key to the site's domains.

The latest review, with the open findings, is [docs/security-review-2026-11-06.md](docs/security-review-2026-11-06.md).

### Upgrading a live site

Do each release's steps in order, oldest first: a site on v1.0.0 does v1.1.0 and then v1.2.0.

#### v1.1.0

v1.1.0 moves the iCal address out of the public settings. Before it, anyone could read the address from `config/settings`, so it has to be reset. Do the steps in this order: if the new rules go live while the site still runs the old admin page, saving settings fails.

1. In this repo, merge the fix and tag the release. Pushing `master` also deploys the demo.

   ```powershell
   git checkout master
   ```

   ```powershell
   git merge security
   ```

   ```powershell
   git tag v1.1.0
   ```

   ```powershell
   git push origin master v1.1.0
   ```

2. In each theme repo (for example `F:\dev\holly-poppins`), pin the new release by its commit SHA (a tag can be moved, a SHA can't), pin the checkout action the same way, give the job read-only access, and push to deploy. First, still in this repo:

   ```powershell
   $sha = git rev-parse "v1.1.0^{commit}"
   ```

   ```powershell
   Set-Location F:\dev\holly-poppins
   ```

   ```powershell
   $f = "$PWD\.github\workflows\deploy.yml"; $t = Get-Content $f -Raw -Encoding UTF8; $t = $t -replace 'ref: v1\.0\.0', "ref: $sha" -replace 'actions/checkout@v5', 'actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09  # v5'; if ($t -notmatch '(?m)^permissions:') { $t = $t -replace '(?m)^jobs:', "permissions:`n  contents: read`n`njobs:" }; [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   git commit -am "Use GroveMinder v1.1.0"; if ($?) { git push }
   ```

3. Once the deploy has finished, open the site's admin panel and click **Save** once in Settings. That moves the iCal address into `private/calendar` and removes it from the public settings.
4. Publish the new [`firestore.rules`](firestore.rules): paste them into Firestore → Rules and click **Publish**, or run this from this repo (after `firebase login`), with the site's project id:

   ```powershell
   firebase deploy --only firestore:rules --project holly-poppins
   ```

5. Reset the secret address: in Google Calendar, open the calendar's **Settings and sharing → Integrate calendar → Secret address in iCal format** and click **Reset**. Paste the new address into the admin panel's iCal URL field and click **Save**. Anything else that used the old address (another calendar app, for example) needs the new one too.
6. Recommended: in Google Cloud console → APIs and Services → Credentials, restrict the site's browser API key to HTTP referrers for the site's domain (for example `https://hollypoppins.com/*`). Check that sign-ups are still off (setup step 1.5).

#### v1.2.0

v1.2.0 fixes the medium and low findings of the review:
- Visitor copies of emails no longer repeat anything a visitor typed.
- The mail sender's domain comes from your config, not from the request.
- The rate-limit counters move to a private folder.
- Rates marked not public are moved out of the public settings.
- Only admins can open the admin panel.
- Both pages get Subresource Integrity and a Content-Security-Policy.
- Firebase App Check is available as an option.
- The calendar endpoints refuse internal addresses and keep logins on their own host.

The Firestore rules don't change. Each theme has to set `mailDomain`, or its mail falls back to the server's own name.

1. In this repo, merge the fix and tag the release. Pushing `master` also deploys the demo.

   ```powershell
   git checkout master
   ```

   ```powershell
   git merge security
   ```

   ```powershell
   git tag v1.2.0
   ```

   ```powershell
   git push origin master v1.2.0
   ```

2. Still in this repo, note the release's commit SHA, then go to the theme repo (for example `F:\dev\holly-poppins`):

   ```powershell
   $sha = git rev-parse "v1.2.0^{commit}"
   ```

   ```powershell
   Set-Location F:\dev\holly-poppins
   ```

3. Set `mailDomain` to the domain the site's mail should come from, without `www.` (for example `hollypoppins.com`). This adds the line above `heroDesc` in `site-config.js`:

   ```powershell
   $f = "$PWD\site-config.js"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace '(?m)^([ \t]*)heroDesc:', ('$1mailDomain: "hollypoppins.com",' + "`r`n" + '$1heroDesc:'); [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   Select-String -Path site-config.js -Pattern 'mailDomain'
   ```

   If the file has no `heroDesc:` line, add `mailDomain: "hollypoppins.com",` by hand. A theme that leaves it empty sends its mail from the server's name (`SERVER_NAME`). That can be a hostname the host chose or, on a default virtual host, the one the visitor asked for.

   If `site-config.js` gives a service a rate with `public: false`, delete that rate from the file, because the file is public. Enter the rate in the admin panel instead.

4. Pin the new release by its commit SHA and push to deploy:

   ```powershell
   $f = "$PWD\.github\workflows\deploy.yml"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace 'ref: [0-9a-f]{40}', "ref: $sha"; [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   git commit -am "Use GroveMinder v1.2.0 and set mailDomain"; if ($?) { git push }
   ```

5. Once the deploy has finished, open the site's admin panel and click **Save** once. That copies every rate into `private/rates` and removes the hidden ones from the public settings. To check, open Firestore → Data in the Firebase console: in `config/settings`, the hidden services have no `rate`.
6. Then check these:
   - **A `groveminder-data` folder** appears next to the site's folder on the host (outside the web root) the first time someone submits a form.
     - It holds the rate-limit counters. Deploys neither upload nor delete it.
     - If the host won't let PHP create it, the counters go in a `data` folder inside the site instead, with an `.htaccess` that denies downloads.
     - Counters start from zero, so nothing carries over.
   - **Saved email templates** in the admin panel (the **Email Templates** section).
     - In the copy sent to a visitor, `{name}`, `{email}`, `{phone}`, `{time}`, `{notes}`, `{question}` and `{details}` are now empty.
     - `{service}` and `{date}` are filled only when the service is one of your saved services and the date is a real date.
     - Reword any saved visitor template that says "Hi {name},", so it reads "Hello,".
     - Your own notification emails and the confirm/decline emails are unchanged.
   - **Limits on visitor copies:** at most 2 a day to one address and 50 a day in all.
     - Past that, the visitor sees the usual thank-you and only your notification is sent.
     - Your notifications have their own quota of 100 a day, which visitor copies can't use up.
   - **A hard refresh** of the public site in any browser that had it open. A page loaded before the upgrade doesn't send the new bot-check fields, so the server answers "sent" and sends nothing.
7. Recommended, against booking and testimonial spam: turn on App Check.
   1. Create a reCAPTCHA v3 key at [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin/create) for the site's domain (for example `hollypoppins.com`). It gives a site key and a secret key.
   2. In the Firebase console → App Check → Apps, register the web app with reCAPTCHA and paste the **secret** key.
   3. In the theme repo's `site-config.js`, set `appCheckSiteKey` to the **site** key, then commit and push to deploy:

      ```powershell
      git commit -am "Turn on App Check"; if ($?) { git push }
      ```

   4. Wait a few days, then check App Check → APIs → Cloud Firestore. Nearly all requests should be verified.
      - Also check that a booking from the site still emails you.
      - Check that the admin's calendar sync and push still work. The PHP endpoints pass the page's App Check token on to Firestore.
   5. Click **Enforce** for Cloud Firestore. A visitor whose browser still has a page from before App Check was turned on gets errors until they reload it.

   The admin page's CSP allows the Firebase sign-in frame only from `*.firebaseapp.com` and `*.web.app`. A site whose `authDomain` is its own domain must add that domain to `frame-src` in `admin.html`.

#### v1.2.0: keep calendar logins on the server (optional)

Without this, the Google service-account key or the CalDAV password sits in Firestore (`private/calendar`) and the admin page sends it to `cal-push.php` on every booking. With it, they live in a PHP file outside the web folder, and the browser never holds them. If you only use the "email me an .ics" method, you have nothing to move.

v1.2.0 also makes `ical-proxy.php` refuse private and internal addresses and feeds over 5 MB, and makes `cal-push.php` send the CalDAV password only to the CalDAV host you set (or a host under its domain, such as `p42-caldav.icloud.com`). These need no steps from you.

If your CalDAV server is on a subdomain your web host gives each customer (`you.provider.example`), other customers' hosts share that domain. Tick **Send my password only to this exact host** under Settings → Auto-add to Calendar, or set `'caldavExactHost' => true` in the server calendar file, and the password goes to the exact host of the CalDAV address only. Either one turns it on; neither can turn the other off. Leave it off for iCloud, which moves between hosts under `icloud.com`.

1. Copy [`groveminder-secrets/calendar.php.example`](groveminder-secrets/calendar.php.example) to `calendar.php` and fill in what your method needs (`googleJson`, or `caldavUser`, `caldavPass` and `caldavUrl`). `caldavUrl` is required whenever `caldavPass` is set: without it `cal-push.php` refuses CalDAV requests, so the password can never be sent to an address chosen in the browser:

   ```powershell
   Copy-Item groveminder-secrets\calendar.php.example $HOME\calendar.php
   ```

   ```powershell
   notepad $HOME\calendar.php
   ```

   Save it as UTF-8 without a BOM. For Google, paste the whole service-account JSON between the quotes of `googleJson`, writing any `'` as `\'`.

2. Upload it by SFTP to a `groveminder-secrets` folder **next to** the site's web folder, not inside it. If the site is in `/home/you/public_html`, the file goes to `/home/you/groveminder-secrets/calendar.php`. Use your host's SFTP host name and login:

   ```powershell
   "mkdir groveminder-secrets`nput $HOME\calendar.php groveminder-secrets/calendar.php`nchmod 600 groveminder-secrets/calendar.php" | sftp you@sftp.example.com
   ```

   If the site is installed in a subfolder of another site (for example `public_html/groveminder`), `groveminder-data` and `groveminder-secrets` land inside the parent site's web root, so keep the `.htaccess` files in them (`hp-lib.php` writes one into `groveminder-data`; add one with `Require all denied` to `groveminder-secrets`).

3. Delete your local copy:

   ```powershell
   Remove-Item $HOME\calendar.php
   ```

4. Open the site's admin panel → Settings → Auto-add to Calendar. Press **Find my calendars** (CalDAV) or add a test booking to check that the push works. The file wins as soon as it exists: whatever is in the login fields is ignored.
5. Clear the logins from Settings (the Google JSON box, or the CalDAV username and password), keep the method selected, and click **Save**. This removes them from Firestore.
6. If the key or password has ever sat in Firestore, rotate it: create a new Google service-account key (and delete the old one in Google Cloud console → IAM → Service Accounts → Keys), or make a new app-specific password at appleid.apple.com, and put the new value in `calendar.php`.

`tools/deploy.sh` never uploads this file, so deploys neither add nor overwrite it.

#### v1.3.0

v1.3.0 is the overhaul release: about 40 bug fixes across both pages and the PHP endpoints, 16 security fixes in `mailer.php`, `hp-lib.php`, `cal-push.php` and `ical-proxy.php`, a keyboard star picker on the reference form, contrast, focus and mobile layout fixes, and the test suites.

Nothing to change in the theme: no new `site-config.js` key is required. A few things outside the pin:

- The Firestore rules accept an optional `answers` field on a booking (the intake questions, B29). Publish the new rules (step 3), or a booking whose service has questions that the visitor answered is refused. Bookings without answers work either way.
- A saved "New booking request" template needs `{answers}` added to its body by hand, after `{notes}`; the default template has it. Without it the intake answers are not in the email to you (they still show on the booking card).
- The Firestore rules accept an optional `repeat` field on a booking (`weekly`, `fortnightly` or `monthly`, B31). Only a site that ticks "Offer repeat visits" on a service needs the new rules published; a site that does not never sends the field.
- Saved "New booking request", "Booking request received" and "Booking confirmed" templates need `{repeat}` added by hand, after the date line; the default templates have it. Without it the emails do not say how often (the booking card still does).
- The Firestore rules accept an optional `part` field on a booking (`am` or `pm`, B32c). Publish the new rules before marking any day as morning or afternoon only; until then a visitor who picks a part cannot send the booking. A site that keeps every day whole never sends the field.
- Saved "New booking request", "Booking request received" and "Booking confirmed" templates need `{part}` added by hand, after `{repeat}`; the default templates have it. Without it the emails do not say morning or afternoon (the booking card still does).
- A public page older than this release shows a morning or afternoon day as open all day.
- The Firestore rules add a `quotes` collection (B33): a visitor may save a rate request, anyone holding a quote's id may read that one quote, and only the admin may list, price or delete them. Publish the new rules before using the Quotes tab; until then rate requests are emailed only, as before.
- A saved "Rate info request" template needs `{requestLink}` added by hand, at the end; the default template has it. The new "Quote" email falls back to its default until you edit it.
- Accepting a quote (B33c) is checked by the rules too: the booking and the quote's accept update must be written together, the quote must be open and unexpired, and the booking must carry the quote's name, email, service and price. Publish the current rules again if you published them for B33b only; until then a visitor's **Accept quote** fails and says so.
- The two new emails, "Quote accepted" (to you) and "Quote accepted (visitor)", fall back to their defaults until you edit them.

1. In this repo, note the release's commit SHA, then go to the theme repo (for example `F:\dev\holly-poppins`):

   ```powershell
   $sha = git rev-parse "v1.3.0^{commit}"
   ```

   ```powershell
   Set-Location F:\dev\holly-poppins
   ```

2. Pin the new release by its commit SHA and push to deploy:

   ```powershell
   $f = "$PWD\.github\workflows\deploy.yml"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace 'ref: [0-9a-f]{40}[^\r\n]*', "ref: $sha  # v1.3.0"; [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   Select-String -Path .github\workflows\deploy.yml -Pattern 'ref:'
   ```

   ```powershell
   git commit -am "Use GroveMinder v1.3.0"; if ($?) { git push }
   ```

3. Publish the new [`firestore.rules`](firestore.rules): paste them into Firestore → Rules and click **Publish**, or run this from this repo (after `firebase login`), with the site's project id:

   ```powershell
   firebase deploy --only firestore:rules --project holly-poppins
   ```

4. Once the deploy has finished, do a hard refresh of the public site and the admin panel, then send a test booking and confirm it from the admin panel, so you see both emails arrive (and the calendar push, if you use one).
5. If the site has not done them yet, do the two console steps in [setup step 8](#8-lock-down-the-live-project-console-only): restrict the API key and enforce App Check.

## Tests

The tests run only on this machine. The rules tests use the Firestore emulator with a `demo-` project, and the PHP checks use `php -S`, with Firestore pointed at a closed local port and mail sent to a local SMTP sink. Nothing reaches a live project or site.

Rules tests need Node, Java (Android Studio's bundled one works) and the Firebase CLI (`npm install -g firebase-tools`):

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
```

```powershell
Set-Location tests; npm install; if ($?) { npm run test:rules }; Set-Location ..
```

PHP checks need PHP, Python, curl and Git Bash. Run them from the repo root:

```powershell
bash tests/php/run.sh
```

The Content-Security-Policy on both pages lists a sha256 hash for each inline script block, so editing one breaks the page until the hashes are updated. After changing an inline script, update them, then check:

```powershell
node tools/csp-hashes.mjs
```

```powershell
Set-Location tests; npm run test:csp; Set-Location ..
```

The page tests load `index.html` and `admin.html` in jsdom (demo mode, so no Firebase and no network) and drive them the way a visitor or the operator would. They need only Node:

```powershell
Set-Location tests; npm run test:pages; Set-Location ..
```

To see which page functions no test reaches:

```powershell
Set-Location tests; npm run coverage:pages; Set-Location ..
```

`tests/mutations.json` lists small breakages of the code, each of which some test must catch. `npm run test:mutations` applies them one at a time (page ones to a scratch copy, rules and PHP ones in place, always restored) and fails if a test suite still passes. It takes a while, and it needs everything the other suites need:

```powershell
Set-Location tests; npm run test:mutations; Set-Location ..
```

If port 8099 or 2525 is taken on your machine, set `$env:PHP_TEST_PORT` and `$env:SMTP_PORT` before the PHP checks.
