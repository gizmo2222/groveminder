// Public availability calendar in index.html: rendering, month navigation,
// picking a date, and the phase-2 fixes a1 (month stepping from day 29-31),
// a2 (local "today", not UTC) and a5 (selection cleared after a form reset).
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, fill, click, demoData } from './harness.mjs';

const seedDates = dates => ({ config: { settings: { availableDates: dates } } });
const monthLabel = p => p.$('#calMonth').textContent;
const cell = (p, n) => p.$$('#calGrid .cal-day').find(c => c.textContent === String(n));
const next = p => click(p, '#calNext');
const prev = p => click(p, '#calPrev');

async function load(now, dates = [], extra = {}) {
    const p = await loadPage('index.html', { now, seed: seedDates(dates), ...extra });
    assert.deepEqual(p.errors.map(e => e.message), []);
    return p;
}

// ── rendering ───────────────────────────────────────────────
test('renders the month label, weekday headers, leading blanks and every day', async () => {
    const p = await load('2026-10-10T12:00:00');
    assert.equal(monthLabel(p), 'October 2026');
    assert.deepEqual(p.$$('#calGrid .cal-day-name').map(e => e.textContent), ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
    assert.equal(p.$$('#calGrid .cal-day').length, 31);
    // October 2026 starts on a Thursday: 4 blank cells between headers and day 1
    const kids = [...p.$('#calGrid').children];
    assert.equal(kids.length, 7 + 4 + 31);
    assert.ok(kids.slice(7, 11).every(k => k.className === '' && k.textContent === ''));
    assert.equal(kids[11].textContent, '1');
    p.close();
});

test('past days are marked past, today is marked, only future seeded days are available', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-05', '2026-10-10', '2026-10-20']);
    assert.ok(cell(p, 9).classList.contains('past'));
    assert.ok(cell(p, 10).classList.contains('today'));
    assert.ok(!cell(p, 10).classList.contains('past'));
    assert.ok(cell(p, 5).classList.contains('past'));
    assert.ok(!cell(p, 5).classList.contains('available'), 'past date stays unavailable even if seeded');
    assert.ok(cell(p, 10).classList.contains('available'), 'today is bookable');
    assert.ok(cell(p, 20).classList.contains('available'));
    assert.equal(cell(p, 20).title, 'Available — click to book');
    assert.ok(!cell(p, 21).classList.contains('available'));
    assert.equal(cell(p, 21).title, '');
    assert.deepEqual(p.$$('#calGrid .cal-day.available').map(c => c.textContent), ['10', '20']);
    p.close();
});

test('with no availableDates saved nothing is available', async () => {
    const p = await load('2026-10-10T12:00:00', []);
    assert.equal(p.$$('#calGrid .cal-day.available').length, 0);
    p.close();
});

test('a malformed availableDates value falls back to none available', async () => {
    const p = await loadPage('index.html', { now: '2026-10-10T12:00:00', seed: { config: { settings: { availableDates: 'nope' } } } });
    assert.deepEqual(p.errors.map(e => e.message), []);
    assert.equal(p.$$('#calGrid .cal-day.available').length, 0);
    assert.equal(monthLabel(p), 'October 2026');
    p.close();
});

test('the date input is limited to today through two years ahead', async () => {
    const p = await load('2026-10-10T12:00:00');
    assert.equal(p.$('#b-date').min, '2026-10-10');
    assert.equal(p.$('#b-date').max, '2028-10-10');
    p.close();
});

// ── month navigation ────────────────────────────────────────
test('next and prev step one month and cross year boundaries', async () => {
    const p = await load('2026-11-15T12:00:00');
    next(p); assert.equal(monthLabel(p), 'December 2026');
    next(p); assert.equal(monthLabel(p), 'January 2027');
    prev(p); prev(p); prev(p);
    assert.equal(monthLabel(p), 'October 2026');
    for (let i = 0; i < 10; i++) prev(p);
    assert.equal(monthLabel(p), 'December 2025');
    p.close();
});

test('a1: next from October 31 shows November, not December', async () => {
    const p = await load('2026-10-31T12:00:00', ['2026-11-10', '2026-12-05']);
    assert.equal(monthLabel(p), 'October 2026');
    next(p);
    assert.equal(monthLabel(p), 'November 2026');
    assert.equal(p.$$('#calGrid .cal-day').length, 30);
    assert.deepEqual(p.$$('#calGrid .cal-day.available').map(c => c.textContent), ['10']);
    next(p);
    assert.equal(monthLabel(p), 'December 2026');
    assert.deepEqual(p.$$('#calGrid .cal-day.available').map(c => c.textContent), ['5']);
    p.close();
});

test('a1: prev from March 31 shows February, then January', async () => {
    const p = await load('2026-03-31T12:00:00');
    prev(p);
    assert.equal(monthLabel(p), 'February 2026');
    assert.equal(p.$$('#calGrid .cal-day').length, 28);
    prev(p);
    assert.equal(monthLabel(p), 'January 2026');
    p.close();
});

test('a1: every month is visited once going forward from January 31', async () => {
    const p = await load('2026-01-31T12:00:00');
    const seen = [monthLabel(p)];
    for (let i = 0; i < 12; i++) { next(p); seen.push(monthLabel(p)); }
    assert.deepEqual(seen.slice(0, 4), ['January 2026', 'February 2026', 'March 2026', 'April 2026']);
    assert.equal(seen[12], 'January 2027');
    assert.equal(new Set(seen).size, 13);
    p.close();
});

test('navigating back to the current month shows today marked again', async () => {
    const p = await load('2026-10-31T12:00:00');
    next(p);
    assert.equal(p.$$('#calGrid .cal-day.today').length, 0);
    prev(p);
    assert.equal(p.$$('#calGrid .cal-day.today').length, 1);
    assert.equal(cell(p, 31).classList.contains('today'), true);
    p.close();
});

test('earlier months are entirely past', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-09-20']);
    prev(p);
    assert.equal(p.$$('#calGrid .cal-day').length, p.$$('#calGrid .cal-day.past').length);
    assert.equal(p.$$('#calGrid .cal-day.available').length, 0);
    p.close();
});

// ── a2: local today ─────────────────────────────────────────
test('a2: late evening local time still counts today as today and bookable', async () => {
    // 20:00 in Chicago is already 2026-11-08 in UTC
    const p = await load('2026-11-07T20:00:00', ['2026-11-07', '2026-11-08']);
    assert.ok(cell(p, 7).classList.contains('today'), 'the 7th is today');
    assert.ok(!cell(p, 7).classList.contains('past'), 'today is not past');
    assert.ok(cell(p, 7).classList.contains('available'));
    assert.ok(!cell(p, 8).classList.contains('today'));
    assert.ok(cell(p, 8).classList.contains('available'));
    assert.ok(cell(p, 6).classList.contains('past'));
    assert.equal(p.$$('#calGrid .cal-day.today').length, 1);
    p.close();
});

test('a2: late evening today can be picked into the booking form', async () => {
    const p = await load('2026-11-07T23:30:00', ['2026-11-07']);
    click(p, cell(p, 7));
    assert.equal(p.$('#b-date').value, '2026-11-07');
    assert.equal(p.$('#b-date').min, '2026-11-07');
    p.close();
});

// ── picking a date ──────────────────────────────────────────
test('clicking an available day fills the form date and marks it selected', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20', '2026-10-22']);
    click(p, cell(p, 20));
    assert.equal(p.$('#b-date').value, '2026-10-20');
    assert.ok(cell(p, 20).classList.contains('selected'));
    p.close();
});

test('picking a second day moves the selection', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20', '2026-10-22']);
    click(p, cell(p, 20));
    click(p, cell(p, 22));
    assert.equal(p.$('#b-date').value, '2026-10-22');
    assert.deepEqual(p.$$('#calGrid .cal-day.selected').map(c => c.textContent), ['22']);
    p.close();
});

test('past and unavailable days ignore clicks', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-05', '2026-10-20']);
    click(p, cell(p, 5));
    click(p, cell(p, 21));
    assert.equal(p.$('#b-date').value, '');
    assert.equal(p.$$('#calGrid .cal-day.selected').length, 0);
    p.close();
});

test('the selection survives leaving and returning to its month, and shows only there', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20', '2026-11-20']);
    click(p, cell(p, 20));
    next(p);
    assert.equal(p.$$('#calGrid .cal-day.selected').length, 0);
    assert.equal(p.$('#b-date').value, '2026-10-20');
    prev(p);
    assert.deepEqual(p.$$('#calGrid .cal-day.selected').map(c => c.textContent), ['20']);
    p.close();
});

test('picking a day focuses the name field after the scroll delay', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20']);
    click(p, cell(p, 20));
    assert.notEqual(p.document.activeElement, p.$('#b-name'));
    await p.settle(700);
    assert.equal(p.document.activeElement, p.$('#b-name'));
    p.close();
});

// ── a5: reset clears the highlight ──────────────────────────
function fillBooking(p) {
    fill(p, '#b-name', 'Jane Doe');
    fill(p, '#b-email', 'jane@example.com');
    p.$('#b-service').innerHTML = '<option value="">Select...</option><option>Weeding</option>';
    fill(p, '#b-service', 'Weeding');
}
const submit = p => p.$('#bookingForm').dispatchEvent(new p.window.Event('submit', { bubbles: true, cancelable: true }));

test('a5: a bot-path submit resets the form and clears the highlighted day', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20']);
    click(p, cell(p, 20));
    fillBooking(p);
    fill(p, '.hp-field input', 'http://spam.example');
    submit(p);
    await p.settle();
    assert.equal(p.$('#b-date').value, '');
    assert.equal(p.$$('#calGrid .cal-day.selected').length, 0);
    assert.equal(p.$('#bookSuccess').style.display, 'block');
    assert.equal(Object.keys(demoData(p, 'bookings')).length, 0, 'nothing saved for a bot');
    p.close();
});

test('a5: a saved booking resets the form and clears the highlighted day', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20']);
    click(p, cell(p, 20));
    fillBooking(p);
    await p.settle(3200); // looksLikeBot() treats submits in the first 3 s as bots
    submit(p);
    await p.settle(50);
    assert.equal(p.$('#bookSuccess').style.display, 'block');
    const saved = Object.values(demoData(p, 'bookings'));
    assert.equal(saved.length, 1);
    assert.equal(saved[0].date, '2026-10-20');
    assert.equal(p.$('#b-date').value, '');
    assert.equal(p.$$('#calGrid .cal-day.selected').length, 0);
    // second request: the day is not pre-marked, and can be picked again
    click(p, cell(p, 20));
    assert.deepEqual(p.$$('#calGrid .cal-day.selected').map(c => c.textContent), ['20']);
    p.close();
});

test('a failed save keeps the form and the highlighted day', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20']);
    click(p, cell(p, 20));
    fillBooking(p);
    p.eval("db.collection = () => ({ add: () => Promise.reject(new Error('offline')) })");
    await p.settle(3200);
    submit(p);
    await p.settle(50);
    assert.equal(p.$('#b-date').value, '2026-10-20');
    assert.deepEqual(p.$$('#calGrid .cal-day.selected').map(c => c.textContent), ['20']);
    assert.notEqual(p.$('#bookSuccess').style.display, 'block');
    p.close();
});

test('submitting without a date reports it and leaves the calendar alone', async () => {
    const p = await load('2026-10-10T12:00:00', ['2026-10-20']);
    fillBooking(p);
    submit(p);
    await p.settle();
    assert.ok(p.$('#b-date').closest('.form-group').classList.contains('is-invalid'));
    assert.equal(p.$$('#calGrid .cal-day.selected').length, 0);
    p.close();
});
