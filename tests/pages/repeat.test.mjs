// B31: recurring booking requests. A service marked repeatable shows "How often?" on the
// booking form; the choice is saved on the booking, shown on the admin card, exported in
// the CSV and sent to the mailer and cal-push.php.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadPage, fill, click, submit, demoData, ROOT } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const TEMPLATES = readFileSync(path.join(ROOT, 'email-templates.json'), 'utf8');

const SERVICES = [
    { id: 's1', icon: 'M', name: 'Mowing', desc: 'Cut', active: true, repeatable: true },
    { id: 's2', icon: 'H', name: 'Hedges', desc: 'Trim', active: true },
    { id: 's3', icon: 'T', name: 'Tidy', desc: 'Tidy', active: true, repeatable: 'yes' },
];
const settings = (over = {}) => ({
    email: 'hello@example.com', availableDates: ['2026-03-20'], theme: 'grove',
    services: SERVICES, faq: [], testimonials: [], ...over,
});

async function openIndex(over = {}, config = undefined) {
    const page = await loadPage('index.html', { now: NOW, seed: { config: { settings: settings(over) } }, ...(config ? { config } : {}) });
    const D = page.window.Date, orig = D.now.bind(D);
    D.now = () => orig() + 5000;   // past the 3 s bot check
    const calls = [];
    const prev = page.window.fetch;
    page.window.fetch = async (u, init) => { calls.push(JSON.parse(init.body)); return prev(u, init); };
    return { page, calls };
}
const repeatShown = page => !page.$('#b-repeat-wrap').hidden;
function fillBooking(page, service = 'Mowing') {
    fill(page, '#b-name', 'Jane Smith');
    fill(page, '#b-email', 'jane@email.com');
    fill(page, '#b-service', service);
    fill(page, '#b-date', '2026-03-20');
}
const saved = page => Object.values(demoData(page, 'bookings'));

// ── booking form ────────────────────────────────────────────────

test('B31: "How often?" shows only for a repeatable service', async () => {
    const { page } = await openIndex();
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.equal(repeatShown(page), false, 'no service selected');
    fill(page, '#b-service', 'Mowing');
    assert.equal(repeatShown(page), true);
    assert.equal(page.$('label[for="b-repeat"]').textContent, 'How often?');
    assert.deepEqual(page.$$('#b-repeat option').map(o => [o.value, o.textContent]), [
        ['', 'Just once'], ['weekly', 'Every week'], ['fortnightly', 'Every two weeks'], ['monthly', 'Every month'],
    ]);
    fill(page, '#b-repeat', 'weekly');
    fill(page, '#b-service', 'Hedges');
    assert.equal(repeatShown(page), false, 'a service without repeatable');
    assert.equal(page.$('#b-repeat').value, '', 'hiding clears the choice');
    fill(page, '#b-service', 'Tidy');
    assert.equal(repeatShown(page), false, 'only repeatable: true counts');
    fill(page, '#b-service', 'Other');
    assert.equal(repeatShown(page), false);
    page.close();
});

test('B31: the wording comes from siteCopy keys', async () => {
    const { page } = await openIndex({}, { copy: { repeatLabel: 'Wie oft?', repeatWeekly: 'Jede Woche' } });
    assert.equal(page.$('#b-repeat-label').textContent, 'Wie oft?');
    assert.equal(page.$('#b-repeat option[value="weekly"]').textContent, 'Jede Woche');
    assert.equal(page.$('#b-repeat option[value="monthly"]').textContent, 'Every month');
    page.close();
});

test('B31: a chosen repeat is saved and sent to the mailer; the reset hides the select', async () => {
    const { page, calls } = await openIndex();
    fillBooking(page);
    fill(page, '#b-repeat', 'fortnightly');
    submit(page, '#bookingForm');
    await page.settle();
    const rows = saved(page);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].repeat, 'fortnightly');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].vars.repeat, 'fortnightly');
    assert.equal(page.$('#b-service').value, '');
    assert.equal(repeatShown(page), false, 'reset hides it again');
    assert.equal(page.$('#b-repeat').value, '');
    page.close();
});

test('B31: "Just once" or a non-repeatable service saves and sends no repeat', async () => {
    const { page, calls } = await openIndex();
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    fillBooking(page, 'Hedges');
    page.$('#b-repeat').value = 'weekly';   // set behind a hidden select: still a one-off
    submit(page, '#bookingForm');
    await page.settle();
    const rows = saved(page);
    assert.equal(rows.length, 2);
    assert.ok(rows.every(r => !('repeat' in r)));
    assert.ok(calls.every(c => !('repeat' in c.vars)));
    page.close();
});

test('B31: the demo offers repeat visits for Lawn Care only', async () => {
    const page = await loadPage('index.html', { now: NOW });
    fill(page, '#b-service', 'Lawn Care');
    assert.equal(repeatShown(page), true);
    fill(page, '#b-service', 'Garden Tidy-Up');
    assert.equal(repeatShown(page), false);
    page.close();
});

// ── admin ───────────────────────────────────────────────────────

const calls = [];
async function openAdmin(opts = {}) {
    calls.length = 0;
    const page = await loadPage('admin.html', {
        now: NOW,
        fetch: async (url, init) => {
            if (String(url).endsWith('email-templates.json')) return new Response(TEMPLATES, { status: 200, headers: { 'Content-Type': 'application/json' } });
            throw new TypeError('network disabled in tests: ' + url);
        },
        beforeApp: w => {
            const prev = w.fetch;
            w.fetch = async (url, init) => {
                if (/(cal-push|mailer)\.php/.test(String(url))) {
                    const body = JSON.parse(init.body);
                    if (body.form !== 'cron_status' && body.form !== 'busy_dates') {
                        calls.push({ url: String(url), body });
                        return new w.Response(JSON.stringify({ ok: true }), { status: 200 });
                    }
                }
                return prev(url, init);
            };
            opts.beforeApp?.(w);
        },
        ...Object.fromEntries(Object.entries(opts).filter(([k]) => k !== 'beforeApp')),
    });
    page.window.confirm = () => true;
    await page.settle(100);
    return page;
}
const svcRows = page => page.$$('#services-list .service-row');
const saveAdmin = async page => { click(page, '#saveBtn'); await page.settle(100); };
const pubServices = page => demoData(page, 'config').settings.services;

test('B31 admin: "Offer repeat visits" round-trips through save, saved only when ticked', async () => {
    const page = await openAdmin();
    assert.deepEqual(page.errors.map(e => e.message), []);
    const boxes = svcRows(page).map(r => r.querySelector('.svc-repeat'));
    const lawn = svcRows(page).findIndex(r => r.querySelector('.svc-name').value === 'Lawn Care');
    assert.ok(lawn >= 0);
    assert.equal(boxes[lawn].checked, true, 'the demo Lawn Care is repeatable');
    assert.equal(boxes[0].checked, false);
    assert.match(boxes[0].closest('label').textContent, /Offer repeat visits/);
    boxes[0].checked = true;
    boxes[lawn].checked = false;
    await saveAdmin(page);
    const pub = pubServices(page);
    assert.equal(pub[0].repeatable, true);
    assert.equal('repeatable' in pub[lawn], false, 'unticked: no key');
    assert.equal('repeatable' in pub[1], false);
    // a fresh load of the saved settings shows the same boxes
    const ls = page.window.localStorage, storage = {};
    for (let i = 0; i < ls.length; i++) storage[ls.key(i)] = ls.getItem(ls.key(i));
    const fresh = await openAdmin({ storage });
    assert.equal(svcRows(fresh)[0].querySelector('.svc-repeat').checked, true);
    assert.equal(svcRows(fresh)[lawn].querySelector('.svc-repeat').checked, false);
    fresh.close();
    page.close();
});

test('B31 admin: publicService keeps repeatable, also with a hidden rate', async () => {
    const page = await openAdmin();
    const plain = v => JSON.parse(JSON.stringify(v));
    assert.deepEqual(plain(page.window.publicService({ name: 'A', repeatable: true, rate: { public: false, base: '9' } })), { name: 'A', repeatable: true });
    assert.equal(page.window.publicService({ name: 'B', repeatable: true, rate: { public: true } }).repeatable, true);
    page.close();
});

const B = (extra = {}) => ({
    name: 'Ann', email: 'ann@example.com', service: 'Mowing', date: '2026-04-02', time: '9:00', notes: 'gate',
    status: 'pending', createdAt: 1000, ...extra,
});

test('B31 admin: the booking card shows a repeat badge for the three values only', async () => {
    const seed = { bookings: {
        w: B({ repeat: 'weekly' }), f: B({ repeat: 'fortnightly', createdAt: 990 }), m: B({ repeat: 'monthly', createdAt: 980 }),
        o: B({ createdAt: 970 }), x: B({ repeat: '<b>daily</b>', createdAt: 960 }),
    } };
    const page = await openAdmin({ seed });
    await page.window.loadBookings();
    const badge = id => page.$(`.booking-card[data-id="${id}"] .booking-badge.repeat`)?.textContent ?? null;
    assert.equal(badge('w'), 'Every week');
    assert.equal(badge('f'), 'Every two weeks');
    assert.equal(badge('m'), 'Every month');
    assert.equal(badge('o'), null);
    assert.equal(badge('x'), null, 'an unknown value shows nothing');
    assert.equal(page.$('.booking-card b'), null);
    page.close();
});

test('B31 admin: confirming sends repeat to cal-push.php and the confirmation mail', async () => {
    const seed = { bookings: { w: B({ repeat: 'monthly' }), x: B({ repeat: 'hourly', createdAt: 900 }) }, private: { calendar: { method: 'email', email: 'me@x.com' } } };
    const page = await openAdmin({ seed });
    await page.window.loadBookings();
    click(page, '.booking-card[data-id="w"] .bk-confirm');
    await page.settle(20);
    const push = calls.filter(c => c.url.includes('cal-push'));
    const mail = calls.filter(c => c.url.includes('mailer'));
    assert.equal(push.length, 1);
    assert.equal(push[0].body.booking.repeat, 'monthly');
    assert.equal(mail[0].body.vars.repeat, 'monthly');
    click(page, '.booking-card[data-id="x"] .bk-confirm');
    await page.settle(20);
    assert.equal(calls.filter(c => c.url.includes('cal-push'))[1].body.booking.repeat, '', 'an unknown value is sent as a one-off');
    page.close();
});

test('B31 admin: the template hints and defaults carry {repeat}', async () => {
    const page = await openAdmin();
    const types = page.eval('EMAIL_TEMPLATE_TYPES');
    const t = JSON.parse(TEMPLATES);
    for (const key of ['booking_admin', 'booking_visitor', 'booking_confirmed']) {
        assert.match(types.find(x => x.key === key).hint, /\{repeat\}/, key);
        assert.match(t[key].body, /\{repeat\}/, key);
    }
    page.close();
});

test('B31 admin: the bookings CSV has a repeat column after answers', async () => {
    const state = { blobs: [] };
    const seed = { bookings: { a1: B({ repeat: 'weekly' }), a2: B({ createdAt: 900 }) } };
    const page = await openAdmin({ seed, beforeApp: w => {
        w.URL.createObjectURL = blob => { state.blobs.push(blob); return 'blob:x'; };
        w.URL.revokeObjectURL = () => {};
        w.HTMLAnchorElement.prototype.click = () => {};
    } });
    click(page, '#exportBookingsBtn');
    await page.settle(20);
    const text = Buffer.from(await state.blobs.at(-1).arrayBuffer()).toString('utf8');
    const lines = text.split('\r\n');
    assert.ok(lines[0].includes('"answers","repeat"'), lines[0]);
    assert.ok(lines[1].endsWith('"weekly"') || lines[1].includes('"weekly"'), lines[1]);
    assert.equal(lines[0].split(',').filter(c => c === '"repeat"').length, 1);
    page.close();
});
