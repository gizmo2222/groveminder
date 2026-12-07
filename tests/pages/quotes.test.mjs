// B33b: quote reply to a rate request. The rates form saves the request as quotes/<token>
// and sends the token to the mailer; the admin Quotes tab lists requests, open and accepted
// quotes, sends quote_offer, deletes, and opens admin.html#quote=<id>.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, fill, click, submit, demoData, toastText, DEMO_PREFIX } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const DAY = 86400e3;
const T0 = new Date(NOW).getTime();
const TOKEN = /^[A-Za-z0-9]{20}$/;

// ── newToken() ──────────────────────────────────────────────────

test('B33b: newToken() is 20 characters from [A-Za-z0-9], different each time', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const seen = new Set(), chars = new Set();
    for (let i = 0; i < 300; i++) {
        const t = page.window.newToken();
        assert.match(t, TOKEN);
        seen.add(t);
        for (const c of t) chars.add(c);
    }
    assert.equal(seen.size, 300);
    assert.ok(chars.size > 55, 'the whole alphabet is used: ' + chars.size);
    page.close();
});

test('B33b: newToken() drops bytes from 248 up and maps the rest mod 62', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const bytes = [248, 255, 0, 61, 62, 247, 25, 26, 51, 52];
    page.window.crypto.getRandomValues = arr => {
        for (let i = 0; i < arr.length; i++) arr[i] = bytes[i % bytes.length];
        return arr;
    };
    // per 32-byte draw: A 9 A 9 Z a z 0, then repeat (248 and 255 dropped)
    assert.equal(page.window.newToken(), 'A9A9Zaz0A9A9Zaz0A9A9');
    page.close();
});

// ── public rates form ───────────────────────────────────────────

async function openIndex(opts = {}) {
    const page = await loadPage('index.html', { now: NOW, ...opts });
    const D = page.window.Date, orig = D.now.bind(D);
    D.now = () => orig() + 5000;
    const calls = [];
    const prev = page.window.fetch;
    page.window.fetch = async (u, init) => { if (/mailer/.test(u)) calls.push(JSON.parse(init.body)); return prev(u, init); };
    page.window.performance.now = () => 5000;
    return { page, calls };
}
const fillRates = page => {
    fill(page, '#ra-name', 'Rob <b>');
    fill(page, '#ra-email', 'rob@x.org');
    fill(page, '#ra-service', page.$$('#ra-service option').find(o => o.value).value);
    fill(page, '#ra-details', 'Weekly');
};

test('B33b: the rates submit saves the request under a new token and sends that id', async () => {
    const { page, calls } = await openIndex();
    fillRates(page);
    const service = page.$('#ra-service').value;
    submit(page, '#ratesForm');
    await page.settle(10);
    const quotes = demoData(page, 'quotes');
    const ids = Object.keys(quotes).filter(id => !id.startsWith('Demo'));
    assert.equal(ids.length, 1);
    assert.match(ids[0], TOKEN);
    const q = quotes[ids[0]];
    assert.deepEqual(Object.keys(q).sort(), ['createdAt', 'details', 'email', 'name', 'service', 'status']);
    assert.equal(q.status, 'requested');
    assert.equal(q.name, 'Rob <b>');
    assert.equal(q.service, service);
    assert.equal(typeof q.createdAt, 'number');
    const rates = calls.filter(c => c.form === 'rates');
    assert.equal(rates.length, 1);
    assert.equal(rates[0].id, ids[0]);
    assert.deepEqual(rates[0].vars, { name: 'Rob <b>', email: 'rob@x.org', service, details: 'Weekly' });
    assert.equal(page.$('#ratesSuccess').style.display, 'block');
    page.close();
});

test('B33b: empty details are left out of the request', async () => {
    const { page } = await openIndex();
    fillRates(page);
    fill(page, '#ra-details', '');
    submit(page, '#ratesForm');
    await page.settle(10);
    const q = Object.entries(demoData(page, 'quotes')).find(([id]) => !id.startsWith('Demo'))[1];
    assert.equal('details' in q, false);
    page.close();
});

test('B33b: a failed request write still mails, without an id', async () => {
    const { page, calls } = await openIndex({
        beforeApp: win => {
            const d = win.firebase.firestore(), o = d.collection.bind(d);
            d.collection = n => { const c = o(n); if (n === 'quotes') c.doc = () => ({ set: async () => { throw new Error('denied'); } }); return c; };
        },
    });
    fillRates(page);
    submit(page, '#ratesForm');
    await page.settle(10);
    const rates = calls.filter(c => c.form === 'rates');
    assert.equal(rates.length, 1);
    assert.equal('id' in rates[0], false);
    assert.equal(page.$('#ratesSuccess').style.display, 'block');
    page.close();
});

test('B33b: a bot-looking rates submit writes no request', async () => {
    const { page, calls } = await openIndex();
    fillRates(page);
    page.$('#ratesForm input[name="website"]').value = 'spam';
    submit(page, '#ratesForm');
    await page.settle(10);
    assert.deepEqual(Object.keys(demoData(page, 'quotes')).filter(id => !id.startsWith('Demo')), []);
    assert.equal(calls.filter(c => c.form === 'rates').length, 0);
    page.close();
});

// ── admin Quotes tab ────────────────────────────────────────────

const QR = 'Req00000000000000001', QO = 'Open0000000000000002', QX = 'Expd0000000000000003', QA = 'Acpt0000000000000004';
const QUOTES = {
    [QR]: { name: 'Rae <img src=x onerror=alert(1)>', email: 'rae@example.com', service: 'Pruning', details: 'Two <b>trees</b>', status: 'requested', createdAt: T0 - DAY },
    [QO]: { name: 'Oli', email: 'oli@example.com', service: 'Mowing', status: 'open', price: '$90', note: 'Weekly rate', createdAt: T0 - 2 * DAY, quotedAt: T0 - DAY, expiresAt: T0 + 5 * DAY },
    [QX]: { name: 'Exa', email: 'exa@example.com', service: 'Mowing', status: 'open', price: '$70', createdAt: T0 - 30 * DAY, expiresAt: T0 - DAY },
    [QA]: { name: 'Ace', email: 'ace@example.com', service: 'Hedges', status: 'accepted', price: '$200', acceptedDate: '2026-03-20', bookingId: 'bk1', createdAt: T0 - 3 * DAY },
};

function netHook(state) {
    return win => {
        const prev = win.fetch;
        win.fetch = async (url, init) => {
            if (!/mailer\.php/.test(String(url))) return prev(url, init);
            const body = JSON.parse(init.body);
            if (body.form === 'cron_status' || body.form === 'busy_dates') return prev(url, init);
            state.calls.push(body);
            if (state.fail) return new win.Response(JSON.stringify({ ok: false, error: 'mail() failed' }), { status: 500 });
            return prev(url, init);
        };
        if (state.beforeApp) state.beforeApp(win);
    };
}
async function openAdmin(opts = {}, state = { calls: [] }) {
    const { quotes = QUOTES, ...rest } = opts;
    const page = await loadPage('admin.html', { now: NOW, seed: { quotes, bookings: { bk1: { name: 'Ace', status: 'pending', createdAt: T0 } } }, beforeApp: netHook(state), ...rest });
    await page.settle(20);
    return { page, state };
}
async function openTab(page) {
    click(page, '[data-tab="quotes"]');
    await page.settle(10);
}
const card = (page, id) => page.$$('.quote-card').find(c => c.dataset.id === id);

test('B33b: the Quotes tab sits after Calendar and lists requests, open and accepted quotes', async () => {
    const { page } = await openAdmin();
    assert.deepEqual(page.$$('.tab-btn').map(b => b.dataset.tab).slice(0, 3), ['settings', 'calendar', 'quotes']);
    await openTab(page);
    assert.ok(page.$('#tab-quotes').classList.contains('active'));
    const ids = sel => page.$$(sel + ' .quote-card').map(c => c.dataset.id);
    assert.deepEqual(ids('#quotes-requested'), [QR]);
    assert.deepEqual(ids('#quotes-open'), [QO, QX], 'newest first');
    assert.deepEqual(ids('#quotes-accepted'), [QA]);
    const req = card(page, QR);
    assert.ok(req.querySelector('.qt-price') && req.querySelector('.qt-note') && req.querySelector('.qt-days'));
    assert.equal(req.querySelector('.qt-days').value, '14');
    assert.ok(req.querySelector('.qt-send') && req.querySelector('.qt-delete'));
    const open = card(page, QO);
    assert.match(open.textContent, /\$90 · good until Mar 20/);
    assert.ok(open.querySelector('.qt-resend') && open.querySelector('.qt-delete'));
    assert.equal(open.querySelector('.booking-badge.declined'), null);
    const old = card(page, QX);
    assert.equal(old.querySelector('.booking-badge.declined').textContent, 'Expired');
    assert.match(old.textContent, /expired Mar 14/);
    const acc = card(page, QA);
    assert.match(acc.textContent, /\$200 · accepted for 2026-03-20/);
    assert.equal(acc.querySelector('a.qt-booking').getAttribute('href'), '#booking=bk1');
    assert.equal(acc.querySelector('button'), null, 'read-only');
    page.close();
});

test('B33b: visitor text on a quote card is escaped', async () => {
    const { page } = await openAdmin();
    await openTab(page);
    const req = card(page, QR);
    assert.equal(req.querySelector('img'), null);
    assert.equal(req.querySelector('b'), null);
    assert.match(req.textContent, /Rae <img src=x onerror=alert\(1\)>/);
    assert.match(req.textContent, /Two <b>trees<\/b>/);
    page.close();
});

test('B33b: an accepted quote with a bad booking id gets no link', async () => {
    const { page } = await openAdmin({ quotes: { [QA]: { ...QUOTES[QA], bookingId: 'x" onclick="y' } } });
    await openTab(page);
    assert.equal(card(page, QA).querySelector('a'), null);
    page.close();
});

test('B33b: Send quote writes price, note, expiry and status, then posts quote_offer', async () => {
    const { page, state } = await openAdmin();
    await openTab(page);
    const c = card(page, QR);
    fill(page, `[id="qt-${QR}-price"]`, '  $120  ');
    fill(page, `[id="qt-${QR}-note"]`, 'Bulbs included.');
    fill(page, `[id="qt-${QR}-days"]`, '10');
    click(page, c.querySelector('.qt-send'));
    await page.settle(20);
    const q = demoData(page, 'quotes')[QR];
    assert.equal(q.status, 'open');
    assert.equal(q.price, '$120');
    assert.equal(q.note, 'Bulbs included.');
    assert.ok(Math.abs(q.expiresAt - (T0 + 10 * DAY)) < 60e3, 'expires 10 days on');
    assert.equal(typeof q.quotedAt, 'number');
    assert.equal(q.details, 'Two <b>trees</b>', 'the request is kept');
    const sent = state.calls.filter(b => b.form === 'quote_offer');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, QR);
    assert.deepEqual(sent[0].vars, {
        name: QUOTES[QR].name, email: 'rae@example.com', service: 'Pruning',
        price: '$120', quoteNote: 'Bulbs included.', validUntil: '2026-03-25',
    });
    assert.deepEqual(page.$$('#quotes-open .quote-card').map(x => x.dataset.id)[0], QR, 'moves to Open Quotes');
    assert.match(toastText(page), /Quote sent/);
    page.close();
});

test('B33b: Send quote checks the price and the days', async () => {
    const { page, state } = await openAdmin();
    await openTab(page);
    const c = card(page, QR);
    click(page, c.querySelector('.qt-send'));
    await page.settle(5);
    assert.match(c.querySelector('.qt-error').textContent, /price/);
    fill(page, `[id="qt-${QR}-price"]`, '$5');
    for (const bad of ['0', '91', '2.5', '']) {
        fill(page, `[id="qt-${QR}-days"]`, bad);
        click(page, c.querySelector('.qt-send'));
        await page.settle(5);
        assert.match(c.querySelector('.qt-error').textContent, /1 to 90/, bad);
    }
    assert.equal(demoData(page, 'quotes')[QR].status, 'requested');
    assert.equal(state.calls.filter(b => b.form === 'quote_offer').length, 0);
    page.close();
});

test('B33b: a failed quote mail leaves the quote open with a note; Resend clears it', async () => {
    const state = { calls: [], fail: true };
    const { page } = await openAdmin({}, state);
    await openTab(page);
    fill(page, `[id="qt-${QR}-price"]`, '$120');
    click(page, card(page, QR).querySelector('.qt-send'));
    await page.settle(20);
    assert.equal(demoData(page, 'quotes')[QR].status, 'open');
    assert.match(card(page, QR).textContent, /Mail not sent, try again/);
    state.fail = false;
    click(page, card(page, QR).querySelector('.qt-resend'));
    await page.settle(20);
    const sent = state.calls.filter(b => b.form === 'quote_offer');
    assert.equal(sent.length, 2);
    assert.equal(sent[1].vars.price, '$120');
    assert.doesNotMatch(card(page, QR).textContent, /Mail not sent/);
    page.close();
});

test('B33b: Resend posts the stored quote again', async () => {
    const { page, state } = await openAdmin();
    await openTab(page);
    click(page, card(page, QO).querySelector('.qt-resend'));
    await page.settle(20);
    const sent = state.calls.filter(b => b.form === 'quote_offer');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, QO);
    assert.deepEqual(sent[0].vars, { name: 'Oli', email: 'oli@example.com', service: 'Mowing', price: '$90', quoteNote: 'Weekly rate', validUntil: '2026-03-20' });
    page.close();
});

test('B33b: Delete asks first, then removes the quote', async () => {
    const { page } = await openAdmin();
    await openTab(page);
    click(page, card(page, QR).querySelector('.qt-delete'));
    assert.ok(card(page, QR).querySelector('.qt-delete-yes'));
    click(page, card(page, QR).querySelector('.qt-delete-cancel'));
    assert.ok(card(page, QR).querySelector('.qt-send'), 'cancel restores the buttons');
    assert.ok(demoData(page, 'quotes')[QR]);
    click(page, card(page, QR).querySelector('.qt-delete'));
    click(page, card(page, QR).querySelector('.qt-delete-yes'));
    await page.settle(10);
    assert.equal(demoData(page, 'quotes')[QR], undefined);
    assert.equal(card(page, QR), undefined);
    assert.match(page.$('#quotes-requested').textContent, /None/);
    page.close();
});

test('B33b: admin.html#quote=<id> opens the tab and highlights the card', async () => {
    const { page } = await openAdmin({ hash: '#quote=' + QO });
    assert.ok(page.$('#tab-quotes').classList.contains('active'));
    assert.deepEqual(page.$$('.quote-card.bk-flash').map(c => c.dataset.id), [QO]);
    assert.equal(page.window.location.hash, '', 'the hash is cleared');
    page.close();
});

test('B33b: a #quote= link for a missing quote says so; a malformed one is ignored', async () => {
    let r = await openAdmin({ hash: '#quote=Miss0000000000000009' });
    assert.ok(r.page.$('#tab-quotes').classList.contains('active'));
    assert.match(toastText(r.page), /Quote not found/);
    r.page.close();
    r = await openAdmin({ hash: '#quote=short' });
    assert.equal(r.page.$('#tab-quotes').classList.contains('active'), false);
    r.page.close();
});

test('B33b: a list read failure says to redeploy the rules', async () => {
    const { page } = await openAdmin({}, {
        calls: [],
        beforeApp: win => {
            const d = win.firebase.firestore(), o = d.collection.bind(d);
            d.collection = n => { const c = o(n); if (n === 'quotes') c.orderBy = () => ({ limit: () => ({ get: async () => { throw new Error('Missing or insufficient permissions.'); } }) }); return c; };
        },
    });
    await openTab(page);
    assert.match(page.$('#quotes-requested').textContent, /redeploy the Firestore rules/);
    assert.equal(page.$$('.quote-card').length, 0);
    page.close();
});

test('B33b: the template editor has quote_offer and rates_admin offers {requestLink}', async () => {
    const { page } = await openAdmin();
    const types = page.eval('EMAIL_TEMPLATE_TYPES');
    assert.ok(types.some(t => t.key === 'quote_offer'));
    assert.match(types.find(t => t.key === 'rates_admin').hint, /\{requestLink\}/);
    page.close();
});

// ── B33c: the visitor accepts a quote from its link ─────────────

const AQ = 'Ac3ptQu0teAb3dEf6hIj';
// Offered days around NOW (2026-03-15): one past, one a morning part-day, one busy
const ACCEPT_SEED = (quote, extra = {}) => ({
    config: { settings: {
        availableDates: ['2026-03-14', '2026-03-16', '2026-03-17', '2026-03-18', '2026-03-20'],
        availableParts: { '2026-03-17': 'am' },
        services: [{ name: 'Seasonal Planting', desc: 'x', icon: '🌷' }],
    } },
    busy: { feed: { host: 'cal.example.test', dates: ['2026-03-18'], importedAt: 1 } },
    quotes: quote ? { [AQ]: quote } : {},
    ...extra,
});
const OPEN_Q = (over = {}) => ({
    name: 'Lee M.', email: 'lee@x.org', service: 'Seasonal Planting', status: 'open', price: '$140',
    note: 'Bulbs included.', createdAt: T0 - 3 * DAY, quotedAt: T0 - 2 * DAY, expiresAt: T0 + 5 * DAY, ...over,
});
async function openQuote(quote, opts = {}) {
    const { seed, hash = '#quote=' + AQ, ...rest } = opts;
    const { page, calls } = await openIndex({ hash, seed: seed || ACCEPT_SEED(quote), ...rest });
    await page.settle(20);
    return { page, calls };
}
const optionValues = page => page.$$('#qt-date option').map(o => o.value);

test('B33c: an open quote shows its facts, the open days and Accept, with focus on the heading', async () => {
    const { page } = await openQuote(OPEN_Q());
    assert.equal(page.$('#quote').hidden, false);
    assert.equal(page.$('#quoteTitle').textContent, 'Your quote');
    assert.equal(page.window.document.activeElement, page.$('#quoteTitle'));
    const facts = page.$('#quoteBody').textContent;
    for (const s of ['Seasonal Planting', '$140', 'Bulbs included.', 'Good until', 'Mar 20']) assert.ok(facts.includes(s), s);
    assert.equal(page.$('#quoteForm').hidden, false);
    assert.equal(page.$('#qt-accept').textContent, 'Accept quote');
    assert.deepEqual(optionValues(page), ['', '2026-03-16', '2026-03-17', '2026-03-20'], 'no past or busy day');
    assert.match(page.$$('#qt-date option')[2].textContent, /Morning/);
    assert.equal(page.$('#qt-no-dates').hidden, true);
    assert.equal(page.$('#qt-date').required, true);
    assert.equal(page.$('#quoteForm input[name="website"]').getAttribute('tabindex'), '-1');
    page.close();
});

test('B33c: the date list stops at 60 open days', async () => {
    const dates = Array.from({ length: 70 }, (_, i) => new Date(T0 + (i + 1) * DAY).toLocaleDateString('en-CA'));
    const seed = ACCEPT_SEED(OPEN_Q());
    seed.config.settings.availableDates = dates;
    seed.busy.feed.dates = [];
    const { page } = await openQuote(null, { seed });
    assert.equal(optionValues(page).length, 61);
    assert.equal(optionValues(page)[60], dates[59]);
    page.close();
});

test('B33c: no open days says so', async () => {
    const seed = ACCEPT_SEED(OPEN_Q());
    seed.config.settings.availableDates = ['2026-03-01'];
    const { page } = await openQuote(null, { seed });
    assert.equal(page.$('#qt-no-dates').hidden, false);
    assert.match(page.$('#qt-no-dates').textContent, /No open days/);
    page.close();
});

test('B33c: an accepted quote says for which date, with no form', async () => {
    const { page } = await openQuote(OPEN_Q({ status: 'accepted', acceptedDate: '2026-03-16', bookingId: 'x' }));
    assert.equal(page.$('#quoteTitle').textContent, 'Quote accepted');
    assert.match(page.$('#quoteBody').textContent, /Already accepted for Mar 16\./);
    assert.equal(page.$('#quoteForm').hidden, true);
    page.close();
});

test('B33c: an expired, missing or still-requested quote points at the rates form', async () => {
    for (const q of [OPEN_Q({ expiresAt: T0 - DAY }), null, OPEN_Q({ status: 'requested', price: undefined, expiresAt: undefined })]) {
        const { page } = await openQuote(q);
        assert.equal(page.$('#quote').hidden, false);
        assert.equal(page.$('#quoteTitle').textContent, 'This quote is not open');
        assert.equal(page.$('#quoteBody a').getAttribute('href'), '#rates');
        assert.equal(page.$('#quoteForm').hidden, true);
        assert.ok(!page.$('#quoteBody').textContent.includes('$140'));
        page.close();
    }
});

test('B33c: a malformed #quote= id is ignored', async () => {
    for (const hash of ['#quote=short', '#quote=' + AQ + 'x', '#quote=' + AQ.slice(0, 19) + '-', '#quote=']) {
        const { page } = await openQuote(OPEN_Q(), { hash });
        assert.equal(page.$('#quote').hidden, true, hash);
        page.close();
    }
});

test('B33c: quote text is escaped', async () => {
    const x = '<img src=x onerror="window.__x=1">';
    const { page } = await openQuote(OPEN_Q({ service: x, price: x, note: x }));
    assert.equal(page.$('#quoteBody img'), null);
    assert.ok(page.$('#quoteBody').textContent.includes('<img src=x'));
    assert.equal(page.window.__x, undefined);
    page.close();
});

async function accept(page, date) {
    fill(page, '#qt-date', date);
    submit(page, '#quoteForm');
    await page.settle(20);
}

test('B33c: Accept writes the booking and the quote update in one batch, then mails only the id', async () => {
    const { page, calls } = await openQuote(OPEN_Q());
    await accept(page, '2026-03-17');
    const bookings = Object.entries(demoData(page, 'bookings'));
    assert.equal(bookings.length, 1);
    const [bid, b] = bookings[0];
    assert.deepEqual(Object.keys(b).sort(), ['createdAt', 'date', 'email', 'name', 'part', 'price', 'quoteId', 'service', 'status']);
    assert.deepEqual({ ...b, createdAt: 0 }, { name: 'Lee M.', email: 'lee@x.org', service: 'Seasonal Planting', date: '2026-03-17', part: 'am', quoteId: AQ, price: '$140', status: 'pending', createdAt: 0 });
    assert.equal(typeof b.createdAt, 'number');
    const q = demoData(page, 'quotes')[AQ];
    assert.equal(q.status, 'accepted');
    assert.equal(q.bookingId, bid);
    assert.equal(q.acceptedDate, '2026-03-17');
    assert.equal(typeof q.acceptedAt, 'number');
    assert.equal(q.price, '$140', 'the rest of the quote is unchanged');
    const mail = calls.filter(c => c.form === 'quote_accepted');
    assert.equal(mail.length, 1);
    assert.deepEqual(Object.keys(mail[0]).sort(), ['elapsed', 'form', 'quote', 'website']);
    assert.equal(mail[0].quote, AQ);
    assert.equal(mail[0].website, '');
    assert.equal(page.$('#quoteForm').hidden, true);
    assert.match(page.$('#quoteSuccess').textContent, /Mar 17/);
    assert.equal(page.$('#quoteSuccess').style.display, 'block');
    page.close();
});

test('B33c: an all-day date puts no part on the booking', async () => {
    const { page } = await openQuote(OPEN_Q());
    await accept(page, '2026-03-16');
    const b = Object.values(demoData(page, 'bookings'))[0];
    assert.equal(b.date, '2026-03-16');
    assert.equal('part' in b, false);
    page.close();
});

test('B33c: no date picked writes nothing', async () => {
    const { page, calls } = await openQuote(OPEN_Q());
    submit(page, '#quoteForm');
    await page.settle(20);
    assert.deepEqual(demoData(page, 'bookings'), {});
    assert.equal(calls.filter(c => c.form === 'quote_accepted').length, 0);
    assert.ok(page.$('#quoteForm .field-error'));
    page.close();
});

test('B33c: a filled honeypot writes nothing and mails nothing', async () => {
    const { page, calls } = await openQuote(OPEN_Q());
    page.$('#quoteForm input[name="website"]').value = 'spam';
    await accept(page, '2026-03-16');
    assert.deepEqual(demoData(page, 'bookings'), {});
    assert.equal(demoData(page, 'quotes')[AQ].status, 'open');
    assert.equal(calls.filter(c => c.form === 'quote_accepted').length, 0);
    page.close();
});

test('B33c: a refused batch writes nothing, says so and sends no mail', async () => {
    const { page, calls } = await openQuote(OPEN_Q());
    page.window.localStorage.setItem(DEMO_PREFIX + 'quotes', '{}');   // the update now fails
    await accept(page, '2026-03-16');
    assert.deepEqual(demoData(page, 'bookings'), {}, 'all or nothing');
    assert.ok(page.$('#quoteForm .send-error'));
    assert.equal(calls.filter(c => c.form === 'quote_accepted').length, 0);
    page.close();
});

test('B33c: the demo seed quote can be accepted', async () => {
    const page0 = await loadPage('index.html', { now: NOW, hash: '#quote=DemoQuote00000000002' });
    await page0.settle(20);
    assert.equal(page0.$('#quoteTitle').textContent, 'Your quote');
    assert.ok(page0.$$('#qt-date option').length > 1);
    page0.close();
});

// ── B33c: admin booking card and CSV ────────────────────────────

test('B33c admin: a booking from a quote shows "Quoted <price>", escaped', async () => {
    const page = await loadPage('admin.html', { now: NOW, seed: { bookings: {
        q1: { name: 'Lee', email: 'lee@x.org', service: 'S', date: '2026-03-20', status: 'pending', createdAt: T0, quoteId: AQ, price: '$140' },
        q2: { name: 'Eve', email: 'e@x.org', service: 'S', date: '2026-03-20', status: 'pending', createdAt: T0 - 1, quoteId: AQ, price: '<b>$1</b>' },
        n1: { name: 'Ann', email: 'a@x.org', service: 'S', date: '2026-03-20', status: 'pending', createdAt: T0 - 2 },
    } } });
    await page.settle(20);
    await page.window.loadBookings();
    const badge = id => page.$(`.booking-card[data-id="${id}"] .booking-badge.quoted`)?.textContent ?? null;
    assert.equal(badge('q1'), 'Quoted $140');
    assert.equal(badge('q2'), 'Quoted <b>$1</b>');
    assert.equal(badge('n1'), null);
    assert.equal(page.$('.booking-card b'), null);
    page.close();
});

test('B33c admin: the bookings CSV has price and quoteId after part', async () => {
    const blobs = [];
    const page = await loadPage('admin.html', { now: NOW, seed: { bookings: {
        q1: { name: 'Lee', service: 'S', date: '2026-03-20', status: 'pending', createdAt: T0, part: 'am', quoteId: AQ, price: '$140' },
    } }, beforeApp: w => {
        w.URL.createObjectURL = blob => { blobs.push(blob); return 'blob:x'; };
        w.URL.revokeObjectURL = () => {};
        w.HTMLAnchorElement.prototype.click = () => {};
    } });
    await page.settle(20);
    click(page, '#exportBookingsBtn');
    await page.settle(20);
    const lines = Buffer.from(await blobs.at(-1).arrayBuffer()).toString('utf8').split('\r\n');
    assert.ok(lines[0].endsWith('"part","price","quoteId"'), lines[0]);
    assert.ok(lines[1].endsWith(`"am","$140","${AQ}"`), lines[1]);
    page.close();
});
