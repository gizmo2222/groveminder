// B30: the busy-calendar import, page side. index.html hides the days busy_dates returns
// (and ignores any failure); admin.html saves and removes the feed, shows its status from
// cron_status, and marks offered days the busy calendar blocks. demo-firebase answers the forms.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, click, fill, toastText, demoData } from './harness.mjs';

const NOW = '2026-11-07T12:00:00';
const OFFERED = ['2026-11-10', '2026-11-11', '2026-11-12'];
const seed = (busy, dates = OFFERED) => ({ config: { settings: { availableDates: dates } }, admins: { demo: {} }, ...(busy ? { busy } : {}) });
const feed = (dates, extra = {}) => ({ feed: { host: 'calendar.example.com', dates, importedAt: Math.floor(new Date(NOW).getTime() / 1000) - 1200, ...extra } });

// Records every mailer.php post on w.__posts; `answer(body)` may return a reply object, throw,
// or return undefined to let demo-firebase answer.
const hook = (answer = () => undefined) => w => {
    const prev = w.fetch;
    w.__posts = [];
    w.fetch = async (url, init) => {
        if (!/mailer\.php/.test(String(url))) return prev(url, init);
        const body = JSON.parse(init.body);
        w.__posts.push({ body, headers: init.headers });
        const r = answer(body);
        if (r === undefined) return prev(url, init);
        if (r instanceof w.Response) return r;
        return new w.Response(JSON.stringify(r), { status: 200 });
    };
};

const pub = async (opts = {}) => {
    const p = await loadPage('index.html', { now: NOW, ...opts });
    await p.settle(20);
    return p;
};
const pubCell = (p, n) => p.$$('#calGrid .cal-day').find(c => c.textContent === String(n));
const offered = p => p.$$('#calGrid .cal-day.available').map(c => +c.textContent);

const admin = async (opts = {}) => {
    const p = await loadPage('admin.html', { now: NOW, ...opts });
    await p.settle(30);
    return p;
};
const adminCell = (p, n) => p.$$('#adminCalGrid .cal-day').find(c => c.textContent === String(n));
const status = p => p.$('#busy-status');

// ── Public calendar ───────────────────────────────────────────────
test('B30: busy days are taken out of the offered days on the public calendar', async () => {
    const p = await pub({ seed: seed(feed(['2026-11-11', '2026-11-20'])), beforeApp: hook() });
    assert.deepEqual(offered(p), [10, 12]);
    assert.equal(pubCell(p, 11).classList.contains('available'), false);
    assert.deepEqual(p.window.__posts.map(x => x.body), [{ form: 'busy_dates' }], 'one post, nothing else in it');
    assert.deepEqual(p.errors.map(e => e.message), []);
    p.close();
});

test('B30: busy days that arrive before the settings are still left out', async () => {
    const p = await pub({ seed: seed(feed(['2026-11-12'])) });
    p.window.eval("BUSY_DATES = new Set(['2026-11-10']); applyConfig({ availableDates: ['2026-11-10', '2026-11-11'] });");
    assert.deepEqual(offered(p), [11]);
    p.close();
});

test('B30: a failed busy_dates fetch is ignored and the calendar shows the settings', async () => {
    for (const answer of [
        () => { throw new TypeError('offline'); },
        () => new Response('<html>Not found</html>', { status: 404 }),
        () => ({ ok: false, error: 'Unknown form' }),
        () => ({ ok: true, dates: 'nope' }),
    ]) {
        const p = await pub({ seed: seed(feed(['2026-11-11'])), beforeApp: hook(answer) });
        assert.deepEqual(offered(p), [10, 11, 12]);
        assert.deepEqual(p.errors.map(e => e.message), []);
        p.close();
    }
});

test('B30: the demo seeds two busy days that are also offered, and the public page hides them', async () => {
    const p = await pub();
    const busy = demoData(p, 'busy').feed.dates;
    assert.deepEqual(busy, ['2026-11-16', '2026-11-23']);
    const avail = demoData(p, 'config').settings.availableDates;
    assert.ok(busy.every(d => avail.includes(d)), 'both are offered days');
    assert.equal(pubCell(p, 16).classList.contains('available'), false);
    assert.equal(pubCell(p, 23).classList.contains('available'), false);
    assert.equal(pubCell(p, 17).classList.contains('available'), true);
    p.close();
});

// ── Admin: status, save, remove, marks ────────────────────────────
test('B30: the status line names the host, the day count and when it was checked', async () => {
    const p = await admin({ seed: seed(feed(['2026-11-11', '2026-11-12', '2026-11-01'])) });
    assert.equal(status(p).textContent, '2 busy days from calendar.example.com, checked 20 minutes ago.');
    assert.equal(status(p).classList.contains('error'), false);
    assert.match(p.$('#cfg-busy').placeholder, /calendar\.example\.com/);
    assert.equal(p.$('#cfg-busy').value, '', 'the address is never shown');
    p.close();
});

test('B30: the status line shows the last error, the timer note, and no feed', async () => {
    let p = await admin({ beforeApp: hook(b => b.form === 'cron_status' ? { ok: true, ranAt: null, ago: null, reminders: null,
        busy: { set: true, host: 'cal.example.org', count: 1, importedAt: null, error: 'Could not fetch the calendar URL' } } : undefined) });
    assert.equal(status(p).textContent, '1 busy day from cal.example.org. Last check failed: Could not fetch the calendar URL Needs the timer: see the README.');
    assert.equal(status(p).classList.contains('error'), true);
    p.close();
    p = await admin({ seed: seed(undefined) });
    assert.equal(status(p).textContent, 'No busy calendar saved.');
    p.close();
    p = await admin({ beforeApp: hook(b => { if (b.form === 'cron_status') throw new Error('offline'); }) });
    assert.match(status(p).textContent, /Couldn't check the busy calendar/);
    assert.equal(status(p).classList.contains('error'), true);
    p.close();
});

test('B30: an offered day the busy calendar blocks is marked, with a title', async () => {
    const p = await admin({ seed: seed(feed(['2026-11-11', '2026-11-20'])) });
    const c11 = adminCell(p, 11);
    assert.ok(c11.classList.contains('available') && c11.classList.contains('busy'));
    assert.equal(c11.title, 'Busy in your calendar, hidden from visitors');
    assert.equal(adminCell(p, 10).classList.contains('busy'), false, 'offered, not busy');
    assert.equal(adminCell(p, 20).classList.contains('busy'), false, 'busy, but not offered');
    // B32b: a click on an offered day cycles all day -> morning -> afternoon -> closed
    click(p, '#adminCalGrid .cal-day.busy'); click(p, c11); click(p, c11);
    assert.equal(c11.classList.contains('busy'), false, 'unticked: no mark');
    assert.equal(c11.hasAttribute('title'), false);
    c11.click();
    assert.ok(c11.classList.contains('busy'), 'ticked again: marked again');
    p.close();
});

test('B30: Save posts the address with the admin token and shows the new status', async () => {
    const p = await admin({ seed: seed(undefined), beforeApp: hook() });
    fill(p, '#cfg-busy', '  https://cal.example.org/busy.ics ');
    click(p, '#busySaveBtn');
    await p.settle(30);
    const save = p.window.__posts.find(x => x.body.form === 'busy_feed');
    assert.deepEqual(save.body, { form: 'busy_feed', url: 'https://cal.example.org/busy.ics' });
    assert.equal(save.headers['X-Firebase-Token'], 'demo');
    assert.equal(p.$('#cfg-busy').value, '');
    assert.match(toastText(p), /Busy calendar saved/);
    assert.match(status(p).textContent, /^0 busy days from cal\.example\.org, checked just now\./);
    assert.equal(demoData(p, 'busy').feed.host, 'cal.example.org');
    p.close();
});

test('B30: Save refuses an empty or non-https link without asking the server', async () => {
    const p = await admin({ beforeApp: hook() });
    for (const [v, msg] of [['', /Paste your busy calendar/], ['webcal://cal.example.org/a.ics', /https:\/\//]]) {
        fill(p, '#cfg-busy', v);
        click(p, '#busySaveBtn');
        await p.settle(10);
        assert.match(status(p).textContent, msg);
        assert.equal(status(p).classList.contains('error'), true);
    }
    assert.equal(p.window.__posts.filter(x => x.body.form === 'busy_feed').length, 0);
    p.close();
});

test('B30: a refusal from the server is shown and the buttons come back', async () => {
    const p = await admin({ beforeApp: hook(b => b.form === 'busy_feed'
        ? { ok: false, error: 'That calendar address points to a private or internal network, so it can\'t be used.' } : undefined) });
    fill(p, '#cfg-busy', 'https://10.0.0.1/a.ics');
    click(p, '#busySaveBtn');
    await p.settle(30);
    assert.match(status(p).textContent, /private or internal/);
    assert.equal(status(p).classList.contains('error'), true);
    assert.equal(p.$('#busySaveBtn').disabled, false);
    assert.equal(p.$('#busyRemoveBtn').disabled, false);
    p.close();
});

test('B30: Remove clears the feed, the status and the marks', async () => {
    const p = await admin({ seed: seed(feed(['2026-11-11'])), beforeApp: hook() });
    assert.ok(adminCell(p, 11).classList.contains('busy'));
    click(p, '#busyRemoveBtn');
    await p.settle(30);
    assert.deepEqual(p.window.__posts.find(x => x.body.form === 'busy_feed').body, { form: 'busy_feed', url: '' });
    assert.match(toastText(p), /Busy calendar removed/);
    assert.equal(status(p).textContent, 'No busy calendar saved.');
    assert.equal(adminCell(p, 11).classList.contains('busy'), false);
    assert.deepEqual(demoData(p, 'busy'), {});
    p.close();
});

test('B30: the demo answers busy_feed like the server: https only, never the address', async () => {
    const p = await admin({ seed: seed(undefined) });
    const post = body => p.window.fetch('mailer.php', { method: 'POST', body: JSON.stringify(body) });
    let r = await post({ form: 'busy_feed', url: 'http://cal.example.org/a.ics' });
    assert.equal(r.status, 400);
    r = await (await post({ form: 'busy_feed', url: 'https://cal.example.org/secret-path.ics' })).json();
    assert.equal(r.ok, true);
    assert.equal(r.host, 'cal.example.org');
    assert.doesNotMatch(JSON.stringify(r) + JSON.stringify(demoData(p, 'busy')), /secret-path/);
    p.close();
});
