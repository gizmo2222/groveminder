// B33b: quote reply to a rate request. The rates form saves the request as quotes/<token>
// and sends the token to the mailer; the admin Quotes tab lists requests, open and accepted
// quotes, sends quote_offer, deletes, and opens admin.html#quote=<id>.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, fill, click, submit, demoData, toastText } from './harness.mjs';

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
