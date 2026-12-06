process.env.TZ = 'America/Chicago';
// B25: optional SITE_CONFIG.locale for month and day names in both calendars, and the moved copy keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, submit } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const EN_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

async function both(config) {
    const pub = await loadPage('index.html', { now: NOW, config });
    const adm = await loadPage('admin.html', { now: NOW, config });
    await adm.settle(50);
    const days = (p, sel) => [...p.document.querySelectorAll(sel + ' .cal-day-name')].map(e => e.textContent);
    const out = {
        pubMonth: pub.$('#calMonth').textContent, pubDays: days(pub, '#calGrid'),
        admMonth: adm.$('#adminCalMonth').textContent, admDays: days(adm, '#adminCalGrid'),
        fmt: adm.window.fmtDate('2026-03-05'),
        errors: [...pub.errors, ...adm.errors].map(e => e.message),
    };
    pub.close(); adm.close();
    return out;
}

test('no locale key: English month header, two-letter day names, "Mar 5"', async () => {
    const r = await both(undefined);
    assert.equal(r.pubMonth, 'March 2026');
    assert.equal(r.admMonth, 'March 2026');
    assert.deepEqual(r.pubDays, EN_DAYS);
    assert.deepEqual(r.admDays, EN_DAYS);
    assert.equal(r.fmt, 'Mar 5');
    assert.deepEqual(r.errors, []);
});

test('locale de-DE: "März 2026" and German day names in both calendars', async () => {
    const r = await both({ locale: 'de-DE' });
    assert.equal(r.pubMonth, 'März 2026');
    assert.equal(r.admMonth, 'März 2026');
    assert.deepEqual(r.pubDays, ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']);
    assert.deepEqual(r.admDays, r.pubDays);
    assert.deepEqual(r.errors, []);
});

test('locale fr-FR: the admin short date is French', async () => {
    const r = await both({ locale: 'fr-FR' });
    assert.equal(r.fmt, '5 mars');
    assert.equal(r.pubMonth, 'mars 2026');
});

test('an invalid locale (bad tag, a number, an array, empty) falls back to English without page errors', async () => {
    // An array would pass Intl's own check (it reads ['de-DE'] as a list), so the string check matters.
    for (const locale of ['xx-!!', 42, ['de-DE'], '', null]) {
        const r = await both({ locale });
        assert.equal(r.pubMonth, 'March 2026', String(locale));
        assert.equal(r.admMonth, 'March 2026', String(locale));
        assert.deepEqual(r.pubDays, EN_DAYS);
        assert.equal(r.fmt, 'Mar 5');
        assert.deepEqual(r.errors, [], String(locale));
    }
});

test('a moved copy key set in config shows on the page; the default is unchanged without it', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { copy: { fieldRequired: 'Pflichtfeld', selectOption: 'Bitte wählen', otherOption: 'Sonstiges' } } });
    submit(page, '#bookingForm');
    assert.equal(page.$('#bookingForm .field-error').textContent, 'Pflichtfeld');
    const opts = [...page.$('#b-service').options].map(o => o.textContent);
    assert.equal(opts[0], 'Bitte wählen');
    assert.equal(opts[opts.length - 1], 'Sonstiges');
    page.close();
    const plain = await loadPage('index.html', { now: NOW });
    submit(plain, '#bookingForm');
    assert.equal(plain.$('#bookingForm .field-error').textContent, 'This field is required.');
    plain.close();
});
