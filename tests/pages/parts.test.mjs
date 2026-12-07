// B32: part-of-day availability. admin.html: a click cycles a day through closed, all day,
// morning, afternoon; part-days are half filled with the part in the title; the save keeps
// parts only for listed days and leaves the key out when none are left; the whole-day
// helpers (Add weekdays, Clear month, iCal import) clear the part of a day they touch.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadPage, click, fill, submit, demoData, ROOT } from './harness.mjs';

const NOW = '2026-11-07T10:00:00';
const seed = (dates, parts, extra = {}) => ({
    seed: { config: { settings: { availableDates: dates, ...(parts === undefined ? {} : { availableParts: parts }), ...extra } } },
});

async function admin(opts = {}) {
    const page = await loadPage('admin.html', { now: NOW, ...opts });
    await page.settle(50);
    return page;
}
const day = (page, n) => page.$$('#adminCalGrid .cal-day:not(.empty)')[n - 1];
const parts = page => ({ ...page.eval('config.availableParts') });
const dates = page => [...page.eval('config.availableDates')];
async function save(page) {
    click(page, '#saveBtn');
    await page.settle(30);
    return demoData(page, 'config').settings;
}

test('B32b: a click cycles closed, all day, morning, afternoon, closed', async () => {
    const page = await admin(seed([]));
    const el = day(page, 10);
    click(page, el);
    assert.deepEqual(dates(page), ['2026-11-10']);
    assert.deepEqual(parts(page), {});
    assert.ok(el.classList.contains('available') && !el.classList.contains('part-am') && !el.classList.contains('part-pm'));
    assert.equal(el.getAttribute('title'), null);
    click(page, el);
    assert.deepEqual(parts(page), { '2026-11-10': 'am' });
    assert.ok(el.classList.contains('available') && el.classList.contains('part-am'));
    assert.equal(el.title, 'Morning');
    click(page, el);
    assert.deepEqual(parts(page), { '2026-11-10': 'pm' });
    assert.ok(el.classList.contains('part-pm') && !el.classList.contains('part-am'));
    assert.equal(el.title, 'Afternoon');
    click(page, el);
    assert.deepEqual(dates(page), []);
    assert.deepEqual(parts(page), {});
    assert.ok(!el.classList.contains('available') && !el.classList.contains('part-pm'));
    assert.equal(el.getAttribute('title'), null);
    page.close();
});

test('B32b: the count line counts days, part-days included', async () => {
    const page = await admin(seed(['2026-11-10', '2026-11-11'], { '2026-11-11': 'pm' }));
    assert.equal(page.$('#calCount').textContent, '2 dates available');
    click(page, day(page, 10)); // all day -> morning: still one day
    assert.equal(page.$('#calCount').textContent, '2 dates available');
    page.close();
});

test('B32b: saved parts draw half filled with the part in the title, and the legend is shown', async () => {
    const page = await admin(seed(['2026-11-10', '2026-11-11', '2026-11-12'], { '2026-11-11': 'am', '2026-11-12': 'pm' }));
    assert.ok(!day(page, 10).classList.contains('part-am') && !day(page, 10).classList.contains('part-pm'));
    assert.ok(day(page, 11).classList.contains('part-am'));
    assert.equal(day(page, 11).title, 'Morning');
    assert.ok(day(page, 12).classList.contains('part-pm'));
    assert.equal(day(page, 12).title, 'Afternoon');
    assert.deepEqual(page.$$('#calLegend b').map(b => b.textContent), ['All day', 'Morning', 'Afternoon']);
    page.close();
});

test('B32b: legend and titles take the copy overrides', async () => {
    const page = await admin({
        ...seed(['2026-11-11'], { '2026-11-11': 'am' }),
        config: { copy: { partAm: 'Mornings', partPm: 'Afternoons', partDay: 'Whole day' } },
    });
    assert.equal(day(page, 11).title, 'Mornings');
    assert.deepEqual(page.$$('#calLegend b').map(b => b.textContent), ['Whole day', 'Mornings', 'Afternoons']);
    page.close();
});

test('B32b: an old list with no parts map reads as all day and saves without the key', async () => {
    const page = await admin(seed(['2026-11-10']));
    assert.deepEqual(parts(page), {});
    assert.equal(page.$$('#adminCalGrid .part-am, #adminCalGrid .part-pm').length, 0);
    const saved = await save(page);
    assert.deepEqual(saved.availableDates, ['2026-11-10']);
    assert.ok(!('availableParts' in saved));
    page.close();
});

test('B32b: bad values and parts of unlisted days are ignored on load and dropped on save', async () => {
    const page = await admin(seed(['2026-11-10', '2026-11-11'],
        { '2026-11-10': 'evening', '2026-11-11': 'pm', '2026-11-20': 'am', '2026-11-12': 'AM' }));
    assert.deepEqual(parts(page), { '2026-11-11': 'pm' });
    assert.equal(page.$$('#adminCalGrid .part-am, #adminCalGrid .part-pm').length, 1);
    const saved = await save(page);
    assert.deepEqual(saved.availableParts, { '2026-11-11': 'pm' });
    page.close();
});

test('B32b: a parts value that is not a map loads as no parts', async () => {
    for (const bad of [['2026-11-10'], 'am', null, 5]) {
        const page = await admin(seed(['2026-11-10'], bad));
        assert.deepEqual(parts(page), {});
        const saved = await save(page);
        assert.ok(!('availableParts' in saved), JSON.stringify(bad));
        page.close();
    }
});

test('B32b: save writes parts only for days still listed, and no key once the last part is gone', async () => {
    const page = await admin(seed([]));
    click(page, day(page, 10)); click(page, day(page, 10));           // 10: morning
    click(page, day(page, 11)); click(page, day(page, 11)); click(page, day(page, 11)); // 11: afternoon
    let saved = await save(page);
    assert.deepEqual(saved.availableDates, ['2026-11-10', '2026-11-11']);
    assert.deepEqual(saved.availableParts, { '2026-11-10': 'am', '2026-11-11': 'pm' });
    // A part left behind for a day that is no longer listed is not written
    page.eval('config.availableDates = ["2026-11-11"]');
    saved = await save(page);
    assert.deepEqual(saved.availableParts, { '2026-11-11': 'pm' });
    click(page, day(page, 11)); // afternoon -> closed
    saved = await save(page);
    assert.deepEqual(saved.availableDates, []);
    assert.ok(!('availableParts' in saved));
    page.close();
});

test('B32b: Add weekdays turns the part-days it touches into whole days, weekends keep theirs', async () => {
    // Nov 10 is a Tuesday, Nov 14 a Saturday
    const page = await admin(seed(['2026-11-10', '2026-11-14', '2026-12-01'], { '2026-11-10': 'am', '2026-11-14': 'pm', '2026-12-01': 'am' }));
    click(page, '#addWeekdaysBtn');
    assert.deepEqual(parts(page), { '2026-11-14': 'pm', '2026-12-01': 'am' });
    assert.ok(!day(page, 10).classList.contains('part-am'));
    assert.ok(day(page, 14).classList.contains('part-pm'));
    page.close();
});

test('B32b: Clear month drops the parts of the shown month only', async () => {
    const page = await admin(seed(['2026-11-10', '2026-12-01'], { '2026-11-10': 'am', '2026-12-01': 'pm' }));
    click(page, '#clearMonthBtn');
    assert.deepEqual(dates(page), ['2026-12-01']);
    assert.deepEqual(parts(page), { '2026-12-01': 'pm' });
    page.close();
});

test('B32b: iCal Merge makes imported days whole, Replace clears every part', async () => {
    let page = await admin(seed(['2026-11-10', '2026-11-11'], { '2026-11-10': 'am', '2026-11-11': 'pm' }));
    page.window.importDates(['2026-11-11', '2026-11-12'], true);
    assert.deepEqual(dates(page), ['2026-11-10', '2026-11-11', '2026-11-12']);
    assert.deepEqual(parts(page), { '2026-11-10': 'am' });
    page.close();
    page = await admin(seed(['2026-11-10', '2026-11-11'], { '2026-11-10': 'am', '2026-11-11': 'pm' }));
    page.window.importDates(['2026-11-10'], false);
    assert.deepEqual(dates(page), ['2026-11-10']);
    assert.deepEqual(parts(page), {});
    page.close();
});

test('B32b: a busy part-day keeps the busy title', async () => {
    const page = await admin({
        ...seed(['2026-11-11'], { '2026-11-11': 'am' }),
        beforeApp(w) {
            const prev = w.fetch;
            w.fetch = async (url, init) => {
                if (/mailer\.php/.test(String(url)) && JSON.parse(init.body).form === 'busy_dates') {
                    return new w.Response(JSON.stringify({ ok: true, dates: ['2026-11-11'] }), { status: 200 });
                }
                return prev(url, init);
            };
        },
    });
    await page.settle(30);
    assert.ok(day(page, 11).classList.contains('busy'));
    assert.match(day(page, 11).title, /Busy/);
    page.close();
});

// ── B32c: the public calendar and the booking form ──────────────

const TEMPLATES = readFileSync(path.join(ROOT, 'email-templates.json'), 'utf8');
const SERVICES = [{ id: 's1', icon: 'M', name: 'Mowing', desc: 'Cut', active: true }];
async function visitor(dates, parts, extra = {}) {
    const page = await loadPage('index.html', { now: NOW, seed: { config: { settings: {
        email: 'hello@example.com', theme: 'grove', services: SERVICES, faq: [], testimonials: [],
        availableDates: dates, ...(parts === undefined ? {} : { availableParts: parts }),
    } }, ...extra } });
    await page.settle(30);
    const D = page.window.Date, orig = D.now.bind(D);
    D.now = () => orig() + 5000;   // past the 3 s bot check
    const calls = [];
    const prev = page.window.fetch;
    page.window.fetch = async (u, init) => { calls.push(JSON.parse(init.body)); return prev(u, init); };
    return { page, calls };
}
const cell = (page, n) => page.$$('#calGrid .cal-day')[n - 1];
const partShown = page => !page.$('#b-part-wrap').hidden;
const partOptions = page => page.$$('#b-part option').map(o => [o.value, o.textContent]);
function fillVisitor(page, date) {
    fill(page, '#b-name', 'Jane Smith');
    fill(page, '#b-email', 'jane@email.com');
    fill(page, '#b-service', 'Mowing');
    fill(page, '#b-date', date);
}
const bookings = page => Object.values(demoData(page, 'bookings'));

test('B32c: an old list with no parts map reads all day on the public page', async () => {
    const { page } = await visitor(['2026-11-10', '2026-11-12']);
    for (const n of [10, 12]) {
        assert.ok(cell(page, n).classList.contains('available'));
        assert.ok(!/part-/.test(cell(page, n).className), `day ${n} is whole`);
        assert.equal(cell(page, n).title, 'Available — click to book');
    }
    assert.equal(partShown(page), false, 'hidden until a date is picked');
    click(page, '#calGrid .cal-day.available');
    assert.equal(page.$('#b-date').value, '2026-11-10');
    assert.equal(partShown(page), true);
    assert.deepEqual(partOptions(page), [['', 'Any time'], ['am', 'Morning'], ['pm', 'Afternoon']]);
    assert.equal(page.$('#b-part').value, '', 'Any time by default');
    assert.equal(page.$('label[for="b-part"]').textContent, 'Time of day');
    page.close();
});

test('B32c: part-days are drawn half filled with the part in the title', async () => {
    const { page } = await visitor(['2026-11-10', '2026-11-11', '2026-11-12'], { '2026-11-10': 'am', '2026-11-11': 'pm' });
    assert.ok(cell(page, 10).classList.contains('part-am'));
    assert.ok(cell(page, 11).classList.contains('part-pm'));
    assert.ok(!/part-/.test(cell(page, 12).className));
    assert.match(cell(page, 10).title, /\(Morning\)$/);
    assert.match(cell(page, 11).title, /\(Afternoon\)$/);
    assert.ok(page.$('style').textContent.includes('.cal-day.available.part-am {'), 'the half fill is styled');
    page.close();
});

test('B32c: a part-day limits the choice to its part, preselected; an all-day day offers all three', async () => {
    const { page } = await visitor(['2026-11-10', '2026-11-11', '2026-11-12'], { '2026-11-10': 'am', '2026-11-11': 'pm' });
    click(page, '#calGrid .cal-day.part-pm');
    assert.equal(page.$('#b-date').value, '2026-11-11');
    assert.deepEqual(partOptions(page), [['pm', 'Afternoon']]);
    assert.equal(page.$('#b-part').value, 'pm');
    fill(page, '#b-date', '2026-11-10');   // typed into the date field
    assert.deepEqual(partOptions(page), [['am', 'Morning']]);
    fill(page, '#b-date', '2026-11-12');
    assert.deepEqual(partOptions(page).map(o => o[0]), ['', 'am', 'pm']);
    assert.equal(page.$('#b-part').value, '');
    page.close();
});

test('B32c: copy overrides name the choices', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { copy: { partAm: 'Mornings', partPm: 'Afternoons', partAny: 'Whenever' } },
        seed: { config: { settings: { availableDates: ['2026-11-10', '2026-11-11'], availableParts: { '2026-11-11': 'am' } } } } });
    await page.settle(30);
    fill(page, '#b-date', '2026-11-10');
    assert.deepEqual(partOptions(page).map(o => o[1]), ['Whenever', 'Mornings', 'Afternoons']);
    assert.match(cell(page, 11).title, /\(Mornings\)$/);
    page.close();
});

test('B32c: bad parts values, parts of unlisted days and a non-map read as all day', async () => {
    for (const parts of [{ '2026-11-10': 'evening', '2026-11-20': 'am' }, ['am'], 'am']) {
        const { page } = await visitor(['2026-11-10'], parts);
        assert.ok(!/part-/.test(cell(page, 10).className));
        assert.ok(!page.$('#calGrid .part-am'), 'the unlisted day draws nothing');
        fill(page, '#b-date', '2026-11-10');
        assert.equal(partOptions(page).length, 3);
        page.close();
    }
});

test('B32c: a chosen part is saved and sent; Any time saves and sends none', async () => {
    const { page, calls } = await visitor(['2026-11-10', '2026-11-12'], { '2026-11-10': 'am' });
    fillVisitor(page, '2026-11-12');
    fill(page, '#b-part', 'pm');
    submit(page, '#bookingForm');
    await page.settle();
    fillVisitor(page, '2026-11-12');
    submit(page, '#bookingForm');
    await page.settle();
    fillVisitor(page, '2026-11-10');
    submit(page, '#bookingForm');
    await page.settle();
    const rows = bookings(page);
    const sent = calls.filter(c => c.form === 'booking');
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map(r => r.part ?? null).sort(), ['am', 'pm', null].sort());
    assert.ok(rows.some(r => r.date === '2026-11-12' && !('part' in r)), 'Any time leaves the field out');
    assert.ok(rows.some(r => r.date === '2026-11-10' && r.part === 'am'), 'a part-day books its part');
    assert.deepEqual(sent.map(c => c.vars.part ?? null), ['pm', null, 'am']);
    assert.equal(partShown(page), false, 'the reset hides the choice again');
    page.close();
});

test('B32c: a part set behind the hidden choice is not saved', async () => {
    const { page } = await visitor(['2026-11-12']);
    fillVisitor(page, '2026-11-12');
    page.$('#b-part').value = 'am';
    page.$('#b-part-wrap').hidden = true;
    submit(page, '#bookingForm');
    await page.settle();
    assert.ok(!('part' in bookings(page)[0]));
    page.close();
});

test('B32c: a busy part-day stays hidden', async () => {
    const { page } = await visitor(['2026-11-10', '2026-11-11'], { '2026-11-10': 'am', '2026-11-11': 'pm' },
        { busy: { feed: { host: 'calendar.example.com', dates: ['2026-11-10'], importedAt: 0 } } });
    await page.settle(30);
    assert.ok(!cell(page, 10).classList.contains('available'), 'busy blocks the whole day');
    assert.ok(!cell(page, 10).classList.contains('part-am'));
    assert.ok(cell(page, 11).classList.contains('part-pm'));
    fill(page, '#b-date', '2026-11-10');
    assert.equal(partOptions(page).length, 3, 'a typed busy day is not offered as a part-day');
    page.close();
});

test('B32c: the demo seeds a morning and an afternoon part-day', async () => {
    const page = await loadPage('index.html', { now: NOW });
    await page.settle(30);
    assert.equal(page.$$('#calGrid .part-am').length, 1);
    assert.equal(page.$$('#calGrid .part-pm').length, 1);
    const parts = demoData(page, 'config').settings.availableParts;
    assert.deepEqual(Object.values(parts).sort(), ['am', 'pm']);
    page.close();
});

// ── B32c: admin booking card, mail vars, CSV ────────────────────

const B = (extra = {}) => ({
    name: 'Ann', email: 'ann@example.com', service: 'Mowing', date: '2026-11-20', time: '', notes: 'gate',
    status: 'pending', createdAt: 1000, ...extra,
});
const mailCalls = [];
async function adminWith(opts = {}) {
    mailCalls.length = 0;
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
                    if (body.form !== 'cron_status' && body.form !== 'busy_dates') {
                        mailCalls.push({ url: String(url), body });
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

test('B32c admin: the booking card shows the part for "am" and "pm" only', async () => {
    const page = await adminWith({ seed: { bookings: {
        a: B({ part: 'am' }), p: B({ part: 'pm', createdAt: 990 }), n: B({ createdAt: 980 }), x: B({ part: '<b>noon</b>', createdAt: 970 }),
    } } });
    await page.window.loadBookings();
    const badge = id => page.$(`.booking-card[data-id="${id}"] .booking-badge.part`)?.textContent ?? null;
    assert.equal(badge('a'), 'Morning');
    assert.equal(badge('p'), 'Afternoon');
    assert.equal(badge('n'), null);
    assert.equal(badge('x'), null, 'an unknown value shows nothing');
    assert.equal(page.$('.booking-card b'), null);
    page.close();
});

test('B32c admin: confirming sends part to the confirmation mail, an unknown value as any time', async () => {
    const page = await adminWith({ seed: { bookings: { a: B({ part: 'pm' }), x: B({ part: 'dusk', createdAt: 900 }) }, private: { calendar: { method: 'email', email: 'me@x.com' } } } });
    await page.window.loadBookings();
    click(page, '.booking-card[data-id="a"] .bk-confirm');
    await page.settle(20);
    click(page, '.booking-card[data-id="x"] .bk-confirm');
    await page.settle(20);
    const mail = mailCalls.filter(c => c.url.includes('mailer') && c.body.form === 'booking_confirmed');
    assert.deepEqual(mail.map(c => c.body.vars.part), ['pm', '']);
    page.close();
});

test('B32c admin: the template hints and defaults carry {part} after {repeat}', async () => {
    const page = await adminWith();
    const types = page.eval('EMAIL_TEMPLATE_TYPES');
    const t = JSON.parse(TEMPLATES);
    for (const key of ['booking_admin', 'booking_visitor', 'booking_confirmed']) {
        assert.match(types.find(x => x.key === key).hint, /\{part\}/, key);
        assert.ok(t[key].body.includes('{repeat}{part}'), key);
    }
    page.close();
});

test('B32c admin: the bookings CSV has a part column after repeat', async () => {
    const state = { blobs: [] };
    const page = await adminWith({ seed: { bookings: { a1: B({ part: 'am' }), a2: B({ part: 'x', createdAt: 900 }) } }, beforeApp: w => {
        w.URL.createObjectURL = blob => { state.blobs.push(blob); return 'blob:x'; };
        w.URL.revokeObjectURL = () => {};
        w.HTMLAnchorElement.prototype.click = () => {};
    } });
    click(page, '#exportBookingsBtn');
    await page.settle(20);
    const text = Buffer.from(await state.blobs.at(-1).arrayBuffer()).toString('utf8');
    const lines = text.split('\r\n');
    assert.ok(lines[0].includes('"repeat","part"'), lines[0]);
    assert.equal(lines[0].split(',').filter(c => c === '"part"').length, 1);
    assert.ok(lines[0].includes('"part","price","quoteId"'), 'B33c: price and quoteId follow the part');
    assert.ok(lines.slice(1).some(l => l.split(',').includes('"am"')), 'the part is exported');
    assert.ok(!text.includes('"x"'), 'an unknown value exports empty');
    page.close();
});
