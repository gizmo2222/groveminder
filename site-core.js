// ────────────────────────────────────────────────────────────────────────────
// site-core.js — GroveMinder product logic shared by index.html and admin.html.
// Loaded in <head> right after site-config.js. A site (or a theme built on
// GroveMinder) never edits this file: everything site-specific is data in
// site-config.js.
// ────────────────────────────────────────────────────────────────────────────

// ── Theme presets ──────────────────────────────────────────────────────────
// Each preset defines six colors. The admin theme picker shows a swatch for
// each. Add or remove themes here — the admin will pick them up automatically.
const THEMES = {
    grove: {
        label: "Grove",
        primary:      "#2D4A2B",
        primaryLight: "#3F6240",
        primaryDark:  "#1A2E1A",
        accent:       "#C8924A",
        accentLight:  "#E6BA7C",
        bg:           "#F5EFE3",
    },
    coastal: {
        label: "Coastal",
        primary:      "#1B2A4A",
        primaryLight: "#2C3E6B",
        primaryDark:  "#111A2E",
        accent:       "#D4AF37",
        accentLight:  "#F0D060",
        bg:           "#FAF6ED",
    },
    lavender: {
        label: "Lavender",
        primary:      "#3D2B4F",
        primaryLight: "#553D6B",
        primaryDark:  "#2A1D38",
        accent:       "#C68FB0",
        accentLight:  "#E0AEC8",
        bg:           "#FAF5EE",
    },
    slate: {
        label: "Slate",
        primary:      "#2C3338",
        primaryLight: "#444C52",
        primaryDark:  "#1A2024",
        accent:       "#3FA577",
        accentLight:  "#5BC093",
        bg:           "#F2EFEA",
    },
    terracotta: {
        label: "Terracotta",
        primary:      "#5C3527",
        primaryLight: "#7A4938",
        primaryDark:  "#3D2218",
        accent:       "#D4933A",
        accentLight:  "#E8AE5A",
        bg:           "#F6EBDD",
    },
};

// ── Apply theme ────────────────────────────────────────────────────────────
// Sets the six theme variables on <html>. `overrides` defaults to the `colors`
// block in site-config.js, so those survive a theme saved in the admin panel.
const THEME_VARS = {
    primary: '--primary', primaryLight: '--primary-light', primaryDark: '--primary-dark',
    accent: '--accent', accentLight: '--accent-light', bg: '--bg'
};
function applyTheme(themeKey, overrides) {
    const theme = THEMES[themeKey] || THEMES[SITE_CONFIG.theme] || THEMES.grove;
    const merged = { ...theme, ...(overrides || SITE_CONFIG.colors || {}) };
    const s = document.documentElement.style;
    for (const [k, v] of Object.entries(THEME_VARS)) s.setProperty(v, merged[k]);
    return merged;
}

// The theme to show: the admin's saved choice, unless site-config.js sets
// `themePicker: false`, in which case the file-level theme always wins.
function siteTheme(savedKey) {
    if (SITE_CONFIG.themePicker === false) return SITE_CONFIG.theme;
    return savedKey || SITE_CONFIG.theme;
}

// Runs in <head>, before the page renders, so there is no flash of another
// palette or name. Public pages apply the theme again once Firestore loads.
const SITE_COLORS = applyTheme(SITE_CONFIG.theme);
document.title = SITE_CONFIG.siteName || '';

// ── Favicon (generated from navEmoji + colors, no static file needed) ──────
(function () {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return; // no 2d canvas (locked-down browser): keep the default icon
    ctx.fillStyle = SITE_COLORS.primary;
    ctx.fillRect(0, 0, size, size);
    ctx.font = '44px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(SITE_CONFIG.navEmoji || '🌳', size / 2, size / 2 + 2);
    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = canvas.toDataURL();
    document.head.appendChild(link);
})();

// ── Firebase App Check (optional) ─────────────────────────────────────────
// When site-config.js sets appCheckSiteKey (a reCAPTCHA v3 site key), load the
// App Check SDK and activate it. Call right after firebase.initializeApp(), and
// wait for the promise before the first Firestore request. Resolves either way,
// so a blocked script leaves the site working where App Check isn't enforced.
// The PHP endpoints read Firestore on the page's behalf, so same-origin .php
// requests carry the page's App Check token (hp_fs_get() passes it on).
// Keep the version and hash in step with the Firebase <script> tags.
function startAppCheck() {
    const key = SITE_CONFIG.appCheckSiteKey;
    if (!key || SITE_CONFIG.demo) return Promise.resolve();
    return new Promise(resolve => {
        const s = document.createElement('script');
        s.src = 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app-check-compat.js';
        s.integrity = 'sha384-E3vxFxXu8FhW5kvqdQJ5Yf8ugrV7iCJP8jgnItRH2Rk8Q08cJzJGTi/oMC3FEp3j';
        s.crossOrigin = 'anonymous';
        s.onload = () => {
            try {
                const appCheck = firebase.appCheck();
                appCheck.activate(key, true);
                const send = window.fetch.bind(window);
                window.fetch = async (input, init = {}) => {
                    const url = new URL(input instanceof Request ? input.url : input, location.href);
                    if (url.origin === location.origin && url.pathname.endsWith('.php')) {
                        try {
                            const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
                            headers.set('X-Firebase-AppCheck', (await appCheck.getToken()).token);
                            init = { ...init, headers };
                        } catch (e) { /* send without it; fine until App Check is enforced */ }
                    }
                    return send(input, init);
                };
            } catch (e) { console.warn('App Check did not start:', e); }
            resolve();
        };
        s.onerror = () => { console.warn('App Check script failed to load.'); resolve(); };
        document.head.appendChild(s);
    });
}

// ── Copy ───────────────────────────────────────────────────────────────────
// Wording a site may want to change. site-config.js overrides any of these in
// its optional `copy` block; whatever it leaves out falls back to the text here.
const COPY_DEFAULTS = {
    navBook:                "Book",
    navAsk:                 "Ask",
    testimonialsEmpty:      "Kind words from the people I work with will be shared here soon.",
    notesPlaceholder:       "Anything that helps me prepare: timing, access, special requests.",
    roleExample:            "Client · 2 years",
    ratesIntro:             "Rates vary depending on the service, hours, and any special requirements. I prefer to discuss pricing personally so I can give you an accurate, fair quote tailored to your situation.",
    rateDetailsPlaceholder: "What you need, how often, any special considerations...",
    rateNotesExample:       "+$10 for weekends",
    replyWindow:            "within 24 hours",
    cancellationPolicy:     "",
    depositNote:            "",
    privacyLink:            "Privacy",
    accessibilityLink:      "Accessibility",
    // Wording the public page's scripts write (B25). {name} marks a value filled in.
    fieldRequired:          "This field is required.",
    datePick:               "Please pick a date from the calendar.",
    emailInvalid:           "Please enter a valid email address.",
    sendFailed:             "Sorry, that did not go through.",
    sendFailedEmail:        "Please email {email} directly.",
    sendFailedLater:        "Please try again later.",
    sending:                "Sending…",
    submitting:             "Submitting…",
    selectOption:           "Select...",
    otherOption:            "Other",
    dayAvailable:           "Available — click to book",
    ratePerHour:            "/hr",
    rateMinHours:           "hr min",
    zelleCopied:            "✓ Copied!",
    zelleShow:              "Zelle: {handle}",
    // Repeat visits on the booking form (B31)
    repeatLabel:            "How often?",
    repeatOnce:             "Just once",
    repeatWeekly:           "Every week",
    repeatFortnightly:      "Every two weeks",
    repeatMonthly:          "Every month",
    // Part-of-day availability (B32)
    partAm:                 "Morning",
    partPm:                 "Afternoon",
    partDay:                "All day",
    partAny:                "Any time",
    // Text reminder opt-in under the phone field (B46c), shown when Settings turns texts on
    smsOptIn:               "Text me a reminder the day before",
    // Accepting a quote from its link, index.html#quote=<id> (B33c)
    quoteTitle:             "Your quote",
    quoteAcceptedTitle:     "Quote accepted",
    quoteClosedTitle:       "This quote is not open",
    quoteService:           "Service",
    quotePrice:             "Price",
    quoteNote:              "Note",
    quoteUntil:             "Good until",
    quoteDateLabel:         "Pick a date",
    quoteDatePick:          "Choose a date…",
    quoteNoDates:           "No open days are listed just now. Reply to the quote email and we will find one.",
    quoteAccept:            "Accept quote",
    quoteAlready:           "Already accepted for {date}.",
    quoteClosed:            "This quote has expired or cannot be accepted. You can ask for a new one with the",
    quoteRatesLink:         "rates form",
    quoteThanks:            "✓ Thank you! Your booking for {date} is in, and I will confirm it {replyWindow}.",
};

function siteCopy(key) {
    const own = (SITE_CONFIG.copy || {})[key];
    return (typeof own === 'string' && own) ? own : COPY_DEFAULTS[key];
}

// ── Locale (B25) ───────────────────────────────────────────────────────────
// SITE_CONFIG.locale is an optional BCP 47 tag (de-DE, fr-CA) for month and day
// names. Missing, empty or not a tag Intl knows = English, as before.
function siteLocale() {
    const want = SITE_CONFIG.locale;
    if (typeof want !== 'string' || !want) return 'en-US';
    try {
        if (Intl.DateTimeFormat.supportedLocalesOf([want]).length) return want;
    } catch { /* not a valid tag */ }
    return 'en-US';
}

// "March 2026". month is 0-11.
function monthLabel(year, month) {
    return new Intl.DateTimeFormat(siteLocale(), { month: 'long', year: 'numeric' }).format(new Date(year, month, 1, 12));
}

// Seven short names, Sunday first (the grids start on Sunday). Cut to two letters
// to fit the cells: en-US gives Su Mo Tu We Th Fr Sa.
function weekdayLabels() {
    const f = new Intl.DateTimeFormat(siteLocale(), { weekday: 'short' });
    const out = [];
    for (let i = 0; i < 7; i++) {
        // 2023-01-01 was a Sunday
        out.push(Array.from(f.format(new Date(2023, 0, 1 + i, 12)).replace(/\.$/, '')).slice(0, 2).join(''));
    }
    return out;
}

// "Mar 5" from "2026-03-05".
function shortDate(iso) {
    return new Intl.DateTimeFormat(siteLocale(), { month: 'short', day: 'numeric' }).format(new Date(iso + 'T12:00:00'));
}

// ── Shared page helpers (B44) ──────────────────────────────────────────────
// Used by index.html, admin.html and demo-firebase.js. Same-origin, so the CSP
// (script-src 'self') already allows them; only the inline hashes change.

// Escape text for HTML (also for attribute values)
function escHtml(str) {
    return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// Local calendar date as YYYY-MM-DD (toISOString would give the UTC date)
function localIso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// The copy of a service that goes in the public settings
function publicService(s) {
    if (!s.rate || s.rate.public) return s;
    const { rate, ...rest } = s;
    return rest;
}

// The lists a new site shows before its first save (a fresh object each call)
function siteDefaultLists() {
    return {
        services:     SITE_CONFIG.defaultServices,
        testimonials: SITE_CONFIG.defaultTestimonials,
        faq:          SITE_CONFIG.defaultFaq,
    };
}

// ── Tokens (B33) ───────────────────────────────────────────────────────────
// A random 20-character id from [A-Za-z0-9], used as a quote's document id, so
// the id in the visitor's link is the secret (about 119 bits). Rejection
// sampling keeps every character equally likely: bytes from 248 up are dropped,
// since 248 = 4 * 62 is the largest multiple of 62 a byte can hold.
const TOKEN_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const TOKEN_LENGTH = 20;

function newToken() {
    let out = '';
    while (out.length < TOKEN_LENGTH) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        for (const b of bytes) {
            if (b < 248 && out.length < TOKEN_LENGTH) out += TOKEN_CHARS[b % 62];
        }
    }
    return out;
}
