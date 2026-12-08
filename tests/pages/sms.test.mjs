// B46c: text reminders, the page side. The booking form shows "Text me a reminder the day
// before" only when config/settings.smsReminders is true; ticking it makes the phone required
// and saves smsOptIn: true. The admin has the switch and a status line from cron_status,
// sends sms: true on Confirm only for an opted-in booking, shows "Text queued" from the reply,
// lists the text template with a body only, and exports smsOptIn after phone.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadPage, fill, click, submit, demoData, ROOT } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const TEMPLATES = readFileSync(path.join(ROOT, 'email-templates.json'), 'utf8');

const settings = (over = {}) => ({
    email: 'hello@example.com', availableDates: ['2026-03-20'], theme: 'grove',
    services: [{ id: 's1', icon: 'M', name: 'Mowing', desc: 'Cut', active: true }], faq: [], testimonials: [], ...over,
});

async function openIndex(over = {}) {
    const page = await loadPage('index.html', { now: NOW, seed: { config: { settings: settings(over) } } });
    const D = page.window.Date, orig = D.now.bind(D);
    D.now = () => orig() + 5000;   // past the 3 s bot check
    const calls = [];
    const prev = page.window.fetch;
    page.window.fetch = async (u, init) => { calls.push(JSON.parse(init.body)); return prev(u, init); };
    return { page, calls };
}
const smsShown = page => !page.$('#b-sms-wrap').hidden;
function fillBooking(page, phone = '') {
    fill(page, '#b-name', 'Jane Smith');
    fill(page, '#b-email', 'jane@email.com');
    fill(page, '#b-phone', phone);
    fill(page, '#b-service', 'Mowing');
    fill(page, '#b-date', '2026-03-20');
}
const saved = page => Object.values(demoData(page, 'bookings'));

// ── booking form ────────────────────────────────────────────────

test('B46c: the text checkbox is hidden by default and shown only for smsReminders === true', async () => {
    for (const [v, want] of [[undefined, false], [false, false], ['true', false], [1, false], [true, true]]) {
        const { page } = await openIndex(v === undefined ? {} : { smsReminders: v });
        assert.deepEqual(page.errors.map(e => e.message), []);
        assert.equal(smsShown(page), want, JSON.stringify(v));
        assert.equal(page.$('#b-sms-label').textContent, 'Text me a reminder the day before');
        assert.equal(page.$('label[for="b-sms"]'), page.$('#b-sms-label'));
        page.close();
    }
});

test('B46c: the label comes from the smsOptIn copy key', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { copy: { smsOptIn: 'SMS-Erinnerung' } } });
    assert.equal(page.$('#b-sms-label').textContent, 'SMS-Erinnerung');
    page.close();
});

test('B46c: a ticked box makes the phone required; nothing is saved without it', async () => {
    const { page, calls } = await openIndex({ smsReminders: true });
    fillBooking(page);
    page.$('#b-sms').checked = true;
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(saved(page).length, 0);
    assert.equal(calls.length, 0);
    const group = page.$('#b-phone').closest('.form-group');
    assert.ok(group.classList.contains('is-invalid'));
    assert.equal(group.querySelector('.field-error').textContent, 'This field is required.');
    // unticked, the phone stays optional
    page.$('#b-sms').checked = false;
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(saved(page).length, 1);
    assert.equal(page.$('#b-phone').required, false);
    page.close();
});

test('B46c: smsOptIn is saved and sent only when ticked', async () => {
    const { page, calls } = await openIndex({ smsReminders: true });
    fillBooking(page, '555 010 0199');
    page.$('#b-sms').checked = true;
    submit(page, '#bookingForm');
    await page.settle();
    fillBooking(page, '555 010 0199');
    submit(page, '#bookingForm');
    await page.settle();
    const rows = saved(page);
    assert.equal(rows.length, 2);
    assert.equal(rows.filter(r => r.smsOptIn === true).length, 1);
    assert.ok(rows.every(r => r.smsOptIn === true || !('smsOptIn' in r)));
    assert.equal(calls[0].vars.smsOptIn, true);
    assert.ok(!('smsOptIn' in calls[1].vars));
    assert.equal(page.$('#b-sms').checked, false, 'the reset clears the box');
    page.close();
});

test('B46c: a box ticked behind the hidden wrap saves no smsOptIn', async () => {
    const { page, calls } = await openIndex();
    fillBooking(page, '555 010 0199');
    page.$('#b-sms').checked = true;
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(saved(page).length, 1);
    assert.ok(!('smsOptIn' in saved(page)[0]));
    assert.ok(!('smsOptIn' in calls[0].vars));
    page.close();
});

// ── demo answers ────────────────────────────────────────────────

const post = (page, body) => page.window.fetch('mailer.php', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());

test('B46c demo: booking_confirmed answers smsQueued from sms, cron_status has sms', async () => {
    const page = await loadPage('index.html', { now: NOW });
    assert.deepEqual(await post(page, { form: 'booking_confirmed', sms: true }), { ok: true, smsQueued: true });
    assert.deepEqual(await post(page, { form: 'booking_confirmed' }), { ok: true, smsQueued: false });
    assert.deepEqual(await post(page, { form: 'booking_confirmed', sms: 'true' }), { ok: true, smsQueued: false });
    assert.deepEqual((await post(page, { form: 'cron_status' })).sms, { configured: true, sent: 0, failed: 0, waiting: 0 });
    page.close();
});

// ── admin ───────────────────────────────────────────────────────

const calls = [];
async function openAdmin(opts = {}, reply = () => ({ ok: true })) {
    calls.length = 0;
    const page = await loadPage('admin.html', {
        now: NOW,
        fetch: async url => {
            if (String(url).endsWith('email-templates.json')) return new Response(TEMPLATES, { status: 200, headers: { 'Content-Type': 'application/json' } });
            throw new TypeError('network disabled in tests: ' + url);
        },
        beforeApp: w => {
            const prev = w.fetch;
            w.fetch = async (url, init) => {
                if (/(cal-push|mailer)\.php/.test(String(url))) {
                    const body = JSON.parse(init.body);
                    if (body.form !== 'busy_dates' && (body.form !== 'cron_status' || opts.cron)) {
                        calls.push({ url: String(url), body });
                        const r = body.form === 'cron_status' ? opts.cron : reply(body);
                        return new w.Response(JSON.stringify(r), { status: 200 });
                    }
                }
                return prev(url, init);
            };
            opts.beforeApp?.(w);
        },
        ...Object.fromEntries(Object.entries(opts).filter(([k]) => !['beforeApp', 'cron'].includes(k))),
    });
    page.window.confirm = () => true;
    await page.settle(100);
    return page;
}
const B = (extra = {}) => ({
    name: 'Ann', email: 'ann@example.com', phone: '555 010 0199', service: 'Mowing', date: '2026-04-02', time: '9:00',
    status: 'pending', createdAt: 1000, ...extra,
});
const mails = form => calls.filter(c => c.url.includes('mailer') && c.body.form === form);

test('B46c admin: the text switch is off by default and round-trips through save', async () => {
    const page = await openAdmin();
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.equal(page.$('#cfg-sms').checked, false);
    assert.match(page.$('label[for="cfg-sms"]').textContent, /Text a reminder the day before/);
    click(page, '#cfg-sms');
    click(page, '#saveBtn');
    await page.settle(50);
    assert.equal(demoData(page, 'config').settings.smsReminders, true);
    page.$('#cfg-sms').checked = false;
    await page.window.loadConfig();
    assert.equal(page.$('#cfg-sms').checked, true, 'loaded back');
    click(page, '#cfg-sms');
    click(page, '#saveBtn');
    await page.settle(50);
    assert.equal(demoData(page, 'config').settings.smsReminders, false);
    page.close();
});

test('B46c admin: Confirm sends sms: true only for a booking with smsOptIn === true', async () => {
    const seed = { bookings: { y: B({ smsOptIn: true }), n: B({ createdAt: 990 }), s: B({ smsOptIn: 'true', createdAt: 980 }) } };
    const page = await openAdmin({ seed });
    await page.window.loadBookings();
    for (const id of ['y', 'n', 's']) {
        click(page, `.booking-card[data-id="${id}"] .bk-confirm`);
        await page.settle(20);
    }
    const sent = mails('booking_confirmed').map(c => [c.body.id, c.body.sms]);
    assert.deepEqual(sent, [['y', true], ['n', undefined], ['s', undefined]]);
    page.close();
});

test('B46c admin: the card notes "Text reminder" for an opted-in booking', async () => {
    const seed = { bookings: { y: B({ smsOptIn: true }), n: B({ createdAt: 990 }) } };
    const page = await openAdmin({ seed });
    await page.window.loadBookings();
    assert.equal(page.$('.booking-card[data-id="y"] .sms-optin').textContent, 'Text reminder');
    assert.equal(page.$('.booking-card[data-id="n"] .sms-optin'), null);
    page.close();
});

test('B46c admin: smsQueued true saves the flag and shows "Text queued", also after a reload', async () => {
    const seed = { bookings: { y: B({ smsOptIn: true }), n: B({ smsOptIn: true, createdAt: 990 }) } };
    const page = await openAdmin({ seed }, body => body.form === 'booking_confirmed' ? { ok: true, smsQueued: body.id === 'y' } : { ok: true });
    await page.window.loadBookings();
    click(page, '.booking-card[data-id="y"] .bk-confirm');
    await page.settle(20);
    click(page, '.booking-card[data-id="n"] .bk-confirm');
    await page.settle(20);
    const data = demoData(page, 'bookings');
    assert.equal(data.y.smsQueued, true);
    assert.ok(!('smsQueued' in data.n));
    const badge = id => page.$(`#bookings-confirmed .booking-card[data-id="${id}"] .booking-badge.sms`);
    assert.equal(badge('y').textContent, 'Text queued');
    assert.equal(badge('n'), null);
    assert.equal(page.$$('#bookings-confirmed .booking-badge.sms').length, 1, 'shown once');
    await page.window.loadBookings();
    assert.ok(badge('y'), 'still there from the saved flag');
    page.close();
});

test('B46c admin: the status line says whether the provider file is there', async () => {
    const run = sms => ({ ok: true, ranAt: 1700000000, ago: 60, reminders: null, busy: null, ...(sms ? { sms } : {}) });
    let page = await openAdmin({ cron: run({ configured: true, sent: 2, failed: 1, waiting: 3 }) });
    assert.equal(page.$('#sms-status').textContent, 'Provider file found. Last run: 2 sent, 1 failed, 3 waiting.');
    page.close();
    page = await openAdmin({ cron: run({ configured: false, sent: 0, failed: 0, waiting: 0 }) });
    assert.equal(page.$('#sms-status').textContent, 'Needs the provider file: see the README, Text reminders.');
    page.close();
    page = await openAdmin({ cron: run(null) });
    assert.equal(page.$('#sms-status').textContent, '', 'an older server says nothing');
    page.close();
    page = await openAdmin({ cron: { ok: false, error: 'x' } });
    assert.equal(page.$('#sms-status').textContent, '');
    page.close();
    page = await openAdmin();   // the demo answers configured
    assert.match(page.$('#sms-status').textContent, /^Provider file found/);
    page.close();
});

test('B46c admin: the text template has a body only and is saved without a subject', async () => {
    const page = await openAdmin();
    const def = JSON.parse(TEMPLATES);
    assert.equal(page.$('#tmpl-subj-booking_reminder_sms'), null);
    assert.equal(page.$('#tmpl-body-booking_reminder_sms').value, def.booking_reminder_sms.body);
    const types = page.eval('EMAIL_TEMPLATE_TYPES');
    const t = types.find(x => x.key === 'booking_reminder_sms');
    assert.equal(t.bodyOnly, true);
    assert.match(t.hint, /320/);
    assert.match(types.find(x => x.key === 'booking_admin').hint, /\{sms\}/);
    page.$('#tmpl-body-booking_reminder_sms').value = '  Hi {name}, see you tomorrow. Reply STOP to opt out.  ';
    const read = page.eval('readTemplatesFromUI()');
    assert.deepEqual({ ...read.booking_reminder_sms }, { body: 'Hi {name}, see you tomorrow. Reply STOP to opt out.' });
    assert.equal(typeof read.booking_reminder.subject, 'string', 'mail types keep their subject');
    page.close();
});

test('B46c admin: the booking_admin default carries {sms} after {part}', () => {
    assert.match(JSON.parse(TEMPLATES).booking_admin.body, /\{part\}\{sms\}/);
});

test('B46c admin: the bookings CSV has smsOptIn after phone', async () => {
    const state = { blobs: [] };
    const seed = { bookings: { a1: B({ smsOptIn: true }), a2: B({ createdAt: 900 }) } };
    const page = await openAdmin({ seed, beforeApp: w => {
        w.URL.createObjectURL = blob => { state.blobs.push(blob); return 'blob:x'; };
        w.URL.revokeObjectURL = () => {};
        w.HTMLAnchorElement.prototype.click = () => {};
    } });
    click(page, '#exportBookingsBtn');
    await page.settle(20);
    const text = Buffer.from(await state.blobs.at(-1).arrayBuffer()).toString('utf8');
    const lines = text.split('\r\n');
    assert.ok(lines[0].includes('"phone","smsOptIn","notes"'), lines[0]);
    assert.ok(lines[1].includes('"555 010 0199","true"'), lines[1]);
    assert.ok(lines[2].includes('"555 010 0199","",'), lines[2]);
    page.close();
});
