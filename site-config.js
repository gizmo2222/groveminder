// ─────────────────────────────────────────────────────────────────────────────
// site-config.js — edit this file to set up a new site instance
// Data only. The product logic that reads it lives in site-core.js.
// ─────────────────────────────────────────────────────────────────────────────

const SITE_CONFIG = {

    // ── Firebase ──────────────────────────────────────────────────────────────
    // Create a project at https://console.firebase.google.com and paste your
    // web app config object here.
    firebase: {
        apiKey:            "YOUR_API_KEY",
        authDomain:        "your-project.firebaseapp.com",
        projectId:         "your-project",
        storageBucket:     "your-project.firebasestorage.app",
        messagingSenderId: "000000000000",
        appId:             "1:000000000000:web:0000000000000000000000"
    },

    // Optional Firebase App Check (README → "Upgrading a live site", v1.2.0).
    // Paste a reCAPTCHA v3 site key to have every Firestore request prove it
    // comes from this site. Empty = App Check off. Ignored in demo mode.
    appCheckSiteKey: "",

    // ── Identity ──────────────────────────────────────────────────────────────
    siteName: "GroveMinder",
    navEmoji: "🌳",                              // shown in nav + hero + footer
    tagline:  "Your tagline here",
    heroDesc: "A short description of what you offer — the kind of work, who it's for, and why someone should reach out.",

    // BCP 47 tag such as "de-DE" or "fr-CA" for month and day names in both
    // calendars. Empty = English. Wording the page writes is set under `copy`.
    locale: "",

    // The domain the site's emails are sent from (noreply@ this domain). Use the
    // domain the site is served from, so the mail passes SPF and DMARC. Every theme
    // must set it. Left empty, the server's own name is used, which on some hosts
    // comes from the visitor's request and can be forged.
    mailDomain: "",

    // Optional image for the hero, shown instead of navEmoji. Put the file next
    // to this one and name it here (e.g. "logo.png"). Empty = use the emoji.
    heroImage: "",

    // Optional details for search engines. The public page describes the site as a
    // schema.org LocalBusiness (name, description, email, services) in a JSON-LD
    // block; anything set here is added to it. Set business: false to leave it out.
    business: {
        // type:       "LocalBusiness",          // or a narrower schema.org type, e.g. "HomeAndConstructionBusiness"
        // url:        "https://example.com/",   // the site's address; default = the page's own address
        // areaServed: "Portland, OR",
        // telephone:  "+1-503-555-0100",
        // address:    "Portland, OR 97201",     // as you want it shown; leave out for a home business
        // priceRange: "$$",
    },

    // Optional Google review link: the "Ask for reviews" link from the Google
    // Business Profile (https://g.page/r/...). When set, a confirmed booking gets a
    // "Job done — ask for a review" button that emails it to the client. Empty = no button.
    googleReviewUrl: "",

    // Optional: the site's public address, e.g. "https://example.com/" (https only; a
    // trailing slash is added if missing). When set, the new-booking email to you ends
    // with a "Review it:" link that opens that booking in the admin panel. Empty = no link.
    siteUrl: "",

    // Optional: where the privacy notice is, shown as a "Privacy" link in the footer.
    // A page uploaded next to this one ("privacy.html", from theme-template/privacy.html,
    // listed in THEME_FILES) or an https address. Empty = no link. See README → Privacy.
    privacyUrl: "",

    // Optional: where the accessibility statement is, shown as an "Accessibility" link in
    // the footer. Same rules as privacyUrl; the template is theme-template/accessibility.html.
    // Empty = no link. See README → Accessibility.
    accessibilityUrl: "",

    // Optional: your time zone, as an IANA name such as "America/Chicago" or
    // "Europe/London". Bookings added to your calendar are placed in it, and the
    // reminder timer's 09:00 is read in it. Empty = the admin browser's zone for
    // the calendar, the server's zone for the timer.
    timezone: "",

    // Optional: the hours of a morning and an afternoon visit, for days you offer
    // for part of the day (admin calendar). A confirmed part-day booking goes into
    // your calendar over these hours. Leave it out for 09:00-12:00 and 13:00-17:00.
    // dayParts: { am: ["09:00", "12:00"], pm: ["13:00", "17:00"] },

    // ── Theme ─────────────────────────────────────────────────────────────────
    // Pick one of the named presets (THEMES in site-core.js), or override individual
    // colors with the `colors` block. The admin panel can switch themes at
    // runtime; that choice is saved in Firestore and overrides this default.
    theme: "grove",

    // Optional per-color override. Leave empty to use the named theme above.
    // Any keys present here will override the corresponding theme value.
    colors: {
        // primary:       "#2D4A2B",
        // primaryLight:  "#3F6240",
        // primaryDark:   "#1A2E1A",
        // accent:        "#C8924A",
        // accentLight:   "#E0B070",
        // bg:            "#F5EFE3",
    },

    // Set to false to hide the Appearance picker in the admin panel and always
    // use the theme above (for a site with a fixed brand).
    themePicker: true,

    // ── Copy ───────────────────────────────────────────────────────────────
    // Optional wording overrides. Uncomment a line to change it; anything left
    // out uses the built-in default (COPY_DEFAULTS in site-core.js).
    copy: {
        // navBook:                "Book",                 // nav link to the booking section
        // navAsk:                 "Ask",                  // nav link to the Q&A section
        // testimonialsEmpty:      "Kind words from the people I work with will be shared here soon.",
        // notesPlaceholder:       "Anything that helps me prepare: timing, access, special requests.",
        // roleExample:            "Client · 2 years",     // example in the review form
        // ratesIntro:             "Rates vary depending on the service, hours, and any special requirements. ...",
        // rateDetailsPlaceholder: "What you need, how often, any special considerations...",
        // rateNotesExample:       "+$10 for weekends",    // example in the admin's rate notes
        // replyWindow:            "within 24 hours",      // reply promise on the forms and in the visitor emails
        // cancellationPolicy:     "Free to cancel or move up to 48 hours before; later than that, half the fee is due.",  // booking form and confirmation email; empty = not shown
        // depositNote:            "A deposit of $20 holds your date.",  // booking form, and in the confirmation email with your payment handles; empty = not shown
        // privacyLink:            "Privacy",              // footer link text, shown when privacyUrl is set
        // accessibilityLink:      "Accessibility",        // footer link text, shown when accessibilityUrl is set
        // fieldRequired:          "This field is required.",        // form check: empty required field
        // datePick:               "Please pick a date from the calendar.",  // form check: date not chosen
        // emailInvalid:           "Please enter a valid email address.",    // form check: bad email
        // sendFailed:             "Sorry, that did not go through.",        // first sentence of the send error
        // sendFailedEmail:        "Please email {email} directly.",         // send error when a contact email is set
        // sendFailedLater:        "Please try again later.",                // send error without a contact email
        // sending:                "Sending…",             // submit button while a form sends
        // submitting:             "Submitting…",          // submit button while a review saves
        // selectOption:           "Select...",            // first option of the service dropdowns
        // otherOption:            "Other",                // last option of the service dropdowns
        // dayAvailable:           "Available — click to book",  // tooltip on an open calendar day
        // ratePerHour:            "/hr",                  // after a public rate, e.g. $40/hr
        // rateMinHours:           "hr min",               // after the minimum, e.g. 2 hr min
        // zelleCopied:            "✓ Copied!",            // Zelle button after copying the handle
        // zelleShow:              "Zelle: {handle}",      // Zelle button when copying fails
    },

    // ── Default content ───────────────────────────────────────────────────────
    // Shown before the admin has saved anything to Firestore. This file is
    // public, so leave rates you keep private empty here: enter them in the
    // admin panel, which stores them where only you can read them.

    defaultServices: [
        { id: 'service1', icon: '✨', name: 'Service One',   desc: 'Describe what you offer here. One or two sentences is plenty — focus on the outcome for the client.', active: true, rate: { base: '', min: '', notes: '', public: false } },
        { id: 'service2', icon: '🌿', name: 'Service Two',   desc: 'A second offering, with a short description that makes it clear who this is for and what they get.',  active: true, rate: { base: '', min: '', notes: '', public: false } },
        { id: 'service3', icon: '🤝', name: 'Service Three', desc: 'Add or remove services from the admin panel — these defaults are placeholders to get the page rendering.', active: true, rate: { base: '', min: '', notes: '', public: false } },
    ],

    // Real testimonials are approved in the admin panel. Leave this empty: the
    // public page holds the space with a short note until the first one is published.
    defaultTestimonials: [],

    defaultFaq: [
        { q: 'What services do you offer?',     a: 'Edit this answer in the admin panel under FAQ. Visitors expect a quick, clear summary of what you do.' },
        { q: 'How does scheduling work?',       a: 'Use the calendar to mark days you\'re available. Visitors can request bookings on those days from the public site.' },
        { q: 'How does payment work?',          a: 'Add your Venmo, Cash App, or Zelle handle in the admin Settings tab — the matching buttons will appear in the Pay section.' },
    ],
};
