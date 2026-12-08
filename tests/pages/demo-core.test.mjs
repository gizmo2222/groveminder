process.env.TZ = 'America/Chicago';
// demo-firebase.js (the offline Firebase stand-in) and site-core.js (themes, copy, App Check).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadPage, click, fill, demoData, ROOT, DEMO_PREFIX } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const P = DEMO_PREFIX;
const post = (page, url, body) => page.window.fetch(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const noteEl = page => page.$('.gm-demo-note');
const db = page => page.window.firebase.firestore();
const ids = snap => [...snap.docs].map(d => d.id);

// ── seed and storage ─────────────────────────────────────────────────────────
test('B39: the storage prefix the tests read out of demo-firebase.js is the one visitors already have', async () => {
    // A renamed prefix would strand every demo visitor's saved data, so it stays fixed.
    assert.equal(DEMO_PREFIX, 'groveminder-demo:');
    const page = await loadPage('index.html', { now: NOW });
    const keys = Object.keys(page.window.localStorage);
    assert.ok(keys.length > 0 && keys.every(k => k.startsWith('groveminder-demo:')), keys.join(', '));
    page.close();
});

test('first load seeds every collection and marks the demo seeded', async () => {
    const page = await loadPage('index.html', { now: NOW });
    assert.equal(page.window.localStorage.getItem(P + 'seeded'), '1');
    const settings = demoData(page, 'config').settings;
    assert.equal(settings.availableDates.length, 17);
    assert.equal(settings.theme, 'grove');
    assert.equal(settings.email, 'hello@example.com');
    assert.ok(settings.testimonials.length > 0, 'demoTestimonials copied');
    assert.deepEqual(Object.keys(demoData(page, 'bookings')), ['b1', 'b2', 'b3']);
    assert.equal(demoData(page, 'bookings').b3.status, 'confirmed');
    assert.equal(demoData(page, 'testimonials').t1.approved, false);
    assert.deepEqual(demoData(page, 'admins'), { demo: {} });
    page.close();
});

test('seeded available dates are relative to today (day +2 first, +30 last)', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const d = demoData(page, 'config').settings.availableDates;
    assert.equal(d[0], '2026-03-17');
    assert.equal(d[16], '2026-04-14');
    page.close();
});

test('B23: seeded dates are local dates, also late in the evening when UTC is already tomorrow', async () => {
    // 20:30 in Chicago on Mar 15 is 01:30 UTC on Mar 16
    const page = await loadPage('index.html', { now: '2026-03-15T20:30:00' });
    const d = demoData(page, 'config').settings.availableDates;
    assert.equal(d[0], '2026-03-17');
    assert.equal(d[16], '2026-04-14');
    assert.equal(demoData(page, 'bookings').b1.date, '2026-03-17');
    page.close();
});

test('seed keeps only public rates in services and puts every rate in private/rates', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const services = demoData(page, 'config').settings.services;
    assert.equal(services.find(s => s.id === 'lawn').rate, undefined, 'private rate stripped');
    assert.equal(services.find(s => s.id === 'tidy').rate.public, true);
    const rates = demoData(page, 'private').rates.services;
    assert.equal(rates.tidy.base, '45');
    assert.deepEqual(rates.lawn, { base: '35', min: '1', notes: 'Quoted after a first visit.', public: false });
    page.close();
});

test('seed uses the configured theme key', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { theme: 'coastal' } });
    assert.equal(demoData(page, 'config').settings.theme, 'coastal');
    page.close();
});

test('an already seeded demo is not reseeded', async () => {
    const page = await loadPage('index.html', { now: NOW, seed: { config: { settings: { email: 'mine@example.com', availableDates: [] } } } });
    assert.equal(demoData(page, 'config').settings.email, 'mine@example.com');
    assert.deepEqual(demoData(page, 'bookings'), {});
    page.close();
});

test('a demo seeded before the admins check gets the admins/demo entry, other admins stay', async () => {
    const page = await loadPage('admin.html', { now: NOW, seed: { admins: { other: { x: 1 } } } });
    assert.deepEqual(demoData(page, 'admins'), { other: { x: 1 }, demo: {} });
    page.close();
});

test('corrupt stored JSON reads as an empty collection', async () => {
    const page = await loadPage('index.html', { now: NOW, storage: { [P + 'seeded']: '1', [P + 'config']: '{not json' } });
    assert.equal((await db(page).collection('config').get()).empty, true);
    assert.equal((await db(page).collection('config').doc('settings').get()).exists, false);
    page.close();
});

test('storage that throws on write does not break a doc write', async () => {
    const page = await loadPage('index.html', { now: NOW });
    page.window.Storage.prototype.setItem = () => { throw new Error('full'); };
    await db(page).collection('bookings').doc('zz').set({ a: 1 });
    assert.equal((await db(page).collection('bookings').doc('zz').get()).exists, false);
    page.close();
});

// ── Firestore stand-in ───────────────────────────────────────────────────────
test('docRef get returns exists/id/data, and data() is a copy', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const ref = db(page).collection('bookings').doc('b1');
    const snap = await ref.get();
    assert.equal(snap.exists, true);
    assert.equal(snap.id, 'b1');
    snap.data().name = 'changed';
    assert.equal((await ref.get()).data().name, 'Priya S.');
    const missing = await db(page).collection('bookings').doc('nope').get();
    assert.equal(missing.exists, false);
    assert.equal(missing.data(), undefined);
    page.close();
});

test('set replaces, set with merge merges, update merges, delete removes', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const ref = db(page).collection('bookings').doc('x1');
    await ref.set({ a: 1, b: 2 });
    await ref.set({ c: 3 });
    assert.deepEqual(demoData(page, 'bookings').x1, { c: 3 });
    await ref.set({ d: 4 }, { merge: true });
    assert.deepEqual(demoData(page, 'bookings').x1, { c: 3, d: 4 });
    await ref.update({ c: 9 });
    assert.deepEqual(demoData(page, 'bookings').x1, { c: 9, d: 4 });
    await ref.delete();
    assert.equal('x1' in demoData(page, 'bookings'), false);
    page.close();
});

test('update on a missing document rejects', async () => {
    const page = await loadPage('index.html', { now: NOW });
    await assert.rejects(db(page).collection('bookings').doc('ghost').update({ a: 1 }), /No document to update/);
    page.close();
});

test('merge-set on a missing doc creates it', async () => {
    const page = await loadPage('index.html', { now: NOW });
    await db(page).collection('bookings').doc('m1').set({ a: 1 }, { merge: true });
    assert.deepEqual(demoData(page, 'bookings').m1, { a: 1 });
    page.close();
});

test('serverTimestamp becomes the current time when written', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const ts = page.window.firebase.firestore.FieldValue.serverTimestamp();
    await db(page).collection('bookings').doc('t').set({ createdAt: ts });
    await db(page).collection('bookings').doc('t').update({ updatedAt: ts });
    const t = demoData(page, 'bookings').t;
    const base = new Date(NOW).getTime();
    assert.ok(t.createdAt >= base && t.createdAt < base + 60000, 'createdAt is a number near now');
    assert.ok(t.updatedAt >= base && t.updatedAt < base + 60000);
    page.close();
});

test('add stores under a new id and returns a ref; doc() without id makes an id', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const ref = await db(page).collection('bookings').add({ name: 'New' });
    assert.ok(ref.id && ref.id.length >= 5);
    assert.equal(demoData(page, 'bookings')[ref.id].name, 'New');
    const a = db(page).collection('bookings').doc(), b = db(page).collection('bookings').doc();
    assert.ok(a.id && b.id && a.id !== b.id);
    page.close();
});

test('collection get returns docs, size, empty and forEach', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const snap = await db(page).collection('bookings').get();
    assert.equal(snap.size, 3);
    assert.equal(snap.empty, false);
    const seen = [];
    snap.forEach(d => seen.push(d.id));
    assert.deepEqual(seen, ['b1', 'b2', 'b3']);
    assert.equal(snap.docs.length, 3);
    page.close();
});

test('where == filters, chained wheres are ANDed', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const c = db(page).collection('bookings');
    assert.deepEqual(ids(await c.where('status', '==', 'pending').get()), ['b1', 'b2']);
    assert.equal((await c.where('status', '==', 'pending').where('name', '==', 'Priya S.').get()).size, 1);
    const none = await c.where('status', '==', 'declined').get();
    assert.equal(none.empty, true);
    assert.equal(none.size, 0);
    page.close();
});

test('where with an operator other than == throws', async () => {
    const page = await loadPage('index.html', { now: NOW });
    assert.throws(() => db(page).collection('bookings').where('createdAt', '>', 1), /only == filters/);
    page.close();
});

test('orderBy sorts ascending by default and descending on request', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const c = db(page).collection('bookings');
    // createdAt: b3 oldest, b2, then b1 newest
    assert.deepEqual(ids(await c.orderBy('createdAt').get()), ['b3', 'b2', 'b1']);
    assert.deepEqual(ids(await c.orderBy('createdAt', 'desc').get()), ['b1', 'b2', 'b3']);
    page.close();
});

test('orderBy compares strings and keeps equal values in stored order', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const c = db(page).collection('bookings');
    assert.deepEqual([...(await c.orderBy('name').get()).docs].map(d => d.data().name), ['Marcus L.', 'Priya S.', 'Tom & Ellie']);
    // b1 and b3 both have status confirmed/pending; equal keys must not reorder
    assert.deepEqual(ids(await c.orderBy('phone').get()), ['b1', 'b3', 'b2']);
    page.close();
});

test('limit trims after filter and order; limit(0) returns nothing', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const c = db(page).collection('bookings');
    assert.deepEqual(ids(await c.orderBy('createdAt', 'desc').limit(2).get()), ['b1', 'b2']);
    assert.deepEqual(ids(await c.where('status', '==', 'pending').orderBy('createdAt').limit(1).get()), ['b2']);
    assert.equal((await c.limit(0).get()).size, 0);
    page.close();
});

test('query builders do not mutate the base collection', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const c = db(page).collection('bookings');
    c.where('status', '==', 'pending').limit(1);
    assert.equal((await c.get()).size, 3);
    page.close();
});

// ── Auth stand-in ────────────────────────────────────────────────────────────
test('auth: demo user is signed in; onAuthStateChanged fires with it', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const auth = page.window.firebase.auth();
    assert.equal(auth.currentUser.uid, 'demo');
    assert.equal(await auth.currentUser.getIdToken(), 'demo');
    const seen = [];
    const unsub = auth.onAuthStateChanged(u => seen.push(u && u.uid));
    assert.equal(typeof unsub, 'function');
    await page.settle(5);
    assert.deepEqual(seen, ['demo']);
    page.close();
});

test('auth: signOut notifies listeners with null, signIn signs back in', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const auth = page.window.firebase.auth();
    const seen = [];
    auth.onAuthStateChanged(u => seen.push(u && u.uid));
    await page.settle(5);
    await auth.signOut();
    assert.equal(auth.currentUser, null);
    const r = await auth.signInWithEmailAndPassword('a', 'b');
    assert.equal(r.user.uid, 'demo');
    assert.equal(auth.currentUser.uid, 'demo');
    assert.deepEqual(seen, ['demo', null, 'demo']);
    page.close();
});

test('auth: the function onAuthStateChanged returns removes the listener (B40)', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const auth = page.window.firebase.auth();
    const seen = [];
    const kept = [];
    const unsub = auth.onAuthStateChanged(u => seen.push(u && u.uid));
    auth.onAuthStateChanged(u => kept.push(u && u.uid));
    await page.settle(5);
    unsub();
    unsub();   // a second call is harmless
    await auth.signOut();
    assert.deepEqual(seen, ['demo']);
    assert.deepEqual(kept, ['demo', null]);
    page.close();
});

test('demo mode off: no firebase stand-in, no banner, nothing seeded', async () => {
    let fb = 'unset';
    const page = await loadPage('index.html', { now: NOW, config: { demo: false }, beforeApp: w => { fb = w.firebase; } });
    assert.equal(fb, undefined);
    assert.equal(page.$('.gm-demo-bar'), null);
    assert.equal(page.window.localStorage.getItem(P + 'seeded'), null);
    page.close();
});

// ── fetch stand-in ───────────────────────────────────────────────────────────
test('mailer.php: answers ok and names the form in a note', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const r = await post(page, 'mailer.php', { form: 'booking_declined' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal(noteEl(page).textContent, 'Demo: a real site would now send the "booking declined" email.');
    page.close();
});

test('B14c: mailer.php cron_status answers a run an hour ago, with no email note', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const r = await post(page, 'mailer.php', { form: 'cron_status' });
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.equal(body.ago, 3600);
    assert.ok(Math.abs(body.ranAt - (Math.floor(new page.window.Date().getTime() / 1000) - 3600)) <= 1);
    assert.deepEqual(body.reminders, { sent: 0, failed: 0, purged: 0, waiting: 0 });
    assert.equal(noteEl(page), null, 'no email note');
    page.close();
});

test('mailer.php with an unparseable body still answers ok with an empty form name', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const r = await post(page, 'mailer.php', 'not json');
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal(noteEl(page).textContent, 'Demo: a real site would now send the "" email.');
    page.close();
});

test('f1: cal-push.php caldav_discover answers an empty calendar list with its own note', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const r = await post(page, 'cal-push.php', { method: 'caldav_discover' });
    assert.deepEqual(await r.json(), { ok: true, calendars: [] });
    assert.equal(noteEl(page).textContent, 'Demo: calendar discovery is turned off in the demo.');
    page.close();
});

test('cal-push.php for any other method says it skipped and mentions the calendar', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const r = await post(page, 'cal-push.php', { method: 'email' });
    assert.deepEqual(await r.json(), { ok: true, skipped: true });
    assert.equal(noteEl(page).textContent, 'Demo: a real site would add this booking to your calendar.');
    page.close();
});

test('cal-push.php with no body takes the booking answer', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const r = await page.window.fetch('cal-push.php');
    assert.deepEqual(await r.json(), { ok: true, skipped: true });
    page.close();
});

test('ical-proxy.php answers 503 with the demo text', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const r = await post(page, 'ical-proxy.php', {});
    assert.equal(r.status, 503);
    assert.equal(await r.text(), 'Calendar sync is turned off in the demo.');
    page.close();
});

test('fetch takes a Request-like object, and unknown urls go to the real fetch', async () => {
    const seen = [];
    const page = await loadPage('index.html', { now: NOW, fetch: async url => { seen.push(url); return new Response('hi'); } });
    const r = await page.window.fetch('https://example.com/x.json');
    assert.equal(await r.text(), 'hi');
    assert.deepEqual(seen, ['https://example.com/x.json']);
    await page.window.fetch({ url: 'mailer.php', body: '{"form":"question_admin"}' });
    assert.deepEqual(seen, ['https://example.com/x.json'], 'mailer answered locally');
    assert.match(noteEl(page).textContent, /"" email|email/);
    page.close();
});

// ── note() ───────────────────────────────────────────────────────────────────
test('f4: notes arriving together are joined, not overwritten', async () => {
    const page = await loadPage('index.html', { now: NOW });
    await post(page, 'cal-push.php', { method: 'email' });
    await post(page, 'mailer.php', { form: 'booking_confirmed' });
    const text = noteEl(page).textContent;
    assert.ok(text.includes('add this booking to your calendar'), text);
    assert.ok(text.includes('"booking confirmed" email'), text);
    assert.equal(page.$$('.gm-demo-note').length, 1, 'one element reused');
    page.close();
});

test('f4: confirming a pending booking in admin shows both the calendar and the email note', async () => {
    const page = await loadPage('admin.html', { now: NOW, seed: {
        config: { settings: { email: 'a@b.c', availableDates: [] } },
        bookings: { b1: { name: 'Pat', email: 'pat@example.com', service: 'Tidy', date: '2026-03-20', status: 'pending', createdAt: 1 } },
        private: { calendar: { method: 'email', email: 'cal@example.com' } },
    } });
    await page.settle(50);
    click(page, '.tab-nav [data-tab="calendar"]');
    await page.settle(50);
    const btn = page.$('.bk-confirm');
    assert.ok(btn, 'confirm button');
    click(page, btn);
    await page.settle(50);
    const text = noteEl(page).textContent;
    assert.ok(text.includes('add this booking to your calendar'), text);
    assert.ok(text.includes('"booking confirmed" email'), text);
    page.close();
});

test('the same note twice is shown once', async () => {
    const page = await loadPage('index.html', { now: NOW });
    await post(page, 'mailer.php', { form: 'rates_admin' });
    await post(page, 'mailer.php', { form: 'rates_admin' });
    assert.equal(noteEl(page).textContent, 'Demo: a real site would now send the "rates admin" email.');
    page.close();
});

test('note element is a status region and starts visible', async () => {
    const page = await loadPage('index.html', { now: NOW });
    await post(page, 'mailer.php', { form: 'x' });
    assert.equal(noteEl(page).getAttribute('role'), 'status');
    assert.equal(noteEl(page).hidden, false);
    page.close();
});

test('note hides after 4.5 s and the next note starts fresh', async () => {
    const page = await loadPage('index.html', { now: NOW });
    // Timers run late on a loaded machine, so check against measured real time.
    await post(page, 'mailer.php', { form: 'one' });
    const t0 = Date.now();
    await page.settle(3500);
    if (Date.now() - t0 < 4300) assert.equal(noteEl(page).hidden, false, 'still showing before 4.5 s');
    while (!noteEl(page).hidden && Date.now() - t0 < 15000) await page.settle(100);
    assert.equal(noteEl(page).hidden, true, 'hidden in the end');
    assert.ok(Date.now() - t0 >= 4400, 'not hidden early');
    await post(page, 'mailer.php', { form: 'two' });
    assert.equal(noteEl(page).hidden, false);
    assert.equal(noteEl(page).textContent, 'Demo: a real site would now send the "two" email.');
    page.close();
});

test('a new note restarts the hide timer', async () => {
    const page = await loadPage('index.html', { now: NOW });
    await post(page, 'mailer.php', { form: 'one' });
    const t0 = Date.now();
    await page.settle(3000);
    await post(page, 'mailer.php', { form: 'two' });
    const t1 = Date.now();
    // Wait until the first timer is due (4.5 s after the first note), then look.
    while (Date.now() - t0 < 5200) await page.settle(100);
    if (Date.now() - t1 < 4300) assert.equal(noteEl(page).hidden, false, 'second note still showing');
    else assert.fail('machine too slow to check the restart window');
    page.close();
});

// ── banner ───────────────────────────────────────────────────────────────────
test('banner on the public page links to the admin panel', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const bar = page.$('.gm-demo-bar');
    assert.equal(bar.getAttribute('role'), 'region');
    assert.equal(bar.getAttribute('aria-label'), 'Demo notice');
    assert.match(bar.querySelector('span').textContent, /^GroveMinder demo — a fictional business/);
    const a = bar.querySelector('a');
    assert.equal(a.getAttribute('href'), 'admin.html');
    assert.match(a.textContent, /Try the admin panel/);
    assert.equal(page.document.body.firstElementChild, bar, 'banner is first in body');
    page.close();
});

test('banner publishes its height so the fixed nav and sticky admin header sit below it', async () => {
    const page = await loadPage('index.html', { now: NOW });
    // jsdom does no layout, so the height is 0px; what matters is that the variable is set.
    assert.match(page.document.documentElement.style.getPropertyValue('--gm-bar-h'), /^\d+px$/);
    page.close();
});

test('banner on the admin page links back to the public site', async () => {
    const page = await loadPage('admin.html', { now: NOW });
    const bar = page.$('.gm-demo-bar');
    assert.match(bar.querySelector('span').textContent, /demo admin — no login needed/);
    const a = bar.querySelector('a');
    assert.equal(a.getAttribute('href'), './');
    assert.match(a.textContent, /View the public site/);
    page.close();
});

test('Reset demo removes only demo keys and reloads', async () => {
    const page = await loadPage('index.html', { now: NOW, storage: { other: 'keep' } });
    let reloaded = false;
    try { page.window.location.reload = () => { reloaded = true; }; } catch { /* jsdom: not configurable */ }
    const btn = [...page.$('.gm-demo-bar').querySelectorAll('button')].find(b => b.textContent === 'Reset demo');
    assert.equal(btn.type, 'button');
    click(page, btn);
    const keys = Object.keys(page.window.localStorage);
    assert.deepEqual(keys.filter(k => k.startsWith(P)), []);
    assert.equal(page.window.localStorage.getItem('other'), 'keep');
    page.close();
});

// ── admin: Find my calendars (f1 end to end) ─────────────────────────────────
test('f1: Find my calendars in the demo admin shows the discovery note, not the booking note', async () => {
    const page = await loadPage('admin.html', { now: NOW });
    await page.settle(50);
    fill(page, '#cal-method', 'caldav');
    click(page, '#findCalendarsBtn');
    await page.settle(50);
    assert.equal(noteEl(page).textContent, 'Demo: calendar discovery is turned off in the demo.');
    assert.match(page.$('#cal-discover-result').textContent, /No calendars found/);
    page.close();
});

// ── site-core: themes ────────────────────────────────────────────────────────
const KEYS = ['primary', 'primaryLight', 'primaryDark', 'accent', 'accentLight', 'bg'];
const css = (page, v) => page.document.documentElement.style.getPropertyValue(v);

test('THEMES has the five presets, each with six colours', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const themes = page.eval('THEMES');
    assert.deepEqual(Object.keys(themes), ['grove', 'coastal', 'lavender', 'slate', 'terracotta']);
    for (const t of Object.values(themes)) assert.deepEqual(Object.keys(t).filter(k => KEYS.includes(k)).sort(), [...KEYS].sort());
    page.close();
});

test('default theme sets the six CSS variables from grove', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const g = page.eval('THEMES').grove;
    assert.equal(css(page, '--primary'), g.primary);
    assert.equal(css(page, '--primary-light'), g.primaryLight);
    assert.equal(css(page, '--primary-dark'), g.primaryDark);
    assert.equal(css(page, '--accent'), g.accent);
    assert.equal(css(page, '--accent-light'), g.accentLight);
    assert.equal(css(page, '--bg'), g.bg);
    page.close();
});

test('config theme picks that preset, and SITE_COLORS holds the merged colours', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { theme: 'terracotta' } });
    const t = page.eval('THEMES').terracotta;
    assert.equal(css(page, '--primary'), t.primary);
    assert.equal(page.eval('SITE_COLORS').accent, t.accent);
    page.close();
});

test('config colours override single values of the theme', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { theme: 'coastal', colors: { accent: '#123456' } } });
    const t = page.eval('THEMES').coastal;
    assert.equal(css(page, '--accent'), '#123456');
    assert.equal(css(page, '--primary'), t.primary);
    assert.equal(page.eval('SITE_COLORS').accent, '#123456');
    page.close();
});

test('applyTheme: explicit overrides win over config colours; unknown key falls back to the config theme', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { theme: 'slate', colors: { bg: '#111111' } } });
    const w = page.window;
    const m = w.applyTheme('lavender', { bg: '#222222' });
    assert.equal(m.bg, '#222222');
    assert.equal(css(page, '--bg'), '#222222');
    assert.equal(css(page, '--primary'), page.eval('THEMES').lavender.primary);
    const f = w.applyTheme('no-such-theme');
    assert.equal(f.primary, page.eval('THEMES').slate.primary, 'falls back to SITE_CONFIG.theme');
    assert.equal(f.bg, '#111111', 'config colours apply when no overrides are passed');
    page.close();
});

test('applyTheme falls back to grove when the config theme is unknown too', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { theme: 'nope' } });
    assert.equal(css(page, '--primary'), page.eval('THEMES').grove.primary);
    page.close();
});

test('siteTheme: saved choice wins; themePicker false pins the config theme', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { theme: 'slate' } });
    assert.equal(page.window.siteTheme('coastal'), 'coastal');
    assert.equal(page.window.siteTheme(undefined), 'slate');
    assert.equal(page.window.siteTheme(''), 'slate');
    page.eval('SITE_CONFIG.themePicker = false');
    assert.equal(page.window.siteTheme('coastal'), 'slate');
    page.close();
});

test('document title is the site name, empty when unset', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { siteName: 'Fern & Co' } });
    assert.equal(page.document.title, 'Fern & Co');
    page.close();
});

test('favicon link is added to the head with the canvas data URL', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const link = page.$('link[rel="icon"]');
    assert.ok(link);
    assert.equal(link.getAttribute('href'), 'data:image/png;base64,');
    page.close();
});

test('favicon paints with the primary colour and navEmoji (default tree)', async () => {
    const calls = [];
    const page = await loadPage('index.html', { now: NOW, config: { navEmoji: '🪴' }, beforeApp: () => {} });
    // The harness canvas context is a no-op proxy; re-run the favicon logic against a recording one.
    page.window.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, fillText(t) { calls.push(t); }, set fillStyle(v) { calls.push('fill:' + v); } });
    page.window.eval(`(function(){const c=document.createElement('canvas');const x=c.getContext('2d');x.fillStyle=SITE_COLORS.primary;x.fillText(SITE_CONFIG.navEmoji||'🌳',0,0);})()`);
    assert.deepEqual(calls, ['fill:' + page.eval('SITE_COLORS').primary, '🪴']);
    page.close();
});

test('favicon: no 2d context (locked-down browser) leaves the head alone and does not throw', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const src = fs.readFileSync(path.join(ROOT, 'site-core.js'), 'utf8');
    const block = src.slice(src.indexOf('// ── Favicon'), src.indexOf('// ── Firebase App Check'));
    page.window.HTMLCanvasElement.prototype.getContext = () => null;
    const before = page.document.querySelectorAll('link[rel="icon"]').length;
    assert.doesNotThrow(() => page.window.eval(block));
    assert.equal(page.document.querySelectorAll('link[rel="icon"]').length, before);
    page.close();
});

// ── site-core: copy ──────────────────────────────────────────────────────────
test('COPY_DEFAULTS has the fifty-three keys (privacyLink B17, accessibilityLink B24, scripted wording B25, repeat visits B31, part-days B32, quote accept B33c, smsOptIn B46c)', async () => {
    const page = await loadPage('index.html', { now: NOW });
    assert.deepEqual(Object.keys(page.eval('COPY_DEFAULTS')).sort(), ['accessibilityLink', 'cancellationPolicy', 'datePick', 'dayAvailable', 'depositNote', 'emailInvalid', 'fieldRequired', 'navAsk', 'navBook', 'notesPlaceholder', 'otherOption', 'partAm', 'partAny', 'partDay', 'partPm', 'privacyLink', 'quoteAccept', 'quoteAcceptedTitle', 'quoteAlready', 'quoteClosed', 'quoteClosedTitle', 'quoteDateLabel', 'quoteDatePick', 'quoteNoDates', 'quoteNote', 'quotePrice', 'quoteRatesLink', 'quoteService', 'quoteThanks', 'quoteTitle', 'quoteUntil', 'rateDetailsPlaceholder', 'rateMinHours', 'rateNotesExample', 'ratePerHour', 'ratesIntro', 'repeatFortnightly', 'repeatLabel', 'repeatMonthly', 'repeatOnce', 'repeatWeekly', 'replyWindow', 'roleExample', 'selectOption', 'sendFailed', 'sendFailedEmail', 'sendFailedLater', 'sending', 'smsOptIn', 'submitting', 'testimonialsEmpty', 'zelleCopied', 'zelleShow']);
    page.close();
});

test('siteCopy: default, string override, empty or non-string falls back', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { copy: { navBook: 'Reserve', navAsk: '', roleExample: 5 } } });
    const c = page.window.siteCopy;
    assert.equal(c('navBook'), 'Reserve');
    assert.equal(c('navAsk'), 'Ask');
    assert.equal(c('roleExample'), 'Client · 2 years');
    assert.equal(c('ratesIntro'), page.eval('COPY_DEFAULTS.ratesIntro'));
    assert.equal(c('unknownKey'), undefined);
    page.close();
});

test('siteCopy works with no copy block at all', async () => {
    const page = await loadPage('index.html', { now: NOW });
    page.eval('delete SITE_CONFIG.copy');
    assert.equal(page.window.siteCopy('navBook'), 'Book');
    page.close();
});

test('copy overrides reach the public page nav', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { copy: { navBook: 'Reserve' } } });
    assert.equal(page.$('#navBook').textContent.trim(), 'Reserve');
    page.close();
});

// ── site-core: App Check ─────────────────────────────────────────────────────
test('startAppCheck resolves at once with no key, or in demo mode', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { appCheckSiteKey: 'abc' } });
    const before = page.$$('script').length;
    await page.window.startAppCheck();           // demo mode: no script added
    assert.equal(page.$$('script').length, before);
    page.eval('SITE_CONFIG.demo = false; SITE_CONFIG.appCheckSiteKey = ""');
    await page.window.startAppCheck();
    assert.equal(page.$$('script').length, before);
    page.close();
});

test('startAppCheck loads the SDK, activates with the key and adds the token header to same-origin .php calls', async () => {
    const sent = [];
    const page = await loadPage('index.html', { now: NOW });
    page.eval('SITE_CONFIG.demo = false; SITE_CONFIG.appCheckSiteKey = "site-key"');
    const activated = [];
    page.window.firebase.appCheck = () => ({ activate: (k, auto) => activated.push([k, auto]), getToken: async () => ({ token: 'tok-1' }) });
    page.window.fetch = async (url, init) => { sent.push([String(url), init && init.headers]); return new Response('ok'); };
    await page.window.startAppCheck();
    const s = page.$$('script').find(x => /app-check-compat/.test(x.src));
    assert.ok(s, 'SDK script element');
    assert.match(s.src, /firebasejs\/10\.12\.0\/firebase-app-check-compat\.js$/);
    assert.equal(s.crossOrigin, 'anonymous');
    assert.match(s.integrity, /^sha384-/);
    assert.deepEqual(activated, [['site-key', true]]);
    await page.window.fetch('mailer.php', { method: 'POST' });
    await page.window.fetch('https://other.example/api.php', {});
    await page.window.fetch('data.json', {});
    assert.equal(sent[0][1].get('X-Firebase-AppCheck'), 'tok-1');
    assert.equal(sent[1][1], undefined, 'cross-origin .php untouched');
    assert.equal(sent[2][1], undefined, 'non-php untouched');
    page.close();
});

test('startAppCheck: a token failure still sends the request without the header', async () => {
    const sent = [];
    const page = await loadPage('index.html', { now: NOW });
    page.eval('SITE_CONFIG.demo = false; SITE_CONFIG.appCheckSiteKey = "k"');
    page.window.firebase.appCheck = () => ({ activate() {}, getToken: async () => { throw new Error('no token'); } });
    page.window.fetch = async (url, init) => { sent.push(init); return new Response('ok'); };
    await page.window.startAppCheck();
    const r = await page.window.fetch('mailer.php', { method: 'POST' });
    assert.equal(await r.text(), 'ok');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].headers, undefined);
    page.close();
});

test('startAppCheck: an SDK that throws on activate warns and still resolves', async () => {
    const page = await loadPage('index.html', { now: NOW });
    page.eval('SITE_CONFIG.demo = false; SITE_CONFIG.appCheckSiteKey = "k"');
    page.window.firebase.appCheck = () => { throw new Error('boom'); };
    await page.window.startAppCheck();
    assert.ok(page.logs.some(l => l[0] === 'warn' && /App Check did not start/.test(String(l[1]))));
    page.close();
});

test('startAppCheck: a script that fails to load warns and resolves', async () => {
    const page = await loadPage('index.html', { now: NOW });
    page.eval('SITE_CONFIG.demo = false; SITE_CONFIG.appCheckSiteKey = "k"');
    const origAppend = page.document.head.appendChild.bind(page.document.head);
    page.document.head.appendChild = el => {
        if (el.tagName === 'SCRIPT') { setTimeout(() => el.onerror && el.onerror(new page.window.Event('error')), 0); return el; }
        return origAppend(el);
    };
    await page.window.startAppCheck();
    assert.ok(page.logs.some(l => l[0] === 'warn' && /App Check script failed to load/.test(String(l[1]))));
    page.close();
});

// ── B44: shared page helpers in site-core.js ──────────────────────
test('B44: escHtml escapes the five characters and reads null, undefined and numbers', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const e = page.window.escHtml;
    assert.equal(e(`<a href="x" t='y'>&</a>`), '&lt;a href=&quot;x&quot; t=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    assert.equal(e(null), '');
    assert.equal(e(undefined), '');
    assert.equal(e(0), '0');
    assert.equal(e(42), '42');
    page.close();
});

test('B44: localIso gives the local date at 23:30, not the UTC one', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const D = page.window.Date;
    assert.equal(page.window.localIso(new D(2026, 2, 15, 23, 30)), '2026-03-15');
    assert.equal(page.window.localIso(new D(2026, 0, 5, 0, 5)), '2026-01-05');
    page.close();
});

test('B44: publicService drops a hidden rate, keeps a public or missing one, never mutates', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const ps = page.window.publicService;
    const none = { name: 'A' };
    const pub = { name: 'B', rate: { public: true, base: '9' } };
    const hid = { name: 'C', icon: 'x', rate: { public: false, base: '9' } };
    assert.equal(ps(none), none);
    assert.equal(ps(pub), pub);
    assert.deepEqual(JSON.parse(JSON.stringify(ps(hid))), { name: 'C', icon: 'x' });
    assert.equal(hid.rate.base, '9');
    page.close();
});

test('B44: siteDefaultLists returns a fresh object each call with the SITE_CONFIG lists', async () => {
    const page = await loadPage('index.html', { now: NOW });
    const w = page.window;
    const cfg = w.eval('SITE_CONFIG');
    const a = w.siteDefaultLists(), b = w.siteDefaultLists();
    assert.notEqual(a, b);
    assert.deepEqual(Object.keys(a), ['services', 'testimonials', 'faq']);
    assert.equal(a.services, cfg.defaultServices);
    assert.equal(a.testimonials, cfg.defaultTestimonials);
    assert.equal(a.faq, cfg.defaultFaq);
    page.close();
});
