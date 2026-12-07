// admin.html availability grid and iCal import.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, click } from './harness.mjs';

const NOW = '2026-11-07T10:00:00';

async function admin(opts = {}) {
    const page = await loadPage('admin.html', { now: NOW, ...opts });
    await page.settle(50);
    return page;
}
const cal = lines => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR'].join('\r\n');
const ev = (...props) => ['BEGIN:VEVENT', ...props, 'END:VEVENT'].join('\r\n');
const parse = (page, text) => [...page.window.parseIcal(text)];
const seedDates = dates => ({ seed: { config: { settings: { availableDates: dates } } } });

// Wrap fetch so ical-proxy.php answers with the given feed.
function withFeed(feed, status = 200) {
    const calls = [];
    return {
        calls,
        beforeApp(w) {
            const inner = w.fetch;
            w.fetch = async (url, init) => {
                if (/ical-proxy\.php/.test(String(url))) {
                    calls.push({ url: String(url), method: init && init.method, body: init && init.body });
                    return new w.Response(feed, { status });
                }
                return inner(url, init);
            };
        },
    };
}

async function syncWith(feedText, opts = {}, status = 200) {
    const feed = withFeed(feedText, status);
    const page = await admin({ beforeApp: feed.beforeApp, ...opts });
    page.$('#cfg-ical').value = 'https://example.com/a.ics';
    await page.window.syncCalendar();
    return { page, feed };
}

// ---- Availability grid ----

test('grid renders the month, marks today and available dates', async () => {
    const page = await admin(seedDates(['2026-11-12', '2026-11-20']));
    assert.equal(page.$('#adminCalMonth').textContent, 'November 2026');
    assert.equal(page.$$('#adminCalGrid .cal-day:not(.empty)').length, 30);
    // Nov 1 2026 is a Sunday: no leading blanks
    assert.equal(page.$$('#adminCalGrid .cal-day.empty').length, 0);
    assert.equal(page.$$('#adminCalGrid .cal-day-name').length, 7);
    const today = page.$$('#adminCalGrid .cal-day.today');
    assert.equal(today.length, 1);
    assert.equal(today[0].textContent, '7');
    assert.deepEqual(page.$$('#adminCalGrid .cal-day.available').map(e => e.textContent), ['12', '20']);
    assert.equal(page.$('#calCount').textContent, '2 dates available');
    page.close();
});

test('month navigation re-renders with leading blanks for the weekday of the 1st', async () => {
    const page = await admin();
    click(page, '#adminCalNext'); // December 2026 starts on a Tuesday
    assert.equal(page.$('#adminCalMonth').textContent, 'December 2026');
    assert.equal(page.$$('#adminCalGrid .cal-day.empty').length, 2);
    assert.equal(page.$$('#adminCalGrid .cal-day:not(.empty)').length, 31);
    assert.equal(page.$$('#adminCalGrid .cal-day.today').length, 0);
    click(page, '#adminCalPrev'); click(page, '#adminCalPrev'); click(page, '#adminCalPrev'); // September
    assert.equal(page.$('#adminCalMonth').textContent, 'September 2026');
    assert.equal(page.$$('#adminCalGrid .cal-day:not(.empty)').length, 30);
    page.close();
});

test('c7: today marker uses the local date late in the evening (UTC date is tomorrow)', async () => {
    // 20:00 Chicago (UTC-6) on Nov 7 is 02:00 UTC on Nov 8
    const page = await admin({ now: '2026-11-07T20:00:00' });
    assert.equal(page.$('#adminCalGrid .cal-day.today').textContent, '7');
    page.close();
});

test('clicking a day offers it and four clicks close it again, updating the count (singular and plural)', async () => {
    const page = await admin(seedDates([]));
    assert.equal(page.$('#calCount').textContent, '0 dates available');
    const day = n => page.$$('#adminCalGrid .cal-day:not(.empty)')[n - 1];
    click(page, day(15));
    assert.ok(day(15).classList.contains('available'));
    assert.equal(page.$('#calCount').textContent, '1 date available');
    click(page, day(3));
    assert.deepEqual([...page.eval('config.availableDates')], ['2026-11-03', '2026-11-15']); // sorted
    assert.equal(page.$('#calCount').textContent, '2 dates available');
    click(page, day(15)); click(page, day(15)); click(page, day(15)); // B32b: morning, afternoon, closed
    assert.ok(!day(15).classList.contains('available'));
    assert.deepEqual([...page.eval('config.availableDates')], ['2026-11-03']);
    assert.equal(page.$('#calCount').textContent, '1 date available');
    page.close();
});

test('clear month removes only the shown month', async () => {
    const page = await admin(seedDates(['2026-10-30', '2026-11-05', '2026-11-06', '2026-12-01']));
    click(page, '#clearMonthBtn');
    assert.deepEqual([...page.eval('config.availableDates')], ['2026-10-30', '2026-12-01']);
    assert.equal(page.$$('#adminCalGrid .cal-day.available').length, 0);
    assert.equal(page.$('#calCount').textContent, '2 dates available');
    page.close();
});

test('add weekdays fills Mon-Fri, skips weekends, keeps existing and does not duplicate', async () => {
    const page = await admin(seedDates(['2026-11-01', '2026-11-02']));
    click(page, '#addWeekdaysBtn');
    const dates = [...page.eval('config.availableDates')];
    // Nov 2026 has 21 weekdays; Nov 1 (Sunday) was already present
    assert.equal(dates.length, 22);
    assert.equal(new Set(dates).size, 22);
    assert.deepEqual([...dates].sort(), [...dates]);
    assert.ok(dates.includes('2026-11-01'));
    assert.ok(!dates.includes('2026-11-07') && !dates.includes('2026-11-08'));
    assert.ok(dates.includes('2026-11-30'));
    assert.equal(page.$$('#adminCalGrid .cal-day.available').length, 22);
    page.close();
});

// ---- parseIcal ----

test('parseIcal: all-day events use an exclusive DTEND', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20271210', 'DTEND;VALUE=DATE:20271211')])), ['2027-12-10']);
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20271210', 'DTEND;VALUE=DATE:20271213')])),
        ['2027-12-10', '2027-12-11', '2027-12-12']);
    page.close();
});

test('parseIcal: no DTEND gives the start date; missing or bad DTSTART is skipped', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271210T100000')])), ['2027-12-10']);
    assert.deepEqual(parse(page, cal([ev('SUMMARY:x'), ev('DTSTART:garbage')])), []);
    page.close();
});

test('parseIcal: sorted, de-duplicated, tolerates folded lines and bare LF', async () => {
    const page = await admin();
    const text = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20271215\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:2027\r\n 1201\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20271215\nEND:VEVENT\nEND:VCALENDAR';
    assert.deepEqual(parse(page, text), ['2027-12-01', '2027-12-15']);
    page.close();
});

test('c3: a timed event that ends after midnight keeps its last day', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271210T100000', 'DTEND:20271212T110000')])),
        ['2027-12-10', '2027-12-11', '2027-12-12']);
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271210T230000', 'DTEND:20271211T010000')])),
        ['2027-12-10', '2027-12-11']);
    page.close();
});

test('c3: a timed event ending exactly at midnight does not take the next day', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271210T100000', 'DTEND:20271212T000000')])),
        ['2027-12-10', '2027-12-11']);
    page.close();
});

test('c3: TZID timed events behave like floating times', async () => {
    const page = await admin();
    const text = cal([ev('DTSTART;TZID=America/Chicago:20271210T100000', 'DTEND;TZID=America/Chicago:20271211T150000')]);
    assert.deepEqual(parse(page, text), ['2027-12-10', '2027-12-11']);
    page.close();
});

test('parseIcal: a same-day timed event is one date', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271210T100000', 'DTEND:20271210T120000')])), ['2027-12-10']);
    page.close();
});

test('c4: UTC timestamps import on the local date', async () => {
    const page = await admin();
    // 03:00Z Dec 11 is 21:00 Dec 10 in Chicago
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271211T030000Z', 'DTEND:20271211T040000Z')])), ['2027-12-10']);
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271211T030000Z')])), ['2027-12-10']);
    // 15:00Z is 09:00 local, same date
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271211T150000Z')])), ['2027-12-11']);
    page.close();
});

test('c4: a UTC end is judged by its local time (after midnight keeps the day, at midnight does not)', async () => {
    const page = await admin();
    // 20:00 Dec 10 local to 02:00Z Dec 13 = 20:00 Dec 12 local
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271211T020000Z', 'DTEND:20271213T020000Z')])),
        ['2027-12-10', '2027-12-11', '2027-12-12']);
    // end 06:00Z Dec 13 = 00:00 Dec 13 local: exclusive
    assert.deepEqual(parse(page, cal([ev('DTSTART:20271211T020000Z', 'DTEND:20271213T060000Z')])),
        ['2027-12-10', '2027-12-11', '2027-12-12']);
    page.close();
});

test('parseIcal: spans that began in the past start at today', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261101', 'DTEND;VALUE=DATE:20261110')])),
        ['2026-11-07', '2026-11-08', '2026-11-09']);
    page.close();
});

test('c7: span start is the local today even late in the evening', async () => {
    const page = await admin({ now: '2026-11-07T20:00:00' });
    const out = parse(page, cal([ev('DTSTART;VALUE=DATE:20261101', 'DTEND;VALUE=DATE:20261110')]));
    assert.deepEqual(out, ['2026-11-07', '2026-11-08', '2026-11-09']);
    page.close();
});

test('c6: an ongoing event older than a year still yields its upcoming days', async () => {
    const page = await admin();
    const out = parse(page, cal([ev('DTSTART;VALUE=DATE:20251003', 'DTEND;VALUE=DATE:20261207')]));
    assert.equal(out.length, 30);
    assert.equal(out[0], '2026-11-07');
    assert.equal(out.at(-1), '2026-12-06');
    page.close();
});

test('parseIcal: a bad feed with DTEND centuries away is capped at 366 days', async () => {
    const page = await admin();
    const out = parse(page, cal([ev('DTSTART;VALUE=DATE:20261107', 'DTEND;VALUE=DATE:23261107')]));
    assert.equal(out.length, 366);
    assert.equal(out[0], '2026-11-07');
    page.close();
});

test('c9/B28: an RRULE the import cannot expand keeps its first date and is counted', async () => {
    const page = await admin();
    const out = page.window.parseIcal(cal([
        ev('DTSTART;VALUE=DATE:20271210', 'RRULE:FREQ=HOURLY'),
        ev('DTSTART;VALUE=DATE:20271211', 'RRULE;X=1:FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1'),
        ev('DTSTART;VALUE=DATE:20271212', 'RRULE:FREQ=WEEKLY;BYDAY=1MO'),
        ev('DTSTART;VALUE=DATE:20271213', 'RRULE:FREQ=DAILY;INTERVAL=0'),
        ev('DTSTART;VALUE=DATE:20271214', 'RRULE:garbage'),
        ev('DTSTART;VALUE=DATE:20271220'),
    ]));
    assert.deepEqual([...out], ['2027-12-10', '2027-12-11', '2027-12-12', '2027-12-13', '2027-12-14', '2027-12-20']);
    assert.equal(out.recurring, 5);
    assert.equal(page.window.parseIcal(cal([ev('DTSTART;VALUE=DATE:20271220')])).recurring, 0);
    page.close();
});

test('B28: weekly BYDAY with INTERVAL=2 and UNTIL, aligned to DTSTART\'s week', async () => {
    const page = await admin();
    const out = page.window.parseIcal(cal([
        ev('DTSTART;VALUE=DATE:20260105', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU;UNTIL=20261210'),
    ]));
    assert.deepEqual([...out], ['2026-11-09', '2026-11-11', '2026-11-23', '2026-11-25', '2026-12-07', '2026-12-09']);
    assert.equal(out.recurring, 0);
    page.close();
});

test('B28: COUNT counts from DTSTART, past occurrences included', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261101', 'RRULE:FREQ=DAILY;COUNT=10')])),
        ['2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10']);
    page.close();
});

test('B28: UNTIL is inclusive, as a date or a UTC date-time read on the local date', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261110', 'RRULE:FREQ=DAILY;UNTIL=20261113')])),
        ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']);
    // 03:00Z Nov 13 is 21:00 Nov 12 in Chicago
    assert.deepEqual(parse(page, cal([ev('DTSTART:20261110T090000', 'RRULE:FREQ=DAILY;UNTIL=20261113T030000Z')])),
        ['2026-11-10', '2026-11-11', '2026-11-12']);
    page.close();
});

test('B28: monthly BYDAY with ordinals (2TU, -1FR) and plain (every Tuesday)', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261110', 'RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=3')])),
        ['2026-11-10', '2026-12-08', '2027-01-12']);
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261127', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3')])),
        ['2026-11-27', '2026-12-25', '2027-01-29']);
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=MONTHLY;BYDAY=TU;COUNT=6')])),
        ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29', '2027-01-05']);
    page.close();
});

test('B28: monthly on the 31st skips short months; BYMONTHDAY=-1 is the last day', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261231', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=31;COUNT=4')])),
        ['2026-12-31', '2027-01-31', '2027-03-31', '2027-05-31']);
    // No BYMONTHDAY: DTSTART's day; the skipped November does not count towards COUNT
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261031', 'RRULE:FREQ=MONTHLY;COUNT=4')])),
        ['2026-12-31', '2027-01-31', '2027-03-31']);
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261130', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3')])),
        ['2026-11-30', '2026-12-31', '2027-01-31']);
    page.close();
});

test('B28: yearly on DTSTART\'s day, with BYMONTH, and Feb 29 skipped in other years', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20250315', 'RRULE:FREQ=YEARLY')])), ['2027-03-15']);
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20260105', 'RRULE:FREQ=YEARLY;BYMONTH=1,6')])),
        ['2027-01-05', '2027-06-05']);
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20240229', 'RRULE:FREQ=YEARLY')])), []);
    page.close();
});

test('B28: EXDATE lines (comma lists, dates or TZID date-times) remove occurrences', async () => {
    const page = await admin();
    const out = page.window.parseIcal(cal([ev(
        'DTSTART;TZID=America/Chicago:20261110T090000',
        'DTEND;TZID=America/Chicago:20261110T100000',
        'RRULE:FREQ=DAILY;COUNT=5',
        'EXDATE;VALUE=DATE:20261111,20261113',
        'EXDATE;TZID=America/Chicago:20261114T090000',
    )]));
    assert.deepEqual([...out], ['2026-11-10', '2026-11-12']);
    assert.equal(out.recurring, 0);
    page.close();
});

test('B28: each occurrence spans the days of the first; one still running today counts from today', async () => {
    const page = await admin();
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261113', 'DTEND;VALUE=DATE:20261115', 'RRULE:FREQ=WEEKLY;COUNT=2')])),
        ['2026-11-13', '2026-11-14', '2026-11-20', '2026-11-21']);
    assert.deepEqual(parse(page, cal([ev('DTSTART;VALUE=DATE:20261106', 'DTEND;VALUE=DATE:20261108', 'RRULE:FREQ=WEEKLY;COUNT=2')])),
        ['2026-11-07', '2026-11-13', '2026-11-14']);
    page.close();
});

test('B28: an unbounded daily rule stops at 366 days from today', async () => {
    const page = await admin();
    const out = parse(page, cal([ev('DTSTART;VALUE=DATE:20260101', 'RRULE:FREQ=DAILY')]));
    assert.equal(out.length, 366);
    assert.equal(out[0], '2026-11-07');
    assert.equal(out.at(-1), '2027-11-07');
    page.close();
});

test('fmtDate formats as short month and day', async () => {
    const page = await admin();
    assert.equal(page.window.fmtDate('2027-12-05'), 'Dec 5');
    assert.equal(page.window.fmtDate('2027-01-31'), 'Jan 31');
    page.close();
});

// ---- syncCalendar / importDates ----

const FEED = cal([
    ev('DTSTART;VALUE=DATE:20261105', 'DTEND;VALUE=DATE:20261106'), // past
    ev('DTSTART;VALUE=DATE:20261107', 'DTEND;VALUE=DATE:20261108'), // today
    ev('DTSTART;VALUE=DATE:20271210', 'DTEND;VALUE=DATE:20271211'),
]);

test('sync with no URL warns and does not fetch', async () => {
    const feed = withFeed(FEED);
    const page = await admin({ beforeApp: feed.beforeApp });
    page.$('#cfg-ical').value = '   ';
    await page.window.syncCalendar();
    assert.equal(feed.calls.length, 0);
    assert.match(page.$('#toast').textContent, /Enter an iCal URL/);
    page.close();
});

test('sync goes through ical-proxy.php and lists upcoming dates, today included', async () => {
    const feed = withFeed(FEED);
    const page = await admin({ beforeApp: feed.beforeApp });
    page.$('#cfg-ical').value = 'https://example.com/a b.ics';
    await page.window.syncCalendar();
    // admin-2: the feed address goes in a POST body, never the query string (access logs)
    assert.deepEqual(feed.calls, [{ url: 'ical-proxy.php', method: 'POST', body: JSON.stringify({ url: 'https://example.com/a b.ics' }) }]);
    const r = page.$('#syncResult');
    assert.equal(r.style.display, 'block');
    assert.match(r.textContent, /Found 2 upcoming dates/);
    assert.deepEqual([...r.querySelectorAll('.chip')].map(c => c.textContent), ['Nov 7', 'Dec 10']);
    assert.ok(!/recurring/.test(r.textContent));
    assert.equal(page.$('#syncBtn').disabled, false);
    assert.equal(page.$('#syncBtn').textContent, 'Sync from Calendar');
    page.close();
});

test('c7: sync keeps an event on the local today when the UTC date is already tomorrow', async () => {
    const { page } = await syncWith(FEED, { now: '2026-11-07T20:00:00' });
    assert.match(page.$('#syncResult').textContent, /Found 2 upcoming dates/);
    assert.equal(page.$('#syncResult .chip').textContent, 'Nov 7');
    page.close();
});

test('sync shows singular wording', async () => {
    const { page } = await syncWith(cal([ev('DTSTART;VALUE=DATE:20271210')]));
    assert.match(page.$('#syncResult').textContent, /Found 1 upcoming date(?!s)/);
    page.close();
});

test('sync caps the preview at 15 chips plus a +N more chip', async () => {
    const { page } = await syncWith(cal([ev('DTSTART;VALUE=DATE:20271201', 'DTEND;VALUE=DATE:20271221')])); // 20 days
    assert.equal(page.$$('#syncResult .chip').length, 16);
    assert.equal(page.$('#syncResult .chip.more').textContent, '+5 more');
    page.close();
});

test('B28: sync lists the dates of an expanded recurring event without the not-expanded note', async () => {
    const { page } = await syncWith(cal([ev('DTSTART;VALUE=DATE:20261109', 'RRULE:FREQ=WEEKLY;COUNT=3')]));
    const t = page.$('#syncResult').textContent;
    assert.match(t, /Found 3 upcoming dates/);
    assert.ok(!/recurring/.test(t));
    page.close();
});

test('c9: sync says how many recurring events were not expanded (singular)', async () => {
    const { page } = await syncWith(cal([ev('DTSTART;VALUE=DATE:20271210', 'RRULE:FREQ=HOURLY')]));
    assert.match(page.$('#syncResult').textContent, /1 recurring event was not expanded/);
    page.close();
});

test('c9: sync says how many recurring events were not expanded (plural)', async () => {
    const { page } = await syncWith(cal([
        ev('DTSTART;VALUE=DATE:20271210', 'RRULE:FREQ=HOURLY'),
        ev('DTSTART;VALUE=DATE:20271211', 'RRULE:FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1'),
    ]));
    assert.match(page.$('#syncResult').textContent, /2 recurring events were not expanded/);
    page.close();
});

test('c9: the recurring note also shows when nothing upcoming was found', async () => {
    const { page } = await syncWith(cal([ev('DTSTART;VALUE=DATE:20200105', 'DTEND;VALUE=DATE:20200106', 'RRULE:FREQ=WEEKLY;BYWEEKNO=1')]));
    const t = page.$('#syncResult').textContent;
    assert.match(t, /No upcoming events found/);
    assert.match(t, /1 recurring event was not expanded/);
    page.close();
});

test('sync failure shows the proxy error escaped and re-enables the button', async () => {
    const { page } = await syncWith('<b>nope</b>', {}, 502);
    const r = page.$('#syncResult');
    assert.match(r.textContent, /Sync failed: <b>nope<\/b>/);
    assert.equal(r.querySelector('b'), null);
    assert.equal(page.$('#syncBtn').disabled, false);
    assert.equal(page.$('#syncBtn').textContent, 'Sync from Calendar');
    page.close();
});

test('import replace sets the dates, hides the result, toasts, and shows the calendar tab', async () => {
    const { page } = await syncWith(FEED, seedDates(['2026-11-20']));
    click(page, '#importReplace');
    assert.deepEqual([...page.eval('config.availableDates')], ['2026-11-07', '2027-12-10']);
    assert.equal(page.$('#syncResult').style.display, 'none');
    assert.match(page.$('#toast').textContent, /2 dates imported/);
    assert.ok(page.$('#tab-calendar').classList.contains('active'));
    assert.deepEqual(page.$$('#adminCalGrid .cal-day.available').map(e => e.textContent), ['7']);
    page.close();
});

test('import merge unions with existing dates, sorted and unique', async () => {
    const { page } = await syncWith(FEED, seedDates(['2027-12-10', '2026-11-20']));
    click(page, '#importMerge');
    assert.deepEqual([...page.eval('config.availableDates')], ['2026-11-07', '2026-11-20', '2027-12-10']);
    page.close();
});
