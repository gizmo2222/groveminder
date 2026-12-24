# GroveMinder — Availability & Booking Site

A personal booking and availability site with a Firebase-backed admin panel. It is a reusable product: `site-config.js` holds everything specific to one site. A real site is a small "theme" repo (that file plus its images) that the deploy lays over this repo. See [Making a theme](#4-making-a-theme).

## Stack

- Static HTML/CSS/JS with no build step
- Firebase Firestore for settings, bookings and testimonial submissions
- Firebase Auth (email/password) for admin login
- PHP endpoints for email, calendar push and iCal sync
- GitHub Actions SFTP deploy with an SSH key

## Demo

**Live demo: [metacrystal.com/groveminder](https://metacrystal.com/groveminder/)**. "Wren's Garden Care" is a fictional business. The demo has a working admin panel at [`admin.html`](https://metacrystal.com/groveminder/admin.html). You do not need a login.

The demo has no backend:

- `site-config.demo.js` is the demo's settings (fictional business, sample services, FAQ and testimonials) with `demo: true`. The deploy uploads it **as `site-config.js`**.
- Both pages load `demo-firebase.js`. It does nothing unless `demo: true`. In demo mode it stands in for Firebase:
  - It seeds sample bookings, availability and a pending testimonial into the visitor's own browser (`localStorage`, keys that start `groveminder-demo:`).
  - It signs the visitor straight into the admin panel.
  - It shows a note. It does not send emails or calendar updates.
- A bar at the top says that it is a demo and offers **Reset demo**, which restores the sample data.
- The deploy does not deploy the PHP endpoints with the demo (it removes them from the server), so the public demo cannot send email.

Everything a visitor changes (bookings, settings, theme, testimonials) stays in the visitor's browser and affects nobody else.

To run the demo locally, run this command. It needs Python. It serves a temporary copy on `http://localhost:8080/`:

```powershell
.\tools\preview.ps1
```

**A real site** is a theme repo with its own `site-config.js`, deployed with the PHP endpoints. See [Making a theme](#4-making-a-theme). `demo-firebase.js` ships with it too, but it stays inactive.

## Setting up a new site

When you have a theme folder, `tools\setup.ps1` checks it against steps 1-8 below. It prints `[ok]`, `[todo]` (with the step to follow), `[skip]` or `[manual]` for each step. It changes nothing. Add `-DeployRules` to also publish `firestore.rules` with the Firebase CLI (step 3). Add `-WhatIf` to see that without running it.

```powershell
.\tools\setup.ps1 -Theme ..\my-site
```

### 1. Create a Firebase project

1. Go to [console.firebase.google.com](https://console.firebase.google.com). Create a project.
2. Add a **Web app**. Copy the config object.
3. Enable **Firestore** (start in production mode)
4. Enable **Authentication → Email/Password**
5. **Turn off public sign-ups:** Authentication → Settings → User actions → uncheck **Enable create (sign-up)**. Otherwise, anyone can create an account with the site's public API key.
6. Create the admin user under Authentication → Users. Copy the **User UID** of that user.
7. Add your domain to **Authentication → Settings → Authorized domains**

### 2. Make that user an admin

In Firestore → Data, create a collection named `admins`. Add one document whose **document ID is the admin's User UID**. The fields do not matter. Add one, for example `name` = your name.

Only users listed here can use the admin panel, read bookings or calendar credentials, or call the admin-only PHP endpoints. A user who is only signed in cannot do these things.

### 3. Publish the Firestore security rules

Copy the contents of [`firestore.rules`](firestore.rules) into Firestore → Rules and click **Publish** (or run `firebase deploy --only firestore:rules`). Do step 2 first. If you do not, the admin panel locks you out.

The rules:

- let anyone read the public `config` settings. Nothing secret goes there. The rules refuse an `icalUrl` in `config`
- let visitors **create** bookings and testimonials, but only well-formed ones with sensible lengths, a valid email and status `pending` / `approved: false`
- keep `bookings`, `testimonials`, `private` (the iCal address and calendar credentials) and config writes admin-only

### 4. Making a theme

A site lives in its own small repo, a **theme**. It holds only what is specific to that site. The pages, `site-core.js` and the PHP stay here. The deploy fetches them at a pinned version every time, so a theme never carries a copy of the product.

| In the theme repo | What it is |
|---|---|
| `site-config.js` | A copy of this repo's `site-config.js`, filled in (below) |
| Images, e.g. `logo.png` | Optional. The deploy uploads the `heroImage` named in `site-config.js` automatically. List any other image in `THEME_FILES` in the workflow |
| `privacy.html` | Optional. The privacy notice, from [`theme-template/privacy.html`](theme-template/privacy.html). List it in `THEME_FILES` and set `privacyUrl` (see [Privacy](#privacy)) |
| `accessibility.html` | Optional. The accessibility statement, from [`theme-template/accessibility.html`](theme-template/accessibility.html). List it in `THEME_FILES` and set `accessibilityUrl` (see [Accessibility](#accessibility)) |
| `.github/workflows/deploy.yml` | A copy of [`theme-template/deploy.yml`](theme-template/deploy.yml) with the three values marked `CHANGE` set |
| `.github/known_hosts` | Your server's SSH host keys (below) |

The deploy refuses a theme file that would run on the server or hold its secrets: any name matching `*.php`, `*.php.*`, `cron.*` or `sms.*`. Those files are made by hand on the host, outside the web root.

With this repo and the new one side by side (here `my-site`, hosted at `example.com`), run these commands:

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

You can also switch themes at runtime from the admin panel. Firestore saves that choice, and it overrides the default in the file. The `colors` overrides stay on top of whichever theme is active. With `themePicker: false`, the theme in this file always wins and the admin's Appearance section is hidden.

The PHP endpoints also read `projectId` and `siteName` from this file, so you do not need to configure anything on the server. Keep those two values in double quotes.

A theme only adds files. The deploy refuses a theme file with the same name as a product file. So the pages and PHP on a site are always exactly those of this repo at the pinned version.

**Preview** the theme over this product before you push (run it from the folder of this repo. It needs Python). The preview does not run PHP, so it sends no emails. But the pages do talk to the theme's real Firebase project:

```powershell
.\tools\preview.ps1 -Theme ..\my-site
```

**Upgrading** a site to a newer GroveMinder: change `ref` in the theme's `deploy.yml` to the commit SHA of the new release. Push the theme. Use the SHA, not the tag name, because a tag can move and a SHA cannot. To find the SHA, run `git rev-parse vX.Y.Z^{commit}` in a clone of this repo.

Until you approve the first testimonial, the Testimonials section shows a short note, "kind words … will be shared here soon". This note holds the space and does not invent reviews.

### 5. Deploy key (SSH)

The deploy signs in to the server with an SSH key, not a password.

1. Create a key pair for this site only (no passphrase, because GitHub Actions uses it unattended):
   ```sh
   ssh-keygen -t ed25519 -N "" -C "groveminder-deploy (GitHub Actions)" -f ~/.ssh/groveminder_deploy
   ```
2. Install the **public** key on the server for the SFTP user. The command asks for the password of that user once. The user needs shell access. Or use the panel of your host to add the key:
   ```sh
   cat ~/.ssh/groveminder_deploy.pub | ssh USER@metacrystal.com "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ```
3. Add the **private** key as a GitHub secret. Run this command in the folder of the theme repo. The secret then goes to that repo:
   ```sh
   gh secret set SSH_PRIVATE_KEY < ~/.ssh/groveminder_deploy
   ```
   In Windows PowerShell, which has no `<` redirect, run it through cmd instead:
   ```powershell
   cmd /c "gh secret set SSH_PRIVATE_KEY < %USERPROFILE%\.ssh\groveminder_deploy"
   ```
4. Push (or use **Run workflow** on the Actions tab). When the key works, the deploy log says "Deploy key: accepted by the server". Then delete the `SFTP_PASSWORD` secret.

The `.github/known_hosts` file in the repo pins the server's host keys (the file of this repo is [here](.github/known_hosts)). So the deploy refuses to upload anywhere else. If your host changes its keys, refresh that file with `ssh-keyscan` as in step 4.

### 6. GitHub secrets

Set these on the theme repo:

| Secret | Value |
|---|---|
| `SFTP_USER` | Your hosting (SFTP) username |
| `SSH_PRIVATE_KEY` | The deploy key from step 5 |
| `SFTP_PASSWORD` | Optional. The deploy uses it only if the server refuses the key. Delete it when the key works |

`DEPLOY_HOST` and `DEPLOY_DEST` in the theme's `deploy.yml` set where the site goes. All requests use relative paths, so the site works from a subfolder.

### 7. Push to deploy

In the theme repo:

```powershell
git push
```

GitHub Actions checks out the theme and GroveMinder at the pinned version. Then [`tools/deploy.sh`](tools/deploy.sh) uploads the product's pages and PHP, the theme's `site-config.js` and its images. The admin panel is at `admin.html` in the same folder.

**Note:** a push of *this* repo publishes the **demo** to `metacrystal.com/groveminder/` (see [Demo](#demo)) through the same script in demo mode. It does not change any site built on it. A site moves to a newer version only when you change the pinned `ref` of its theme.

### 8. Lock down the live project (console only)

The code cannot do these two steps. They are settings in the Firebase and Google Cloud consoles. Without them, anyone can use the site's public API key from their own script (security review M3 and L11).

1. **Restrict the web API key to your site.** Open the **Browser key** that Firebase created for the project. It is in Google Cloud console → APIs and Services → Credentials. Its value is `apiKey` in `site-config.js`.
   - Under **Application restrictions**, choose **Websites** and add the site's address with `/*`, for example `https://hollypoppins.com/*` and `https://www.hollypoppins.com/*`.
   - Also add the sign-in domain, `https://<project-id>.firebaseapp.com/*` (the `authDomain` in `site-config.js`). If you do not, the admin login stops working.
   - If you preview the theme against the live project (`.\tools\preview.ps1 -Theme ..\my-site`), add `http://localhost:8080/*` too. Or leave it out and preview only the demo.
   - Click **Save** and wait five minutes. Then check that the public site loads its calendar and the admin panel signs in.
   - Make sure that public sign-ups are still off (step 1.5).
2. **Turn on App Check and enforce it for Firestore.** Then scripts that skip the page cannot bulk-write bookings and testimonials.
   1. Create a reCAPTCHA v3 key at [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin/create) for the site's domain. It gives a site key and a secret key.
   2. In the Firebase console → App Check → Apps, register the web app with reCAPTCHA. Paste the **secret** key.
   3. In the theme's `site-config.js` repo, set `appCheckSiteKey` to the **site** key. Then commit and push to deploy:

      ```powershell
      git commit -am "Turn on App Check"; if ($?) { git push }
      ```

   4. Wait a few days, then open App Check → APIs → Cloud Firestore. Nearly all requests should show as verified. Make sure that a booking from the site still emails you. Make sure that the admin's calendar sync and push still work.
   5. Click **Enforce** for Cloud Firestore. A visitor who has a page from before App Check gets errors until the visitor reloads it.

   A site whose `authDomain` is its own domain must also add that domain to `frame-src` in `admin.html`'s CSP (see the v1.2.0 notes).

### 9. Search and Google Business Profile (optional)

The public page describes the site to search engines as a schema.org `LocalBusiness`. This is a JSON-LD block built from `siteName`, `heroDesc`, `heroImage`, the saved contact email and the active services. To add more to a search result, set `business` in `site-config.js` (`type`, `url`, `areaServed`, `telephone`, `address`, `priceRange`). Set `business: false` to leave the block out. After the deploy, check it with the [Rich Results Test](https://search.google.com/test/rich-results) of Google.

If the business has a [Google Business Profile](https://business.google.com/), point its booking button at the site's booking section. Tag the address so that analytics can tell the visits apart:

1. In the profile, open **Edit profile** → **Contact** → **Appointment links** (or **Bookings**, depending on the business type).
2. Add the site's address with `#book` on the end and UTM tags before it, for example:

   ```text
   https://example.com/?utm_source=google&utm_medium=organic&utm_campaign=gbp_booking#book
   ```

3. Save. Then open the profile in a private window and make sure that the button lands on the calendar.

To ask clients for a Google review after a job:

1. In the profile, open **Ask for reviews** and copy the link that it shows (it starts `https://g.page/r/`).
2. Paste it as `googleReviewUrl` in `site-config.js` and push the theme.
3. In the admin panel, each confirmed booking with an email now has a **Job done — ask for a review** button. The button sends the "Review request" email. You can edit the email under Settings → Email templates (`{reviewUrl}` is the link). Then the button shows "Review requested", so a client is asked once. Every client gets the same button, because Google does not allow you to ask only the happy clients.

The server sends only the link from `site-config.js`, and only an `https://` address of at most 500 characters with no spaces.

### 10. Day-before reminders (optional)

The site can email a visitor the day before a confirmed booking. That needs a timer on the server: a cron job that calls `mailer.php` once an hour. Sites that skip this step see no change, because the switch is off by default.

1. **Add the cron line.** In cPanel, open **Cron Jobs**. Choose **Once Per Hour** (`0 * * * *`). Enter the command below, with the path to the web folder of your site:

   ```text
   php /home/you/public_html/mailer.php cron
   ```

2. **Only if the host's cron can call a URL but not run a command**, use the URL form. Send a POST to `https://your-site/mailer.php` with the body `{"form":"cron"}` and the header `X-Cron-Key` set to a key. Never put the key in the URL. The key lives on the server only:
   1. Make a key in PowerShell:

      ```powershell
      [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
      ```

   2. Copy `groveminder-secrets/cron.php.example` to `cron.php`. Paste the key as `'key'`. Upload it by SFTP to the `groveminder-secrets` folder next to the web folder, beside `calendar.php`. For a site in `/home/you/public_html`, that is `/home/you/groveminder-secrets/cron.php`. `tools/deploy.sh` never uploads it.

   If that file is missing, or the key has fewer than 32 characters, `mailer.php` answers 404 to the URL form. It accepts at most 12 runs an hour.

3. **Turn the switch on.** In the admin panel, open **Settings** → **Reminders**. Turn on **Email a reminder the day before**. Save.

   From then on, a confirmed booking with an email address and a date after today queues a reminder. Its card shows "Reminder queued". If you decline the booking, the server drops the reminder. The "Day-before reminder" email under Settings → Email templates sets the wording.

4. **Check the status line** under the switch. It shows the timer's last run:
   - "Last run: 20 minutes ago." The timer works. With an hourly cron line, it should never say more than approximately an hour.
   - "The timer has not run yet: see the README, Day-before reminders." No run has reached `mailer.php`. Check the cron line and its path (or the key, for the URL form).
   - "Couldn't check the reminder timer." The page could not ask the server (offline, or the sign-in expired). Reload the page.

Each run sends the reminders for tomorrow's bookings, but only after 09:00 in the site's `timezone` (from `site-config.js`). If `timezone` is empty, the server uses its own zone. A run sends at most 50 reminders. The server tries again on the next run for a message that it could not send, three tries in all. The server sends nothing for a booking made for the same day.

**If the timer does not run**, no reminders go out and nothing else breaks. Bookings, emails and the admin panel work as before, and the status line says when the last run was. Queued reminders wait until their booking date passes. Then the next run that does happen deletes them unsent.

**Privacy.** Each queued reminder keeps the email address, name, service and booking date of the visitor (inside the rendered message). It keeps them in a file in the private `groveminder-data` folder next to the web folder, the same folder as the rate limits. Only on a host where PHP cannot write that folder, the reminder goes into a `data` folder inside the site. Nothing of it goes to Firestore. It stays there until the day after the booking, when the next run deletes it.


| File | Purpose |
|---|---|
| `site-config.js` | Everything specific to one site. Data only. A theme repo supplies its own |
| `site-core.js` | Product logic shared by both pages: theme presets, favicon, default wording |
| `index.html` | Public site |
| `admin.html` | Password-protected admin panel |
| `mailer.php` | Sends the emails for form submissions, built from the saved templates |
| `cal-push.php` | Adds confirmed bookings to a calendar: email (.ics), Google Calendar, Apple iCloud/CalDAV. Admin only |
| `ical-proxy.php` | Fetches an iCal feed for "Sync from Calendar" (works around CORS). Admin only |
| `hp-lib.php` | Shared PHP helpers: admin check, rate limits, Firestore reads |
| `site-config.demo.js` | The demo's settings (`demo: true`). The deploy of this repo uploads it as `site-config.js` |
| `demo-firebase.js` | Offline Firebase stand-in, active only in demo mode |
| `email-templates.json` | Default email templates, shared by `mailer.php` and the admin editor |
| `firestore.rules` | Firestore security rules (publish them in the Firebase console. The deploy does not upload them to the server) |
| `tools/deploy.sh` | The SFTP upload, used by this repo's demo deploy and by every theme's deploy |
| `tools/preview.ps1` | Local preview of the demo, or of a theme laid over this product |
| `theme-template/deploy.yml` | Deploy workflow to copy into a theme repo |
| `theme-template/privacy.html` | Privacy notice to fill in and upload with a theme (see [Privacy](#privacy)) |
| `theme-template/accessibility.html` | Accessibility statement to fill in and upload with a theme (see [Accessibility](#accessibility)) |
| `.github/workflows/deploy.yml` | Deploys the demo on push to `master` |
| `.github/known_hosts` | Pinned SSH host keys for the demo's server |

### 11. Text reminders (optional)

The site can also text a visitor the day before a confirmed booking, through your own Twilio account. It uses the same hourly cron line from step 10. Two things must be in place, and both are off by default: the provider file on the server, and the switch in Settings. Without both, the booking form shows no text option and the server queues no text.

1. **Get a Twilio account and a number.** Sign up at twilio.com, buy a number that can send SMS, and note the **Account SID** (starts `AC`) and the **Auth token** from the console. In the US, Twilio delivers texts from a local number only after A2P 10DLC registration (or toll-free verification for a toll-free number). Do that in the Twilio console first.
2. **Make the provider file.** Copy `groveminder-secrets/sms.php.example` to `sms.php`. Fill in `accountSid`, `authToken` and `from` (your Twilio number as `+15550001111`, or a Messaging Service id that starts `MG`). `countryCode` lets a visitor type a ten-digit number without the `+1`. Upload the file by SFTP to the `groveminder-secrets` folder next to the web folder, beside `cron.php`: for a site in `/home/you/public_html`, that is `/home/you/groveminder-secrets/sms.php`. `tools/deploy.sh` never uploads it. To stop all texts at once, delete the file.
3. **Turn the switch on.** In the admin panel, open **Settings** → **Reminders**. Turn on **Text a reminder the day before, to visitors who ask for one**. Save. The booking form then shows "Text me a reminder the day before" under the phone field. A visitor who ticks it must give a phone number.
4. **Check the status line** under the switch:
   - "Provider file found. Last run: 0 sent, 0 failed, 0 waiting." The server can read the file.
   - "Needs the provider file: see the README, Text reminders." The file is missing, or a value in it is not valid (for example an `accountSid` that is not `AC` and 32 hex characters).

When you confirm a booking that asked for a text, the server queues the text with the reminder email. The card shows "Text queued". The timer sends it the day before, from 09:00, with the same three tries and the same 50-a-run limit (emails and texts together). If you decline the booking, the server drops the text. The "Day-before text" entry under Settings → Email templates sets the wording: one line, at most 320 characters (two text segments). Keep "Reply STOP to opt out" in it.

- **Cost.** Twilio charges for each text (more for a text over 160 characters) and a monthly fee for the number. See Twilio's pricing page for your country.
- **STOP.** Twilio handles STOP, HELP and START replies itself. After a visitor replies STOP, Twilio refuses texts to that number, and the run counts them as failed.
- **Privacy.** The phone number and the rendered text wait in the private `groveminder-data` folder, in the same queue entry as the reminder email. The next run after the booking date deletes them. Twilio receives the number and the text, and keeps its own records. Firestore keeps only the flags `smsOptIn: true` and `smsQueued: true` on the booking. Keep the text reminder lines in your privacy notice (see [Privacy](#privacy)).

### 12. Busy calendar (optional)

The same hourly cron line from step 10 can also keep the booking calendar clear of the days you are busy. Give the admin panel the secret iCal address of your own calendar (Settings → **Block busy dates automatically**, then **Save busy calendar**). The server fetches it at once and then on every timer run. The public calendar stops offering any day that has an event in it. Your available dates in Firestore do not change. Remove the address (**Remove**) and the site offers those days again.

- An event marked "show as free" (`TRANSP:TRANSPARENT`) or cancelled blocks nothing. A timed event blocks its whole day. The server expands recurring events for the coming year, as in the manual import.
- The status line under the field shows how many busy days the server found, from which host, and when it last read the feed. If the last read failed, the status line shows the error. A failed read keeps the last good list.
- The server keeps the address only in the private `groveminder-data` folder (never in Firestore, never sent back to the page). The field shows only the host. The fetch has the same checks as "Sync from Calendar": `https://` only, no private or internal addresses, at most 5 MB.
- **Privacy.** Anyone can ask the server for the list of busy days, in the same way that anyone can see which days the calendar offers. The list has dates only, never titles or times. But it does show which future days have something in that calendar. Use a calendar that holds only what should block bookings, or mark private events as free.
- This is separate from **Sync from Calendar** above it. **Sync from Calendar** reads a calendar of the days you *are* available and copies them into the availability grid when you click it.

## Admin features

- **Settings**: email, Venmo, Cash App, Zelle, iCal sync URL, busy calendar (blocks busy days automatically, see setup step 12), email templates, auto-add to calendar
- **Emailed .ics recipient**: with the "email me an .ics" method, `cal-push.php` sends the booking to the address saved in Settings → Auto-add to calendar. If that address is blank, it sends the booking to the contact email. The server reads the address from Firestore and ignores what the page posts. An `email` in the server calendar file (`groveminder-secrets/calendar.php`) overrides both. Save the address before you confirm a booking.
- **Calendar time zone**: set `timezone` in `site-config.js` (an IANA name such as `"America/Chicago"`). Bookings that you add to your calendar then use that zone, whichever browser you confirm from. If `timezone` is empty, Google events use the zone of the admin browser. The emailed or CalDAV `.ics` uses a floating time, which your calendar reads as its own zone. A name that PHP does not know counts as empty.
- **Part-day events**: a confirmed booking for a morning or an afternoon (and no preferred time) goes into your calendar. The event covers the hours of that part, 09:00-12:00 or 13:00-17:00, in the same time zone as above. To change the hours, set `dayParts` in `site-config.js` (`{ am: ["08:00", "12:00"], pm: ["12:30", "17:30"] }`). A part keeps its default if it is missing, is not two `HH:MM` times, or ends before it starts. A booking with a preferred time keeps its two-hour event.
- **Calendar push retry**: if adding a confirmed booking to your calendar fails, its card shows "Retry adding to calendar" until a try succeeds. The button needs a method set in Settings → Auto-add to Calendar. A retry sends no email.
- **Reminders**: a switch in Settings, "Email a reminder the day before" (off by default), with a line that shows when the server timer last ran. It needs the cron line from step 10 of the setup. Confirmed bookings show "Reminder queued" when the server queued a reminder.
- **Text reminders**: a second switch in Settings → Reminders, "Text a reminder the day before, to visitors who ask for one" (off by default), with a line that says whether the server has the provider file. It needs setup step 11. A booking card shows "Text reminder" when the visitor asked for a text, and "Text queued" after the confirm queued it. The CSV backup has an `smsOptIn` column after `phone`.
- **Calendar**: click-to-toggle availability, import from Google/Apple/Outlook, and booking requests (with an optional "ask for a review" email when a job is done). The import expands recurring events into their dates for the coming year and removes `EXDATE` exceptions. If the import cannot read a rule, such as hourly, it keeps the first date. The result says how many events it did not expand.
- **Services**: toggle on/off, edit icon, name, description, and an optional payment link (an `https://` Stripe, Square or PayPal link). The "Booking confirmed" email adds the link as a "Pay online:" line for that service. The link is saved in the public `config/settings`, so use a link that you are happy for anyone to see. A saved "Booking confirmed" template needs `{payLink}` in its body. Add it by hand. The default template has it.
- **Booking link in the new-booking email**: set `siteUrl` in `site-config.js` (for example `"https://example.com/"`, `https://` only, never read from the request). The "New booking request" email to you then ends with "Review it: <siteUrl>admin.html#booking=<id>". The server adds the line only if `siteUrl` is valid and the page sent a real booking id. The server never puts the line in the visitor's copy. A saved "New booking request" template needs `{bookingLink}` in its body. Add it by hand. The default template has it.
- **Delete as spam**: pending and declined booking cards have a quiet "Delete as spam" button. It asks "Delete this request for good?" in the card (Escape cancels) and removes the request, with no email. Confirmed cards do not have the button, so you must decline a confirmed booking before you can delete it.
- **Paging**: the booking lists and the pending testimonials load the newest 100. They show "Show older bookings" / "Show more submissions" when there can be more. Each click adds 100. A reload after Confirm keeps the added items. The CSV backup is not paged.
- **Intake questions**: each service can have up to five one-line questions ("Intake questions (optional)" under its payment link), each with a "Required" box.
  - When a visitor picks that service on the booking form, the form shows the questions.
  - The site saves the answers (up to 300 characters each) with the booking and shows them on its card under the notes.
  - The site adds the answers to the "New booking request" email to you as "question: answer" lines. The bookings CSV exports them in the `answers` column. The visitor's copy never includes them.
  - The questions are saved in the public `config/settings`.
  - A saved "New booking request" template needs `{answers}` in its body. Add it by hand (after `{notes}`). The default template has it.
  - Bookings with answers need the current `firestore.rules` published (see the v1.4.0 notes).
- **Repeat visits**: tick "Offer repeat visits" on a service. Its booking form then asks "How often?" (once only, every week, every two weeks, every month). The `repeatLabel`, `repeatOnce`, `repeatWeekly`, `repeatFortnightly` and `repeatMonthly` copy keys set the wording.
  - The site saves the choice with the booking and shows it as a badge on its card ("Every week"). The bookings CSV exports it in the `repeat` column. The emails name it as a "Repeats: every week" line (the visitor's copy too, because the wording is fixed).
  - A confirmed repeat booking goes into your calendar as a repeating event (`RRULE`, by email `.ics`, CalDAV or Google). The series has no end. End it in your calendar when the arrangement stops.
  - A monthly booking on the 29th, 30th or 31st skips months without that day, as calendars do.
  - The day-before reminder goes out for the first visit only. The site does not check later visits against your availability.
  - Saved "New booking request", "Booking request received" and "Booking confirmed" templates need `{repeat}` in their body. Add it by hand (after the date line). The defaults have it.
  - Repeat bookings need the current `firestore.rules` published (see the v1.4.0 notes).
- **Part-of-day availability**: a click on a day in the availability calendar cycles it through closed, all day, morning and afternoon.
  - Both calendars draw a morning or afternoon day half filled, with the part in its title.
  - When a visitor picks a day on the booking form, the form shows "Time of day". For an all-day day, the options are "Any time", "Morning" and "Afternoon". For a part-day, the only option is that part.
  - The site saves the choice on the booking (it leaves it out for "Any time"). The card shows it as a badge, and the CSV exports it. The emails name it with `{part}`.
  - The `partAm`, `partPm` and `partAny` copy keys set the wording.
  - A busy day from the busy calendar is still hidden whole.
- **Quotes**: the site also saves a rate request from the public form. It shows on the Quotes tab (after Calendar).
  - Give the request a price, an optional note and the number of days that the quote is good for (1-90, 14 by default). Then click **Send quote**. The visitor gets the "Quote" email with the price. When `siteUrl` is set, the email has a link to see and accept the quote on the public page.
  - If the email fails, the quote stays open with "Mail not sent, try again". **Resend** sends the email again.
  - Open quotes show "Expired" after their date. Accepted quotes link to the booking.
  - **Delete** removes a request or quote for good (for spam).
  - The "Rate info request" email to you ends with "Answer it with a quote: <siteUrl>admin.html#quote=<id>". This link opens the tab at that request. A saved "Rate info request" template needs `{requestLink}` in its body. Add it by hand. The default has it.
  - Quotes need the current `firestore.rules` published (see the v1.4.0 notes). Until then, the tab says so and the site only emails rate requests, as before.
  - The quote link (`#quote=<id>` on the public page) shows the service, price, note and the date that the quote is good until.
    - While the quote is open, the visitor picks one of the next 60 open days and presses **Accept quote**. The list leaves out busy days. On a morning or afternoon day, that part goes on the booking.
    - The site saves a pending booking with the quoted price and marks the quote accepted. It sends "Quote accepted" to you (with a link to the booking) and to the visitor.
    - You confirm or decline the booking as usual. Its card shows "Quoted <price>". The bookings CSV has `price` and `quoteId` columns.
    - The link of an accepted quote says for which date. The link of an expired or unknown quote points at the rates form.
    - The `quote*` copy keys set the wording.
- **Rates**: private reference rates (shown publicly only if you choose)
- **Testimonials**: approve or dismiss submitted ones, edit or remove approved ones
- **FAQ**: add, edit, delete questions and answers
- **Backup**: at the bottom of Settings, download these as CSV files for Excel, Numbers or Google Sheets:
  - bookings (every one, not only the newest 100)
  - testimonials (approved and pending)
  - settings (hidden rates included)
  - Calendar passwords and keys are never in the files.
  - Cells that start with `=`, `+`, `-` or `@` get a leading `'`, so a spreadsheet never runs text from a visitor as a formula.
- **Appearance**: pick a colour theme (Grove, Coastal, Lavender, Slate, Terracotta). It is hidden when the site sets `themePicker: false`

## Language

`locale` in `site-config.js` is an optional BCP 47 tag such as `de-DE` or `fr-CA`. It sets the month and weekday names in the public booking calendar and in the admin's availability grid. It also sets the short dates in the admin. If it is empty, missing or a tag that the browser does not know, the language is English, as before. Dates in Firestore and in emails stay in ISO form (`2026-03-05`).

Every sentence that the scripts write for a visitor is a key in the `copy` block. See `COPY_DEFAULTS` in `site-core.js` and the commented list in `site-config.js`. The keys cover form checks, the send error and the "Sending..." button text. They also cover the first and last options of the service dropdown, the calendar tooltip and the Zelle button.

Text written directly in `index.html` is not a key. Edit the page for that text. The admin panel is English. The templates in the admin set the wording of emails.

## Privacy

A site that takes names and email addresses should say what it does with them. [`theme-template/privacy.html`](theme-template/privacy.html) is a privacy notice to fill in. It is a plain page with no scripts that loads nothing from elsewhere.

**Publishing it.**

1. Copy it into the theme repo.
2. Replace every highlighted `[bracketed]` part. Delete the paragraphs that do not apply (each says when it applies).
3. Add `privacy.html` to `THEME_FILES` in the theme's deploy workflow.
4. Set `privacyUrl: "privacy.html"` in `site-config.js`.

The footer then shows a "Privacy" link (the wording is `copy.privacyLink`). `privacyUrl` takes a page name next to `index.html` or an `https://` address. With anything else, or empty, the footer shows no link.

**What the site keeps, and where.** The template describes these items:

| What | Where | How long |
|---|---|---|
| Booking requests (name, email, phone, service, date, time, notes) | Firestore `bookings` | Until you delete them |
| Submitted reviews (name, role, stars, quote). The optional email is only mailed, never stored | Firestore `testimonials`, then `config/settings` once approved | Until you delete them |
| Questions and rate requests | Your mailbox only | Your choice |
| A copy of every form, and every email sent | Your mailbox, and the host's mail logs | Your choice. The host's log policy for the mail logs |
| Queued reminders (step 10) | The private `groveminder-data` folder on the host | Until the day after the booking |
| Queued texts: phone number and text (step 11, only for a visitor who ticked the box) | `groveminder-data`, then Twilio, which sends them | Until the day after the booking. Twilio's records: its own policy |
| Spam counters per internet address and per visitor email | `groveminder-data`, filed under a hash of the address | Only the last hour or day is counted |
| Confirmed bookings, when auto-add to calendar is on | Your calendar | Your choice |

**The visitor's browser.** The public page sets no cookie of its own and has no analytics. Three things still reach the visitor's browser or Google:
- Google Fonts: the fonts load from Google, which sees the visitor's internet address.
- Firebase: its code keeps a small record in IndexedDB (`firebase-heartbeat-database`) of the days it ran. It reports the record to Google with its requests.
- Only with `appCheckSiteKey` set: reCAPTCHA v3. Its documentation says that it sets a necessary cookie, `_GRECAPTCHA`, for its risk analysis. App Check caches its token in IndexedDB (`firebase-app-check-database`). Google's reCAPTCHA terms require the site to tell visitors that it uses reCAPTCHA. The template has that sentence.

**Cookie banner.** Under the UK and EU rules, storage that a service strictly needs does not need consent when the visitor asked for the service. The site has no advertising or analytics cookies, and reCAPTCHA's cookie keeps spam out of the forms. Therefore the recommendation is no consent banner, with all three items listed in the notice (the template does this). The Firebase record is the least clear-cut of the three. If you or your clients want to be stricter, leave App Check off. This is guidance, not legal advice.

**Answering a data request.** Anyone can ask what you hold about them, ask for a correction, or ask for deletion. Under the UK and EU rules you have one month to answer, and it is free. Reply from the email address that you use for the site. Reply only to the address that the person used with you, so that you do not give someone's details to a stranger.
1. Find their details in these places:
   - The admin panel: Calendar → booking requests, and Testimonials (pending and approved).
   - Your mailbox: search for their email address.
   - Settings → Backup → **Download bookings** gives every booking ever made. This file is quicker to search than the panel.
2. To give them a copy, reply with their rows from that CSV and a list of the emails you hold.
3. To delete:
   - Bookings: Firebase console → Firestore Database → `bookings`. Open each of their documents and delete it. (Declining a booking in the panel keeps it.)
   - Pending reviews: Testimonials → **Dismiss**. Approved reviews: in Testimonials, **Remove** the review, then **Save Changes**.
   - Their emails in your mailbox, and the calendar entry if you added the booking to your calendar.
   - A queued reminder goes by itself the day after the booking. If you decline the booking first, the server deletes the reminder straight away.
   - Old CSV backups that you downloaded: delete their rows there too, or delete the whole file.
4. Reply to say what you did, within the month. Note the date for your own records.

## Accessibility

Backlog B24 (December 2026) checked the public page and the admin panel against WCAG 2.2 level AA in all five theme presets. Text keeps 4.5:1 contrast (3:1 for large text, control parts and the focus ring). Controls are at least 24 by 24 px or spaced as if they were. A password manager can fill the login form. The floating hero emoji stops when the device asks for reduced motion. `tests/pages/a11y.test.mjs` recomputes the colour pairs from `THEMES` in `site-core.js`, so a new preset that falls short fails the tests.

**Your own colours.** A `colors` override in `site-config.js` is not covered by that check. Keep `accentLight` at 4.5:1 or more against `primary` (it is used for text on the dark sections). Keep `primaryLight` at 4.5:1 against white and `bg`. Keep `primaryDark` at 4.5:1 against `accent`. Use any contrast checker.

**Publishing a statement.** [`theme-template/accessibility.html`](theme-template/accessibility.html) is an accessibility statement to fill in. It is built like the privacy notice: no scripts, nothing loaded from elsewhere.

Replace the highlighted `[bracketed]` parts. Add `accessibility.html` to `THEME_FILES`. Set `accessibilityUrl: "accessibility.html"`. The footer then shows an "Accessibility" link (the wording is `copy.accessibilityLink`). The same address rules as `privacyUrl` apply.

## Security and spam protection

- **Email cannot be used as a relay.** The page only tells `mailer.php` which form the visitor sent and what the visitor typed. The server picks the recipients. Notifications go only to the contact email in Settings. Confirmations go only to the address of the visitor, and use the saved templates. Confirm/decline emails need a signed-in admin.
- **Rate limits.** Each visitor IP can trigger 5 form emails an hour, with a ceiling of 100 a day for the whole site.
- **Spam trap.** Each form has a hidden field that people never see but bots fill in. The site ignores submissions made within 3 seconds of loading the page. Both checks run in the browser, so a script that posts straight to `mailer.php` skips them.
- **Database validation.** The Firestore rules reject malformed or oversized bookings and testimonials.
- **Admin-only endpoints.** `cal-push.php` and `ical-proxy.php` require the Firebase token of the signed-in admin. The server checks the token against the `admins` list. The endpoints only make HTTPS requests.
- **Escaping.** The site escapes everything that visitors submit before it shows it, on both the public site and the admin panel.
- **The iCal address is private.** It is Google's secret address, which shows your whole calendar. So it lives in `private/calendar` and not in the public settings.
- **Hidden rates are private.** The site saves a rate with **Show rate publicly** unticked to `private/rates`, so only the admin can read it.
- **Admins only.** The admin panel signs out any account that has no entry in `admins`.
- **Locked-down scripts.** The Firebase scripts carry Subresource Integrity hashes. Both pages set a Content-Security-Policy that allows only this site, Firebase, Google sign-in and reCAPTCHA, and Google Fonts. The policy allows inline scripts by hash (see Tests).
- **App Check (optional).** With `appCheckSiteKey` set in `site-config.js`, the pages run Firebase App Check with reCAPTCHA v3. When you enforce it for Firestore, Firestore refuses scripts that use the public API key directly. The steps are in setup step 8, together with the restriction of the API key to the site's domains.

The latest review, with the open findings, is [docs/security-review-2026-12-23.md](docs/security-review-2026-12-23.md) (the one before it: [docs/security-review-2026-11-06.md](docs/security-review-2026-11-06.md)).

### Upgrading a live site

Do the steps of each release in order, oldest first. A site on v1.0.0 does v1.1.0 and then v1.2.0.

#### v1.1.0

v1.1.0 moves the iCal address out of the public settings. Before v1.1.0, anyone could read the address from `config/settings`, so you must reset it. Do the steps in this order. If the new rules go live while the site still runs the old admin page, the save of settings fails.

1. In this repo, merge the fix and tag the release. A push of `master` also deploys the demo.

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

2. Update each theme repo (for example `F:\dev\holly-poppins`). Pin the new release by its commit SHA, because a tag can move and a SHA cannot. Pin the checkout action the same way. Give the job read-only access. Then push to deploy. First, in this repo:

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

3. When the deploy is complete, open the site's admin panel and click **Save** once in Settings. This moves the iCal address into `private/calendar` and removes it from the public settings.
4. Publish the new [`firestore.rules`](firestore.rules). Paste them into Firestore → Rules and click **Publish**. Or run this command from this repo (after `firebase login`), with the site's project id:

   ```powershell
   firebase deploy --only firestore:rules --project holly-poppins
   ```

5. Reset the secret address. In Google Calendar, open the calendar's **Settings and sharing → Integrate calendar → Secret address in iCal format** and click **Reset**. Paste the new address into the iCal URL field of the admin panel and click **Save**. Anything else that used the old address (another calendar app, for example) needs the new address too.
6. Recommended: restrict the site's browser API key to the HTTP referrers of its domain (for example `https://hollypoppins.com/*`). Do this in Google Cloud console → APIs and Services → Credentials. Make sure that sign-ups are still off (setup step 1.5).

#### v1.2.0

v1.2.0 fixes the medium and low findings of the review:
- Visitor copies of emails no longer repeat anything a visitor typed.
- The mail sender's domain comes from your config, not from the request.
- The rate-limit counters move to a private folder.
- Rates marked not public leave the public settings.
- Only admins can open the admin panel.
- Both pages get Subresource Integrity and a Content-Security-Policy.
- Firebase App Check is available as an option.
- The calendar endpoints refuse internal addresses and keep logins on their own host.

The Firestore rules do not change. Each theme must set `mailDomain`. If it does not, its mail comes from the server's name.

1. In this repo, merge the fix and tag the release. A push of `master` also deploys the demo.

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

2. In this repo, note the release's commit SHA. Then go to the theme repo (for example `F:\dev\holly-poppins`):

   ```powershell
   $sha = git rev-parse "v1.2.0^{commit}"
   ```

   ```powershell
   Set-Location F:\dev\holly-poppins
   ```

3. Set `mailDomain` to the domain that the site's mail should come from, without `www.` (for example `hollypoppins.com`). This command adds the line above `heroDesc` in `site-config.js`:

   ```powershell
   $f = "$PWD\site-config.js"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace '(?m)^([ \t]*)heroDesc:', ('$1mailDomain: "hollypoppins.com",' + "`r`n" + '$1heroDesc:'); [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   Select-String -Path site-config.js -Pattern 'mailDomain'
   ```

   If the file has no `heroDesc:` line, add `mailDomain: "hollypoppins.com",` by hand. If a theme leaves `mailDomain` empty, it sends its mail from the server name (`SERVER_NAME`). That name can be a hostname that the host chose. On a default virtual host, it can be the name that the visitor asked for.

   If `site-config.js` gives a service a rate with `public: false`, delete that rate from the file, because the file is public. Enter the rate in the admin panel instead.

4. Pin the new release by its commit SHA and push to deploy:

   ```powershell
   $f = "$PWD\.github\workflows\deploy.yml"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace 'ref: [0-9a-f]{40}', "ref: $sha"; [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   git commit -am "Use GroveMinder v1.2.0 and set mailDomain"; if ($?) { git push }
   ```

5. When the deploy is complete, open the site's admin panel and click **Save** once. This copies every rate into `private/rates` and removes the hidden rates from the public settings. To check, open Firestore → Data in the Firebase console. In `config/settings`, the hidden services have no `rate`.
6. Check these items:
   - **A `groveminder-data` folder** appears next to the site's folder on the host (outside the web root) the first time a visitor submits a form.
     - It holds the rate-limit counters. Deploys neither upload nor delete it.
     - If the host does not let PHP create it, the counters go in a `data` folder inside the site instead. That folder has an `.htaccess` that denies downloads.
     - Counters start from zero, so nothing carries over.
   - **Saved email templates** in the admin panel (the **Email Templates** section).
     - In the copy sent to a visitor, `{name}`, `{email}`, `{phone}`, `{time}`, `{notes}`, `{question}` and `{details}` are now empty.
     - `{service}` and `{date}` have a value only when the service is one of your saved services and the date is a real date.
     - Reword any saved visitor template that says "Hi {name},". It must read "Hello,".
     - Your own notification emails and the confirm/decline emails do not change.
   - **Limits on visitor copies:** at most 2 a day to one address and 50 a day in all.
     - Past that limit, the visitor sees the usual thank-you and the server sends only your notification.
     - Your notifications have their own quota of 100 a day. Visitor copies cannot use it up.
   - **A hard refresh** of the public site in any browser that had it open. A page that loaded before the upgrade does not send the new bot-check fields, so the server answers "sent" and sends nothing.
7. Recommended: turn on App Check, against spam in bookings and testimonials.
   1. Create a reCAPTCHA v3 key at [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin/create) for the site's domain (for example `hollypoppins.com`). It gives a site key and a secret key.
   2. In the Firebase console → App Check → Apps, register the web app with reCAPTCHA and paste the **secret** key.
   3. In the theme's `site-config.js` repo, set `appCheckSiteKey` to the **site** key. Then commit and push to deploy:

      ```powershell
      git commit -am "Turn on App Check"; if ($?) { git push }
      ```

   4. Wait a few days, then check App Check → APIs → Cloud Firestore. Nearly all requests should show as verified.
      - Make sure that a booking from the site still emails you.
      - Make sure that the admin's calendar sync and push still work. The PHP endpoints pass the page's App Check token on to Firestore.
   5. Click **Enforce** for Cloud Firestore. A visitor who has a page from before App Check gets errors until the visitor reloads it.

   The CSP of the admin page allows the Firebase sign-in frame only from `*.firebaseapp.com` and `*.web.app`. If the `authDomain` of a site is its own domain, add that domain to `frame-src` in `admin.html`.

#### v1.2.0: keep calendar logins on the server (optional)

Without this, the Google service-account key or the CalDAV password sits in Firestore (`private/calendar`). The admin page sends it to `cal-push.php` on every booking. With this, the key or password lives in a PHP file outside the web folder, and the browser never holds it. If you only use the "email me an .ics" method, you have nothing to move.

v1.2.0 also makes `ical-proxy.php` refuse private and internal addresses and feeds over 5 MB. It also makes `cal-push.php` send the CalDAV password only to the CalDAV host you set (or a host under its domain, such as `p42-caldav.icloud.com`). These changes need no steps from you.

If your CalDAV server is on a subdomain that your web host gives each customer (`you.provider.example`), other customers' hosts share that domain. Tick **Send my password only to this exact host** under Settings → Auto-add to Calendar, or set `'caldavExactHost' => true` in the server calendar file. Then the password goes only to the exact host of the CalDAV address. Each of the two turns the check on, and neither can turn the other off. Leave the check off for iCloud, which moves between hosts under `icloud.com`.

1. Copy [`groveminder-secrets/calendar.php.example`](groveminder-secrets/calendar.php.example) to `calendar.php`. Fill in what your method needs (`googleJson`, or `caldavUser`, `caldavPass` and `caldavUrl`). `caldavUrl` is required whenever `caldavPass` is set. Without it, `cal-push.php` refuses CalDAV requests, so the password can never go to an address that the browser chose:

   ```powershell
   Copy-Item groveminder-secrets\calendar.php.example $HOME\calendar.php
   ```

   ```powershell
   notepad $HOME\calendar.php
   ```

   Save it as UTF-8 without a BOM. For Google, paste the whole service-account JSON between the quotes of `googleJson`. Write any `'` as `\'`.

2. Upload it by SFTP to a `groveminder-secrets` folder **next to** the site's web folder, not inside it. If the site is in `/home/you/public_html`, the file goes to `/home/you/groveminder-secrets/calendar.php`. Use the SFTP host name and login of your host:

   ```powershell
   "mkdir groveminder-secrets`nput $HOME\calendar.php groveminder-secrets/calendar.php`nchmod 600 groveminder-secrets/calendar.php" | sftp you@sftp.example.com
   ```

   If you install the site in a subfolder of another site, `groveminder-data` and `groveminder-secrets` land inside the web root of the parent site. For example, the subfolder is `public_html/groveminder`. Keep the `.htaccess` files in them. `hp-lib.php` writes one into `groveminder-data`. Add one with `Require all denied` to `groveminder-secrets`.

3. Delete your local copy:

   ```powershell
   Remove-Item $HOME\calendar.php
   ```

4. Open the site's admin panel → Settings → Auto-add to Calendar. Press **Find my calendars** (CalDAV) or add a test booking to check that the push works. The file wins as soon as it exists: the server ignores whatever is in the login fields.
5. Clear the logins from Settings (the Google JSON box, or the CalDAV username and password). Keep the method selected and click **Save**. This removes the logins from Firestore.
6. If the key or password was ever in Firestore, rotate it. Create a new Google service-account key (and delete the old key in Google Cloud console → IAM → Service Accounts → Keys). Or make a new app-specific password at appleid.apple.com. Put the new value in `calendar.php`.

`tools/deploy.sh` never uploads this file, so deploys neither add nor overwrite it.

#### v1.3.0

v1.3.0 is the overhaul release. It has approximately 40 bug fixes across both pages and the PHP endpoints. It has 16 security fixes in `mailer.php`, `hp-lib.php`, `cal-push.php` and `ical-proxy.php`. It has a keyboard star picker on the reference form, fixes for contrast, focus and mobile layout, and the test suites.

You do not change the theme, the Firestore rules or the email templates: no new `site-config.js` key is required. A site that goes from v1.2.0 straight to v1.4.0 can skip the pin here (steps 1 and 2) and pin v1.4.0 instead. Do step 4 either way.

1. In this repo, note the release's commit SHA. Then go to the theme repo (for example `F:\dev\holly-poppins`):

   ```powershell
   $sha = git rev-parse "v1.3.0^{commit}"
   ```

   ```powershell
   Set-Location F:\dev\holly-poppins
   ```

2. Pin the new release by its commit SHA. Then push to deploy:

   ```powershell
   $f = "$PWD\.github\workflows\deploy.yml"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace 'ref: [0-9a-f]{40}[^\r\n]*', "ref: $sha  # v1.3.0"; [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   Select-String -Path .github\workflows\deploy.yml -Pattern 'ref:'
   ```

   ```powershell
   git commit -am "Use GroveMinder v1.3.0"; if ($?) { git push }
   ```

3. When the deploy is complete, do a hard refresh of the public site and the admin panel. Then send a test booking and confirm it from the admin panel. Make sure that both emails arrive (and the calendar push, if you use one).
4. If the site did not do them yet, do the two console steps in [setup step 8](#8-lock-down-the-live-project-console-only). Restrict the API key. Enforce App Check.

#### v1.4.0

v1.4.0 is the backlog release. It adds features that each stay off until you turn them on: intake questions, repeat visits, morning and afternoon days, quotes, day-before reminders by email and by text, a busy calendar, a review request, payment links, CSV backup, "Delete as spam", a privacy and an accessibility template, and a date language (`locale`). It also fixes the colour contrast of all five themes (WCAG 2.2 AA) and pages the long admin lists.

**A site with none of the new settings keeps working.** You must do only steps 1, 2 and 5: pin the release, push, and check a test booking. Everything else below is optional. Do it when you want that feature. Three things do change on their own:

- The booking, question and rates forms (and their visitor emails) now promise a reply "within 24 hours". Set `copy.replyWindow` in `site-config.js` to your own promise (for example `"within two days"`).
- The public page now describes the business to search engines (a `LocalBusiness` JSON-LD block built from `site-config.js`, see [setup step 9](#9-search-and-google-business-profile-optional)). Set `business: false` to leave it out.
- The theme colours are a little different where they failed WCAG contrast (accent text on dark sections, the Grove `accentLight`, the error and success colours). If the theme sets `colors` overrides, check them against [Accessibility](#accessibility).

**Firestore rules (optional, but needed for five features).** The new [`firestore.rules`](firestore.rules) accept these optional booking fields and one new collection. They still accept everything that an older page sends, so you can publish them before or after the pin. Publish them before you turn on any of these:

- `answers` (intake questions, B29). Without the new rules, a booking fails when its service has questions and the visitor answers them.
- `repeat` (`weekly`, `fortnightly` or `monthly`, B31), sent only when a service has "Offer repeat visits" ticked.
- `part` (`am` or `pm`, B32), sent only when you mark a day as morning only or afternoon only. Until the rules are published, a visitor who picks a part cannot send the booking.
- `smsOptIn` (only `true`, and only with a phone number, B46), sent only when text reminders are on.
- The `quotes` collection (B33). A visitor can save a rate request. Anyone who holds the id of a quote can read that quote. Only the admin can list, price or delete quotes. Accepting a quote writes the booking (with `quoteId` and `price`) and the quote's update in one batch, which the rules check together: the quote must be open and not expired, and the booking must carry its name, email, service and price. Until the rules are published, the Quotes tab says so, the site only emails rate requests, as before, and **Accept quote** fails for a visitor.

**Saved email templates (optional).** If you ever clicked **Save** in Settings (the v1.1.0 and v1.2.0 steps both ask you to), the admin panel saved a copy of every template that it showed, and those copies win over the new defaults. Add the new placeholders to them by hand, in Settings → Email templates. Each placeholder except `{replyWindow}` (a few words, such as "within 24 hours") starts its own line, so put it straight after the text, with no line break. Without a placeholder, that email leaves the line out. The booking card in the admin panel still shows everything. The defaults in [`email-templates.json`](email-templates.json) show where each one goes.

| Template | Add | What it shows |
|---|---|---|
| New booking notification | `{repeat}{part}{sms}` right after `{date}{time}`; `{answers}{bookingLink}` right after `{notes}` | Intake answers, how often, morning or afternoon, "Text reminder: yes", and a link to the booking (needs `siteUrl`) |
| Booking request received | `{repeat}{part}` after the first sentence; `{replyWindow}` in the reply promise | How often, morning or afternoon, your reply promise |
| Booking confirmed | `{repeat}{part}` right after `{date}{time}`; `{policy}{deposit}{payLink}` after the "reschedule" sentence | How often, morning or afternoon, the cancellation policy and deposit note (`copy.cancellationPolicy`, `copy.depositNote`), the service's payment link |
| Question received, Rate info request received | `{replyWindow}` | Your reply promise |
| Rate info request | `{requestLink}` at the end | A link to answer it with a quote (needs `siteUrl`) |

Six templates are new and use their defaults until you edit them: "Review request", "Day-before reminder", "Day-before text" (one line, body only), "Quote", "Quote accepted" and "Quote accepted (visitor)".

**New `site-config.js` keys (all optional).** Leave any of them out and the site behaves as before (except `copy.replyWindow`, above).

| Key | What it does | Where |
|---|---|---|
| `copy.replyWindow`, `copy.cancellationPolicy`, `copy.depositNote` | The reply promise; a policy and a deposit note under the booking form and in the confirmation | [Making a theme](#4-making-a-theme) |
| `business` | Search-engine details, or `false` for none | [Setup step 9](#9-search-and-google-business-profile-optional) |
| `googleReviewUrl` | A "Job done, ask for a review" button on confirmed bookings | [Setup step 9](#9-search-and-google-business-profile-optional) |
| `siteUrl` | Links into the admin panel in your emails, and the quote link in the "Quote" email | [Admin panel](#admin-features) |
| `timezone` | The zone of calendar events and of the reminder timer | [Admin panel](#admin-features) |
| `locale` | Month and weekday names and short dates | [Language](#language) |
| `privacyUrl`, `accessibilityUrl` | Footer links to the two new templates | [Privacy](#privacy), [Accessibility](#accessibility) |
| `dayParts` | The hours of a morning and an afternoon in calendar events (09-12 and 13-17 by default) | [Admin panel](#admin-features) |

**Server files (optional).** `tools/deploy.sh` uploads the new PHP. It never uploads, changes or deletes anything in `groveminder-data` or `groveminder-secrets`.

- **Day-before reminders** (B14): a cron line that runs `php mailer.php cron` once an hour, then the switch in Settings → Reminders. Only if the host's cron can call a URL but not run a command, also a `groveminder-secrets/cron.php` with a key (from [`cron.php.example`](groveminder-secrets/cron.php.example)). See [setup step 10](#10-day-before-reminders-optional). Without the cron line, no reminders go out and nothing else changes.
- **Busy calendar** (B30): the same cron line, then the secret iCal address of your calendar in Settings → **Block busy dates automatically**. The server keeps the address in `groveminder-data`, never in Firestore. See [setup step 12](#12-busy-calendar-optional). Without it, the public calendar offers exactly the days that you mark.
- **Text reminders** (B46): the same cron line, a Twilio account, a `groveminder-secrets/sms.php` (from [`sms.php.example`](groveminder-secrets/sms.php.example)), the published rules (`smsOptIn`) and the second switch in Settings → Reminders. See [setup step 11](#11-text-reminders-optional). Without the file and the switch, the booking form shows no text option and the server sends no text.
- If the site is in a subfolder of another site, `groveminder-secrets` is inside the web root of the parent site. Keep the `.htaccess` with `Require all denied` in it (see the v1.2.0 calendar steps).

The email calendar push now sends the `.ics` only to the address in the server calendar file, or the one saved in Settings → Auto-add to Calendar, or the contact email. It never sends it to an address from the page. This needs no step.

1. In this repo, note the release's commit SHA. Then go to the theme repo (for example `F:\dev\holly-poppins`):

   ```powershell
   $sha = git rev-parse "v1.4.0^{commit}"
   ```

   ```powershell
   Set-Location F:\dev\holly-poppins
   ```

2. Pin the new release by its commit SHA. Then push to deploy:

   ```powershell
   $f = "$PWD\.github\workflows\deploy.yml"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace 'ref: [0-9a-f]{40}[^\r\n]*', "ref: $sha  # v1.4.0"; [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   Select-String -Path .github\workflows\deploy.yml -Pattern 'ref:'
   ```

   ```powershell
   git commit -am "Use GroveMinder v1.4.0"; if ($?) { git push }
   ```

3. Optional: publish the new [`firestore.rules`](firestore.rules), needed for the five features above. Paste them into Firestore → Rules and click **Publish**. Or, from this repo (after `firebase login`), let the setup checklist run the deploy with the project id from the theme's `site-config.js` (add `-WhatIf` first to see what it would do):

   ```powershell
   .\tools\setup.ps1 -Theme F:\dev\holly-poppins -DeployRules
   ```

4. Optional: add the new placeholders to the saved email templates (the table above), and set any new `site-config.js` key that you want. At least set `copy.replyWindow` if "within 24 hours" is not your promise. Commit and push the theme again.
5. When the deploy is complete, do a hard refresh of the public site and the admin panel. A public page older than this release shows a morning or afternoon day as open all day. Then send a test booking and confirm it from the admin panel. Make sure that both emails arrive (and the calendar push, if you use one).
6. Optional: set up reminders, texts or the busy calendar (server files above).

#### v1.5.0

v1.5.0 fixes the findings of the [2026-12-23 security review](docs/security-review-2026-12-23.md). It adds no feature and needs no new setting, no new Firestore rules and no template change. You must do only steps 1, 2 and 3.

What changes on its own:

- One internet address can send at most 15 public forms a day, as well as 5 an hour. An IPv6 address counts as its whole /64 block. The operator's own notifications still stop at 100 a day, but a request refused before the settings read no longer counts against them.
- The admin panel can send at most 200 confirmation, decline, review-request and quote emails a day. "Sync from Calendar" and busy-calendar imports share 60 a day. Removing the busy calendar is never refused.
- `mailer.php` answers 415 to a public form that is not sent as JSON. Both pages already send JSON. Any script of your own that posts to `mailer.php` must send `Content-Type: application/json`.
- The private data folder gets an `install-secret.php` the first time the server writes to the folder, and every data file name now includes that secret. Queued reminders, the timer's last run and the busy calendar move to their new names by themselves. The spam counters start again from zero once.
- The pages load scripts only from the Firebase and reCAPTCHA paths on `www.gstatic.com`, no longer from the whole host.
- `tools/deploy.sh` refuses a theme file named `*.php`, `*.php.*`, `cron.*` or `sms.*`. If `THEME_FILES` lists such a file, the deploy stops before it uploads anything.
- The email calendar push now reads the address saved in Settings → Auto-add to Calendar. Before, it worked only with an address in the server calendar file.

1. In this repo, note the release's commit SHA. Then go to the theme repo (for example `F:\dev\holly-poppins`):

   ```powershell
   $sha = git rev-parse "v1.5.0^{commit}"
   ```

   ```powershell
   Set-Location F:\dev\holly-poppins
   ```

2. Pin the new release by its commit SHA. Then push to deploy:

   ```powershell
   $f = "$PWD\.github\workflows\deploy.yml"; $t = [System.IO.File]::ReadAllText($f); $t = $t -replace 'ref: [0-9a-f]{40}[^\r\n]*', "ref: $sha  # v1.5.0"; [System.IO.File]::WriteAllText($f, $t)
   ```

   ```powershell
   git commit -am "Use GroveMinder v1.5.0"; if ($?) { git push }
   ```

3. When the deploy is complete, do a hard refresh of the public site and the admin panel. Open the browser console (F12) on both pages and check that no script is blocked by the Content-Security-Policy, with App Check on. Then send a test booking and confirm it from the admin panel, and make sure that both emails arrive.

## Tests

The tests run only on this machine. The rules tests use the Firestore emulator with a `demo-` project. The PHP checks use `php -S`, with Firestore pointed at a closed local port. The PHP checks send mail to a local SMTP sink. Nothing reaches a live project or site.

The rules tests need Node, Java and the Firebase CLI (`npm install -g firebase-tools`). The Java that Android Studio includes works. Set the Java path and run the tests:

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
```

```powershell
Set-Location tests; npm install; if ($?) { npm run test:rules }; Set-Location ..
```

The PHP checks need PHP, Python, curl and Git Bash. Run them from the repo root:

```powershell
bash tests/php/run.sh
```

The Content-Security-Policy on both pages lists a sha256 hash for each inline script block. If you edit an inline script block, the page breaks until you update the hashes. After you change an inline script, update the hashes and then check them:

```powershell
node tools/csp-hashes.mjs
```

```powershell
Set-Location tests; npm run test:csp; Set-Location ..
```

The page tests load `index.html` and `admin.html` in jsdom (demo mode, so no Firebase and no network). They operate the pages as a visitor or the operator would. They need only Node:

```powershell
Set-Location tests; npm run test:pages; Set-Location ..
```

To see which page functions no test reaches, run:

```powershell
Set-Location tests; npm run coverage:pages; Set-Location ..
```

`tests/mutations.json` lists small breakages of the code. Some test must catch each breakage. `npm run test:mutations` applies the breakages one at a time and fails if a test suite still passes. It applies the page breakages to a scratch copy. It applies the rules and PHP breakages in place and always restores them. The run takes a long time and needs everything that the other suites need:

```powershell
Set-Location tests; npm run test:mutations; Set-Location ..
```

A breakage whose `find` text no longer occurs exactly once (the code it targets was edited) is reported as `BROKEN`. To list those entries in a second, without running any suite:

```powershell
Set-Location tests; npm run check:mutations; Set-Location ..
```

If your machine uses port 8099 or 2525, set `$env:PHP_TEST_PORT` and `$env:SMTP_PORT` before you run the PHP checks.
