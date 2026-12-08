// ─────────────────────────────────────────────────────────────────────────────
// demo-firebase.js — offline stand-in for Firebase, used only by the demo.
//
// Does nothing unless site-config.js sets `demo: true`. Then it replaces the
// small part of the Firebase compat API the pages use (Firestore get/set/add/
// update/delete, one where + orderBy + limit query, and email sign-in) with a
// version that keeps everything in this browser's localStorage, seeded with
// sample content. Emails and calendar sync are not sent; a short note says
// what would have happened. A banner explains the demo and offers a reset.
// ─────────────────────────────────────────────────────────────────────────────

(function () {
    if (typeof SITE_CONFIG === 'undefined' || !SITE_CONFIG.demo) return;

    const PREFIX = 'groveminder-demo:';
    const SEEDED = PREFIX + 'seeded';

    // ── Storage ──────────────────────────────────────────────────────────────
    function load(collection) {
        try { return JSON.parse(localStorage.getItem(PREFIX + collection)) || {}; }
        catch { return {}; }
    }
    function save(collection, docs) {
        try { localStorage.setItem(PREFIX + collection, JSON.stringify(docs)); } catch { /* storage full or blocked */ }
    }
    function newId() { return Math.random().toString(36).slice(2, 12); }

    // Sample content, relative to today so the calendar is never stale
    function seed() {
        // Local calendar date as YYYY-MM-DD (localIso() is in site-core.js; toISOString is UTC)
        const day = n => {
            const d = new Date();
            d.setDate(d.getDate() + n);
            return localIso(d);
        };
        const now = Date.now();
        const available = [2, 3, 5, 8, 9, 10, 12, 15, 16, 17, 19, 22, 23, 24, 26, 29, 30].map(day);
        save('config', { settings: {
            email: 'hello@example.com',
            venmoHandle: 'wrens-garden-demo',
            cashappHandle: '',
            zelleHandle: 'hello@example.com',
            availableDates: available,
            // B32: two part-days, a morning and an afternoon; the rest are open all day
            availableParts: { [available[3]]: 'am', [available[5]]: 'pm' },
            theme: SITE_CONFIG.theme || 'grove',
            // Like a real save: rates that aren't public stay out of config
            services: SITE_CONFIG.defaultServices.map(publicService),
            faq: SITE_CONFIG.defaultFaq,
            testimonials: SITE_CONFIG.demoTestimonials || [],
        }});
        save('bookings', {
            b1: { name: 'Priya S.', email: 'priya@example.com', phone: '', service: 'Seasonal Planting', date: available[0], time: '10:00', notes: 'Front beds only, please.', status: 'pending', createdAt: now - 3600e3 },
            b2: { name: 'Tom & Ellie', email: 'tom@example.com', phone: '555-0142', service: 'Plant Sitting', date: available[2], time: '', notes: 'Away for a week — 30 house plants!', part: 'pm', status: 'pending', createdAt: now - 7200e3 },
            b3: { name: 'Marcus L.', email: 'marcus@example.com', phone: '', service: 'Garden Tidy-Up', date: available[1], time: '09:00', notes: '', status: 'confirmed', createdAt: now - 86400e3 },
        });
        save('testimonials', {
            t1: { name: 'Jo R.', role: 'Plant sitting · 2 trips', quote: 'Came home to happier plants than when I left. The photo updates were a lovely touch.', stars: 5, approved: false, createdAt: now - 5400e3 },
        });
        // Every rate, keyed by service id; only the admin can read this doc
        const rates = {};
        SITE_CONFIG.defaultServices.forEach(s => { if (s.rate) rates[s.id] = s.rate; });
        rates.lawn = { base: '35', min: '1', notes: 'Quoted after a first visit.', public: false };
        save('private', { rates: { services: rates } });
        // B30: a busy calendar that blocks two of the offered days (the server's busy file stands in here)
        save('busy', { feed: { host: 'calendar.example.com', dates: [day(9), day(16)], importedAt: Math.floor(now / 1000) - 1200 } });
        // B33: one rate request waiting for a price, and one quote sent and still open
        save('quotes', {
            DemoReq0000000000001: { name: 'Sam K.', email: 'sam@example.com', service: 'Garden Tidy-Up', details: 'Small back garden, overgrown hedge, about two hours?', status: 'requested', createdAt: now - 1800e3 },
            DemoQuote00000000002: { name: 'Lee M.', email: 'lee@example.com', service: 'Seasonal Planting', details: 'Spring bulbs along the front path.', status: 'open', price: '$140', note: 'Bulbs included.', createdAt: now - 3 * 86400e3, quotedAt: now - 2 * 86400e3, expiresAt: now + 12 * 86400e3 },
        });
        localStorage.setItem(SEEDED, '1');
    }
    try {
        if (!localStorage.getItem(SEEDED)) seed();
        // The admin page checks admins/{uid}; demos seeded before that check need the entry too
        const admins = load('admins');
        if (!admins.demo) save('admins', { ...admins, demo: {} });
    } catch { /* storage blocked: pages fall back to defaults */ }

    function resetDemo() {
        try {
            Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).forEach(k => localStorage.removeItem(k));
        } catch { /* ignore */ }
        location.reload();
    }

    // ── Firestore stand-in ───────────────────────────────────────────────────
    function docSnap(id, data) {
        return { id, exists: data !== undefined, data: () => (data === undefined ? undefined : JSON.parse(JSON.stringify(data))) };
    }

    function querySnap(entries) {
        const docs = entries.map(([id, data]) => docSnap(id, data));
        return { docs, empty: docs.length === 0, size: docs.length, forEach: fn => docs.forEach(fn) };
    }

    // serverTimestamp() → a marker that becomes "now" when written
    const SERVER_TS = { __serverTimestamp: true };
    function resolve(data) {
        const out = {};
        // A Date (such as a quote's expiresAt, B33) is kept as milliseconds, like the timestamps
        for (const [k, v] of Object.entries(data)) out[k] = v === SERVER_TS ? Date.now() : v instanceof Date ? v.getTime() : v;
        return out;
    }

    function docRef(collection, id) {
        return {
            id,
            _collection: collection,   // for batch(): an update is checked before anything is written
            async get() { return docSnap(id, load(collection)[id]); },
            async set(data, opts) {
                const docs = load(collection);
                docs[id] = opts && opts.merge ? { ...(docs[id] || {}), ...resolve(data) } : resolve(data);
                save(collection, docs);
            },
            async update(data) {
                const docs = load(collection);
                if (!docs[id]) throw new Error('No document to update');
                docs[id] = { ...docs[id], ...resolve(data) };
                save(collection, docs);
            },
            async delete() {
                const docs = load(collection);
                delete docs[id];
                save(collection, docs);
            },
        };
    }

    function query(collection, filters = [], order = null, max = null) {
        return {
            where(field, op, value) {
                if (op !== '==') throw new Error('Demo supports only == filters');
                return query(collection, [...filters, [field, value]], order, max);
            },
            orderBy(field, dir = 'asc') { return query(collection, filters, [field, dir], max); },
            limit(n) { return query(collection, filters, order, n); },
            async get() {
                let entries = Object.entries(load(collection))
                    .filter(([, d]) => filters.every(([f, v]) => d[f] === v));
                if (order) {
                    const [f, dir] = order;
                    entries.sort(([, a], [, b]) => (a[f] > b[f] ? 1 : a[f] < b[f] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
                }
                if (max != null) entries = entries.slice(0, max);
                return querySnap(entries);
            },
        };
    }

    // B33c: a batch applies its writes in order on commit(). An update of a missing document
    // fails before anything is written, so the batch is all or nothing like Firestore's.
    function batch() {
        const ops = [];
        const b = {
            set(ref, data, opts) { ops.push(['set', ref, data, opts]); return b; },
            update(ref, data) { ops.push(['update', ref, data]); return b; },
            delete(ref) { ops.push(['delete', ref]); return b; },
            async commit() {
                for (const [op, ref] of ops) {
                    if (op === 'update' && !load(ref._collection)[ref.id]) throw new Error('No document to update');
                }
                for (const [op, ref, data, opts] of ops) await ref[op](data, opts);
            },
        };
        return b;
    }

    const db = {
        batch,
        collection(name) {
            return Object.assign(query(name), {
                doc: id => docRef(name, id || newId()),
                async add(data) {
                    const id = newId();
                    await docRef(name, id).set(data);
                    return docRef(name, id);
                },
            });
        },
    };

    // ── Auth stand-in: the demo admin is always signed in ────────────────────
    const DEMO_USER = { uid: 'demo', email: 'demo@groveminder.example', getIdToken: async () => 'demo' };
    const listeners = [];
    const auth = {
        currentUser: DEMO_USER,
        onAuthStateChanged(fn) {
            listeners.push(fn);
            setTimeout(() => fn(auth.currentUser), 0);
            return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
        },
        async signInWithEmailAndPassword() { auth.currentUser = DEMO_USER; listeners.forEach(fn => fn(DEMO_USER)); return { user: DEMO_USER }; },
        async signOut() { auth.currentUser = null; listeners.forEach(fn => fn(null)); },
    };

    const firestore = () => db;
    firestore.FieldValue = { serverTimestamp: () => SERVER_TS };
    window.firebase = { initializeApp() {}, firestore, auth: () => auth };

    // ── Server calls: nothing leaves the browser ─────────────────────────────
    const realFetch = window.fetch.bind(window);
    const todayIso = () => {
        const d = new Date();
        const p = v => String(v).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    };
    const busyUpcoming = () => {
        const feed = load('busy').feed;
        const today = todayIso();
        return feed && Array.isArray(feed.dates) ? feed.dates.filter(d => d >= today) : [];
    };
    const busySummary = () => {
        const feed = load('busy').feed;
        if (!feed) return { set: false, host: '', count: 0, importedAt: null, error: '' };
        return { set: true, host: feed.host, count: busyUpcoming().length, importedAt: feed.importedAt ?? null, error: '' };
    };
    const json = (body, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        if (/mailer\.php/.test(url)) {
            let form = '';
            try { form = JSON.parse(init.body).form; } catch { /* ignore */ }
            // The admin's reminder status line: a timer that ran an hour ago, no email
            if (form === 'cron_status') {
                return json({ ok: true, ranAt: Math.floor(Date.now() / 1000) - 3600, ago: 3600,
                              reminders: { sent: 0, failed: 0, purged: 0, waiting: 0 }, busy: busySummary(),
                              sms: { configured: true, sent: 0, failed: 0, waiting: 0 } });
            }
            // B46c: a confirm for a visitor who asked for a text says the text is queued
            if (form === 'booking_confirmed') {
                let sms = false;
                try { sms = JSON.parse(init.body).sms === true; } catch { /* ignore */ }
                note(`Demo: a real site would now send the "booking confirmed" email${sms ? ' and queue a text for the day before' : ''}.`);
                return json({ ok: true, smsQueued: sms });
            }
            // B30: the busy calendar, kept in the demo store instead of the server's data folder
            if (form === 'busy_dates') return json({ ok: true, dates: busyUpcoming() });
            if (form === 'busy_feed') {
                let url = '';
                try { url = String(JSON.parse(init.body).url || '').trim(); } catch { /* ignore */ }
                if (!url) {
                    save('busy', {});
                    return json({ ok: true, host: '', count: 0, importedAt: null, error: '' });
                }
                let host = '';
                try { host = /^https:\/\//i.test(url) ? new URL(url).hostname : ''; } catch { /* not a URL */ }
                if (!host) return json({ ok: false, error: 'Please use an https:// calendar link.' }, 400);
                note('Demo: a real site would fetch this calendar every hour and hide its busy days.');
                const feed = load('busy').feed || {};
                save('busy', { feed: { host, dates: feed.dates || [], importedAt: Math.floor(Date.now() / 1000) } });
                const s = busySummary();
                return json({ ok: true, host: s.host, count: s.count, importedAt: s.importedAt, error: '' });
            }
            if (form === 'quote_offer') {
                note('Demo: a real site would now email this quote, with its link, to the visitor.');
                return json({ ok: true });
            }
            if (form === 'quote_accepted') {
                note('Demo: a real site would now email you and the visitor that the quote was accepted.');
                return json({ ok: true });
            }
            note(`Demo: a real site would now send the "${form.replace(/_/g, ' ')}" email.`);
            return json({ ok: true });
        }
        if (/cal-push\.php/.test(url)) {
            let method = '';
            try { method = JSON.parse(init.body).method; } catch { /* ignore */ }
            if (method === 'caldav_discover') {
                note('Demo: calendar discovery is turned off in the demo.');
                return json({ ok: true, calendars: [] });
            }
            note('Demo: a real site would add this booking to your calendar.');
            return json({ ok: true, skipped: true });
        }
        if (/ical-proxy\.php/.test(url)) {
            return new Response('Calendar sync is turned off in the demo.', { status: 503 });
        }
        return realFetch(input, init);
    };

    // ── Banner and notes ─────────────────────────────────────────────────────
    const style = document.createElement('style');
    style.textContent = `
      .gm-demo-bar{position:sticky;top:0;z-index:9999;display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;justify-content:center;
        padding:.55rem 1rem;background:var(--primary-dark,#1A2E1A);color:#fff;font:600 .82rem/1.4 Lato,system-ui,sans-serif;text-align:center}
      .gm-demo-bar a,.gm-demo-bar button{color:var(--accent-light,#E0B070);font:inherit;background:none;border:0;padding:.35rem .2rem;cursor:pointer;text-decoration:underline}
      @media (max-width:600px){.gm-demo-bar{gap:0 .75rem;padding:.35rem .75rem;font-size:.75rem}}
      .gm-demo-bar a:focus-visible,.gm-demo-bar button:focus-visible{outline:2px solid var(--accent-light,#E0B070);outline-offset:2px;border-radius:3px}
      .gm-demo-note{position:fixed;left:50%;bottom:1.25rem;transform:translateX(-50%);z-index:10000;max-width:min(92vw,30rem);
        padding:.7rem 1rem;border-radius:8px;background:var(--primary,#2D4A2B);color:#fff;font:.85rem/1.4 Lato,system-ui,sans-serif;
        box-shadow:0 6px 24px rgba(0,0,0,.25);text-align:center}
    `;
    document.head.appendChild(style);

    // Notes that arrive while one is showing are appended to it, not swapped in.
    let noteTimer;
    let noteLines = [];
    function note(text) {
        let el = document.querySelector('.gm-demo-note');
        if (!el) {
            el = document.createElement('div');
            el.className = 'gm-demo-note';
            el.setAttribute('role', 'status');
            document.body.appendChild(el);
        }
        if (el.hidden) noteLines = [];
        if (!noteLines.includes(text)) noteLines.push(text);
        el.textContent = noteLines.join(' ');
        el.hidden = false;
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => { el.hidden = true; noteLines = []; }, 4500);
    }

    function addBanner() {
        const isAdmin = /admin\.html$/.test(location.pathname);
        const bar = document.createElement('div');
        bar.className = 'gm-demo-bar';
        bar.setAttribute('role', 'region');
        bar.setAttribute('aria-label', 'Demo notice');
        const msg = document.createElement('span');
        msg.textContent = isAdmin
            ? 'GroveMinder demo admin — no login needed. Changes stay in this browser.'
            : 'GroveMinder demo — a fictional business. Changes stay in this browser.';
        const link = document.createElement('a');
        link.href = isAdmin ? './' : 'admin.html';
        link.textContent = isAdmin ? 'View the public site →' : 'Try the admin panel →';
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Reset demo';
        reset.addEventListener('click', resetDemo);
        bar.append(msg, link, reset);
        document.body.prepend(bar);
        // The pages offset their fixed and sticky headers by this height so the bar never covers them.
        const setBarHeight = () => document.documentElement.style.setProperty('--gm-bar-h', bar.offsetHeight + 'px');
        setBarHeight();
        if (window.ResizeObserver) new ResizeObserver(setBarHeight).observe(bar);
    }
    // Both pages load this script at the end of <body>, so the body is already there.
    addBanner();
})();
