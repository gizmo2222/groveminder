// admin.html Settings → Backup (B16): CSV downloads of bookings, testimonials and settings.
// URL.createObjectURL and the anchor click are captured, so the file text is read back here.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, click, toastText } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const BOM = String.fromCharCode(0xFEFF);

function captureDownloads(state) {
    return win => {
        win.URL.createObjectURL = blob => { state.blobs.push(blob); return 'blob:gm-' + state.blobs.length; };
        win.URL.revokeObjectURL = () => {};
        win.HTMLAnchorElement.prototype.click = function () { state.files.push({ href: this.href, name: this.download }); };
    };
}

async function open(opts = {}) {
    const state = { blobs: [], files: [] };
    const page = await loadPage('admin.html', { now: NOW, beforeApp: captureDownloads(state), ...opts });
    await page.settle(20);
    return { page, state };
}

async function download(page, state, btn) {
    click(page, btn);
    await page.settle(20);
    const blob = state.blobs.at(-1);
    const text = blob ? Buffer.from(await blob.arrayBuffer()).toString('utf8') : null;   // text() would drop the BOM
    return { text, file: state.files.at(-1) };
}

// Minimal CSV reader for the quoted output: every cell is "...".
function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', i = 0, quoted = false;
    for (; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (ch === '"') quoted = false;
            else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') { row.push(cell); cell = ''; }
        else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
        else cell += ch;
    }
    return rows;
}
const records = text => {
    const [head, ...rest] = parseCsv(text.replace(BOM, ''));
    return { head, rows: rest.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))) };
};

test('Backup buttons sit in Settings', async () => {
    const { page } = await open();
    assert.deepEqual(page.errors.map(e => e.message), []);
    for (const id of ['exportBookingsBtn', 'exportTestimonialsBtn', 'exportSettingsBtn']) {
        assert.ok(page.$('#tab-settings #' + id), id);
    }
    page.close();
});

test('bookings CSV: every booking, known columns first, BOM, CRLF, dated file name', async () => {
    const { page, state } = await open();
    const { text, file } = await download(page, state, '#exportBookingsBtn');
    assert.ok(text.startsWith(BOM + '"id","status","createdAt","date","time","service","name","email","phone","smsOptIn","notes"'), text.slice(0, 120));
    assert.ok(text.endsWith('\r\n'));
    assert.equal(file.name, "wren-s-garden-care-bookings-2026-03-15.csv");
    assert.equal(file.href, 'blob:gm-1');
    const { rows } = records(text);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map(r => r.id), ['b1', 'b2', 'b3']);          // newest first
    assert.equal(rows[1].notes, 'Away for a week — 30 house plants!');
    assert.equal(rows[1].name, 'Tom & Ellie');
    assert.equal(rows[2].status, 'confirmed');
    assert.match(toastText(page), /Downloaded 3 rows/);
    page.close();
});

test('bookings CSV is not cut at the 100 the Calendar tab shows', async () => {
    const bookings = {};
    for (let i = 0; i < 130; i++) {
        bookings['k' + String(i).padStart(3, '0')] = { name: 'N' + i, email: 'n@x.co', service: 'S', date: '2026-04-01', status: 'declined', createdAt: 1000 + i };
    }
    const { page, state } = await open({ seed: { bookings } });
    const { text } = await download(page, state, '#exportBookingsBtn');
    assert.equal(records(text).rows.length, 130);
    page.close();
});

test('cells are quoted, quotes doubled, formulas defused, extra fields kept, timestamps as ISO', async () => {
    const bookings = {
        x1: {
            name: '=HYPERLINK("http://evil","x")', email: '+1@x.co', service: '-sum', date: '2026-04-01',
            notes: 'line one\nline "two", end', status: 'confirmed', createdAt: 5, reminderQueued: true,
        },
    };
    const { page, state } = await open({ seed: { bookings } });
    const { text } = await download(page, state, '#exportBookingsBtn');
    const { head, rows } = records(text);
    assert.equal(head.at(-1), 'reminderQueued');
    assert.equal(rows[0].name, `'=HYPERLINK("http://evil","x")`);
    assert.equal(rows[0].email, "'+1@x.co");
    assert.equal(rows[0].service, "'-sum");
    assert.equal(rows[0].notes, 'line one\nline "two", end');
    assert.equal(rows[0].reminderQueued, 'true');
    assert.equal(rows[0].phone, '');
    // A Firestore Timestamp becomes ISO text
    const iso = page.eval(`csvCell({ toDate: () => new Date(Date.UTC(2026, 2, 1, 12)) })`);
    assert.equal(iso, '"2026-03-01T12:00:00.000Z"');
    assert.equal(page.eval(`csvCell(null)`), '""');
    assert.equal(page.eval(`csvCell({ a: 1 })`), '"{""a"":1}"');
    assert.equal(page.eval(`csvCell('@x') + csvCell('\\tx') + csvCell('a=b')`), `"'@x""'\tx""a=b"`);
    page.close();
});

test('testimonials CSV: approved from the settings, then pending submissions', async () => {
    const { page, state } = await open();
    const { text, file } = await download(page, state, '#exportTestimonialsBtn');
    assert.match(file.name, /-testimonials-2026-03-15\.csv$/);
    const { head, rows } = records(text);
    assert.deepEqual(head.slice(0, 7), ['status', 'name', 'role', 'stars', 'quote', 'createdAt', 'id']);
    const approved = rows.filter(r => r.status === 'approved');
    const pending = rows.filter(r => r.status === 'pending');
    assert.ok(approved.length >= 1);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].id, 't1');
    assert.equal(pending[0].name, 'Jo R.');
    assert.equal(rows.at(-1).status, 'pending');
    page.close();
});

test('settings CSV: one row per setting, hidden rates included, calendar credentials left out', async () => {
    const { page, state } = await open({
        seed: {
            config: { settings: { contactEmail: 'me@x.co', services: [{ id: 'lawn', name: 'Lawn' }] } },
            private: { rates: { services: { lawn: { base: 35, public: false } } }, calendar: { method: 'caldav', caldavPass: 'SECRET-PW' } },
        },
    });
    const { text, file } = await download(page, state, '#exportSettingsBtn');
    assert.match(file.name, /-settings-2026-03-15\.csv$/);
    assert.ok(!text.includes('SECRET-PW'));
    const { head, rows } = records(text);
    assert.deepEqual(head, ['setting', 'value']);
    const byKey = Object.fromEntries(rows.map(r => [r.setting, r.value]));
    assert.equal(byKey.contactEmail, 'me@x.co');
    assert.deepEqual(JSON.parse(byKey.services), [{ id: 'lawn', name: 'Lawn', rate: { base: 35, public: false } }]);
    const keys = rows.map(r => r.setting);
    assert.deepEqual(keys, [...keys].sort());
    page.close();
});

test('a failed read shows an error toast and downloads nothing', async () => {
    const { page, state } = await open();
    page.eval(`db.collection = () => ({ orderBy: () => ({ get: async () => { throw new Error('offline'); } }) })`);
    click(page, '#exportBookingsBtn');
    await page.settle(20);
    assert.equal(state.files.length, 0);
    assert.match(toastText(page), /Couldn't download the bookings: offline/);
    assert.match(page.$('#toast').className, /error/);
    page.close();
});

test('one row says "1 row"; an odd site name still gives a file name', async () => {
    const { page, state } = await open({
        config: { siteName: '***' },
        seed: { bookings: { a: { name: 'A', email: 'a@x.co', service: 'S', date: '2026-04-01', status: 'pending', createdAt: 1 } } },
    });
    const { file } = await download(page, state, '#exportBookingsBtn');
    assert.equal(file.name, 'site-bookings-2026-03-15.csv');
    assert.match(toastText(page), /Downloaded 1 row\./);
    page.close();
});
