// B32: part-of-day availability. admin.html: a click cycles a day through closed, all day,
// morning, afternoon; part-days are half filled with the part in the title; the save keeps
// parts only for listed days and leaves the key out when none are left; the whole-day
// helpers (Add weekdays, Clear month, iCal import) clear the part of a day they touch.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, click, demoData } from './harness.mjs';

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
