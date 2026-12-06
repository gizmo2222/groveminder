// admin.html: sign-in, settings load/save, and testimonials.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submit, toastText, loadPage, fill, click, demoData } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';

// Wrap the demo Firestore so a test can fail, slow down or record operations.
// hook(op, collection, id, args) may throw or return a promise; op is get | set | delete | query.
function hookDb(w, hook) {
    const db = w.firebase.firestore();
    const orig = db.collection.bind(db);
    db.collection = name => {
        const c = orig(name);
        const od = c.doc.bind(c);
        c.doc = id => {
            const d = od(id);
            for (const op of ['get', 'set', 'delete']) {
                const o = d[op].bind(d);
                d[op] = async (...a) => { await hook(op, name, id, a); return o(...a); };
            }
            return d;
        };
        const oo = c.orderBy.bind(c);
        c.orderBy = (...a) => {
            const q = oo(...a);
            const g = q.get.bind(q);
            q.get = async () => { await hook('query', name, null, a); return g(); };
            const ql = q.limit.bind(q);
            q.limit = n => { const l = ql(n); const lg = l.get.bind(l); l.get = async () => { await hook('query', name, null, a); return lg(); }; return l; };
            return q;
        };
        return c;
    };
}

const setStore = (w, col, obj) => w.localStorage.setItem('groveminder-demo:' + col, JSON.stringify(obj));
const getStore = (w, col) => JSON.parse(w.localStorage.getItem('groveminder-demo:' + col) || '{}');

async function open({ hook, pre, ...rest } = {}) {
    const page = await loadPage('admin.html', {
        now: NOW,
        ...rest,
        beforeApp(w) {
            w.confirm = () => w.__confirmAnswer !== false;
            if (pre) pre(w);
            if (hook) hookDb(w, hook);
        },
    });
    await page.settle(20);
    return page;
}

const cfg = page => page.eval('config');
const failWhen = (op, col, id) => (o, c, i) => { if (o === op && c === col && (id === undefined || i === id)) throw new Error('boom'); };
const SAMPLE = [
    { name: 'Ann', role: 'Neighbour', quote: 'Great.', stars: 5 },
    { name: 'Bob', role: 'Client', quote: 'Good.', stars: 4 },
    { name: 'Cy', role: 'Friend', quote: 'Fine.', stars: 3 },
];
const withTestimonials = list => w => {
    const s = getStore(w, 'config');
    s.settings.testimonials = list;
    setStore(w, 'config', s);
};
const pendingDoc = (over = {}) => ({ name: 'Pat', role: 'Client', quote: 'Lovely work.', stars: 5, approved: false, createdAt: 1, ...over });

// ── Auth ──────────────────────────────────────────────────────────

test('the demo admin sees the panel with their email and loaded settings', async () => {
    const page = await open();
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.ok(page.$('#screen-admin').classList.contains('visible'));
    assert.equal(page.$('#screen-login').style.display, 'none');
    assert.equal(page.$('#adminUserEmail').textContent, 'demo@groveminder.example');
    assert.equal(page.$('#cfg-email').value, 'hello@example.com');
    page.close();
});

test('isAdminUser: true for a listed admin, false for others, null when the read fails', async () => {
    const page = await open();
    assert.equal(await page.window.isAdminUser({ uid: 'demo' }), true);
    assert.equal(await page.window.isAdminUser({ uid: 'stranger' }), false);
    page.close();
    const bad = await open({ hook: failWhen('get', 'admins') });
    assert.equal(await bad.window.isAdminUser({ uid: 'demo' }), null);
    bad.close();
});

test('a user missing from admins/ is signed out and told so', async () => {
    let signOuts = 0;
    const page = await open({
        pre: w => {
            w.localStorage.setItem('groveminder-demo:seeded', '1');
            setStore(w, 'admins', { someoneElse: {} });
            const a = w.firebase.auth(); const so = a.signOut.bind(a);
            a.signOut = async () => { signOuts++; return so(); };
        },
    });
    // demo-firebase re-adds demo; remove it again and re-fire the auth listener
    page.window.localStorage.setItem('groveminder-demo:admins', '{}');
    await page.window.firebase.auth().signOut();
    page.window.firebase.auth().currentUser = { uid: 'x', email: 'x@y.z' };
    signOuts = 0;
    await page.window.firebase.auth().signInWithEmailAndPassword();
    await page.settle(20);
    assert.equal(page.$('#loginError').textContent, "This account isn't an admin.");
    assert.equal(page.$('#loginError').style.display, 'block');
    assert.ok(signOuts >= 1, 'signed out');
    assert.equal(page.$('#screen-login').style.display, 'flex');
    assert.ok(!page.$('#screen-admin').classList.contains('visible'));
    page.close();
});

test('b7: a failed admins/ read shows a connectivity message and does not sign out', async () => {
    let signOuts = 0;
    const page = await open({
        hook: failWhen('get', 'admins'),
        pre: w => { const a = w.firebase.auth(); a.signOut = async () => { signOuts++; }; },
    });
    assert.equal(page.$('#loginError').textContent, "Couldn't reach the server. Check your connection and reload the page.");
    assert.equal(signOuts, 0);
    assert.equal(page.$('#screen-login').style.display, 'flex');
    assert.ok(!page.$('#screen-admin').classList.contains('visible'));
    assert.equal(page.$('#loginBtn').disabled, false);
    page.close();
});

test('b7: login errors are told apart by error code', async () => {
    const page = await open();
    const auth = page.window.firebase.auth();
    const cases = [
        [{ code: 'auth/network-request-failed' }, "Couldn't reach the server. Check your connection and try again."],
        [{ code: 'auth/too-many-requests' }, 'Too many attempts. Try again later.'],
        [{ code: 'auth/wrong-password' }, 'Incorrect email or password.'],
        [undefined, 'Incorrect email or password.'],
    ];
    for (const [err, text] of cases) {
        auth.signInWithEmailAndPassword = async () => { throw err; };
        submit(page, '#loginForm');
        await page.settle();
        assert.equal(page.$('#loginError').textContent, text);
        assert.equal(page.$('#loginBtn').disabled, false);
        assert.equal(page.$('#loginBtn').textContent, 'Sign In');
    }
    page.close();
});

test('submitting the login form shows a busy button and hides the old error', async () => {
    const page = await open();
    const auth = page.window.firebase.auth();
    let release;
    auth.signInWithEmailAndPassword = () => new Promise(r => { release = r; });
    page.$('#loginError').style.display = 'block';
    fill(page, '#login-email', 'a@b.c');
    submit(page, '#loginForm');
    assert.equal(page.$('#loginBtn').disabled, true);
    assert.equal(page.$('#loginBtn').textContent, 'Signing in…');
    assert.equal(page.$('#loginError').style.display, 'none');
    release();
    page.close();
});

test('b2: after logout the Sign In button is enabled again', async () => {
    const page = await open();
    fill(page, '#login-email', 'demo@groveminder.example');
    fill(page, '#login-password', 'pw');
    submit(page, '#loginForm');
    assert.equal(page.$('#loginBtn').disabled, true, 'busy while signing in');
    await page.settle();
    assert.ok(page.$('#screen-admin').classList.contains('visible'));
    click(page, '#logoutBtn');
    await page.settle();
    assert.equal(page.$('#screen-login').style.display, 'flex');
    assert.ok(!page.$('#screen-admin').classList.contains('visible'));
    assert.equal(page.$('#loginBtn').disabled, false);
    assert.equal(page.$('#loginBtn').textContent, 'Sign In');
    page.close();
});

// ── loadConfig / publicService / populateUI ───────────────────────

test('loadConfig merges the private rates into the services', async () => {
    const page = await open();
    const lawn = cfg(page).services.find(s => s.id === 'lawn');
    assert.equal(lawn.rate.base, '35');
    assert.equal(lawn.rate.public, false);
    assert.equal(demoData(page, 'config').settings.services.find(s => s.id === 'lawn').rate, undefined, 'public doc has no hidden rate');
    // populateUI rendered it
    const rows = page.$$('#services-list .service-row');
    assert.equal(rows.length, 5);
    assert.equal(rows[3].querySelector('.rate-base').value, '35');
    page.close();
});

test('populateUI fills the contact and payment fields', async () => {
    const page = await open({
        pre: w => { const s = getStore(w, 'config'); Object.assign(s.settings, { email: 'e@x.org', venmoHandle: 'v', cashappHandle: 'c', zelleHandle: 'z' }); setStore(w, 'config', s); },
    });
    assert.equal(page.$('#cfg-email').value, 'e@x.org');
    assert.equal(page.$('#cfg-venmo').value, 'v');
    assert.equal(page.$('#cfg-cashapp').value, 'c');
    assert.equal(page.$('#cfg-zelle').value, 'z');
    page.close();
});

test('loadConfig with no saved settings keeps the defaults', async () => {
    const page = await open({ pre: w => { const s = getStore(w, 'config'); delete s.settings; setStore(w, 'config', s); } });
    assert.equal(cfg(page).email, '');
    assert.equal(cfg(page).services.length, 5);
    assert.equal(page.$('#cfg-email').value, '');
    page.close();
});

test('loadConfig carries a legacy iCal address to the calendar settings and the next save drops it', async () => {
    const page = await open({
        pre: w => { const s = getStore(w, 'config'); s.settings.icalUrl = 'https://cal.example/secret.ics'; setStore(w, 'config', s); },
    });
    assert.equal(page.$('#cfg-ical').value, 'https://cal.example/secret.ics');
    assert.equal(cfg(page).icalUrl, undefined);
    click(page, '#saveBtn');
    await page.settle(20);
    assert.equal(demoData(page, 'config').settings.icalUrl, undefined);
    assert.equal(demoData(page, 'private').calendar.icalUrl, 'https://cal.example/secret.ics');
    page.close();
});

test('a stored calendar address wins over the legacy one', async () => {
    const page = await open({
        pre: w => {
            const s = getStore(w, 'config'); s.settings.icalUrl = 'https://old/x.ics'; setStore(w, 'config', s);
            const p = getStore(w, 'private'); p.calendar = { method: 'email', icalUrl: 'https://new/x.ics' }; setStore(w, 'private', p);
        },
    });
    assert.equal(page.$('#cfg-ical').value, 'https://new/x.ics');
    assert.equal(page.$('#cal-method').value, 'email');
    page.close();
});

test('publicService drops a private rate and keeps public or missing ones', async () => {
    const page = await open();
    const ps = page.window.publicService;
    const priv = { id: 'a', name: 'A', rate: { base: '5', public: false } };
    const pub = { id: 'b', name: 'B', rate: { base: '5', public: true } };
    const none = { id: 'c', name: 'C' };
    assert.deepEqual(JSON.parse(JSON.stringify(ps(priv))), { id: 'a', name: 'A' });
    assert.equal(ps(pub), pub);
    assert.equal(ps(none), none);
    assert.ok('rate' in priv, 'input untouched');
    page.close();
});

test('B6: publicService keeps the payment link, with or without a private rate', async () => {
    const page = await open();
    const ps = page.window.publicService;
    const priv = { id: 'a', name: 'A', payLink: 'https://pay.test/a', rate: { base: '5', public: false } };
    assert.deepEqual(JSON.parse(JSON.stringify(ps(priv))), { id: 'a', name: 'A', payLink: 'https://pay.test/a' });
    assert.equal(ps({ id: 'b', payLink: 'https://pay.test/b' }).payLink, 'https://pay.test/b');
    page.close();
});

// ── harvestUI / saveConfig ────────────────────────────────────────

test('harvestUI reads the fields, trimmed, into config', async () => {
    const page = await open();
    fill(page, '#cfg-email', '  me@x.org ');
    fill(page, '#cfg-venmo', ' vv ');
    fill(page, '#cfg-cashapp', ' cc ');
    fill(page, '#cfg-zelle', ' zz ');
    page.$$('#services-list .svc-name')[0].value = 'Renamed';
    page.window.harvestUI();
    const c = cfg(page);
    assert.equal(c.email, 'me@x.org');
    assert.equal(c.venmoHandle, 'vv');
    assert.equal(c.cashappHandle, 'cc');
    assert.equal(c.zelleHandle, 'zz');
    assert.equal(c.services[0].name, 'Renamed');
    assert.equal(c.testimonials.length, 3);
    assert.ok(c.faq.length > 0);
    assert.ok(c.emailTemplates.booking_visitor);
    page.close();
});

test('saveConfig writes settings without hidden rates, and every rate to private/rates', async () => {
    const page = await open();
    fill(page, '#cfg-email', 'new@x.org');
    // make the planting rate private, and the lawn rate public
    const rows = page.$$('#services-list .service-row');
    rows[1].querySelector('.rate-public').checked = false;
    rows[3].querySelector('.rate-public').checked = true;
    click(page, '#saveBtn');
    assert.equal(page.$('#saveBtn').disabled, true);
    assert.equal(page.$('#saveBtn').textContent, 'Saving…');
    await page.settle(20);
    assert.equal(page.$('#saveBtn').disabled, false);
    assert.equal(page.$('#saveBtn').textContent, 'Save Changes');
    assert.match(toastText(page), /Saved/);
    const settings = demoData(page, 'config').settings;
    assert.equal(settings.email, 'new@x.org');
    const byId = Object.fromEntries(settings.services.map(s => [s.id, s]));
    assert.equal(byId.planting.rate, undefined, 'hidden rate left out of public settings');
    assert.equal(byId.lawn.rate.base, '35', 'public rate kept');
    assert.equal(byId.tidy.rate.base, '45');
    const rates = demoData(page, 'private').rates.services;
    assert.equal(rates.planting.base, '45');
    assert.equal(rates.lawn.base, '35');
    assert.ok(demoData(page, 'private').calendar, 'calendar settings saved too');
    page.close();
});

test('saveConfig gives a new service an id', async () => {
    const page = await open();
    page.eval("config.services[2].id = ''");
    click(page, '#saveBtn');
    await page.settle(20);
    const svc = demoData(page, 'config').settings.services[2];
    assert.match(svc.id, /^svc_\d+_2$/);
    assert.equal(demoData(page, 'private').rates.services[svc.id].base, '25');
    page.close();
});

test('saveConfig refuses when the private rates did not load', async () => {
    const writes = [];
    const page = await open({
        hook: (op, c, i) => { if (op === 'get' && c === 'private' && i === 'rates') throw new Error('boom'); if (op === 'set') writes.push(c + '/' + i); },
    });
    assert.match(toastText(page), /private rates/);
    click(page, '#saveBtn');
    await page.settle(20);
    assert.match(toastText(page), /private rates didn't load/);
    assert.deepEqual(writes, []);
    page.close();
});

test('b3: saveConfig refuses when config/settings did not load, leaving the stored settings alone', async () => {
    const writes = [];
    const page = await open({
        hook: (op, c, i) => { if (op === 'get' && c === 'config' && i === 'settings') throw new Error('boom'); if (op === 'set') writes.push(c + '/' + i); },
    });
    assert.deepEqual(page.eval('settingsLoaded'), false);
    assert.equal(page.eval('ratesLoaded'), true, 'rates guard alone would pass');
    click(page, '#saveBtn');
    await page.settle(20);
    assert.match(toastText(page), /didn't finish loading/);
    assert.deepEqual(writes, []);
    assert.equal(demoData(page, 'config').settings.email, 'hello@example.com');
    page.close();
});

test('b4: saveConfig refuses when private/calendar did not load, leaving it alone', async () => {
    const writes = [];
    const page = await open({
        pre: w => { const p = getStore(w, 'private'); p.calendar = { method: 'caldav', caldavPass: 'secret', icalUrl: 'https://real/x.ics' }; setStore(w, 'private', p); },
        hook: (op, c, i) => { if (op === 'get' && c === 'private' && i === 'calendar') throw new Error('boom'); if (op === 'set') writes.push(c + '/' + i); },
    });
    assert.match(toastText(page), /calendar settings/);
    click(page, '#saveBtn');
    await page.settle(20);
    assert.match(toastText(page), /didn't finish loading/);
    assert.deepEqual(writes, []);
    assert.equal(demoData(page, 'private').calendar.caldavPass, 'secret');
    page.close();
});

test('saveConfig reports a failed write and re-enables the button; nothing public is written after a private failure', async () => {
    const page = await open({ hook: failWhen('set', 'private', 'rates') });
    fill(page, '#cfg-email', 'changed@x.org');
    click(page, '#saveBtn');
    await page.settle(20);
    assert.match(toastText(page), /Save failed/);
    assert.equal(page.$('#saveBtn').disabled, false);
    assert.equal(page.$('#saveBtn').textContent, 'Save Changes');
    assert.equal(demoData(page, 'config').settings.email, 'hello@example.com');
    page.close();
});

// ── Pending testimonials ──────────────────────────────────────────

test('loadPendingSubmissions lists pending entries, escaped, and skips approved ones', async () => {
    const page = await open({
        pre: w => setStore(w, 'testimonials', {
            t1: pendingDoc({ name: '<b>Bad</b>', quote: '<script>x</script>', role: '<i>r</i>', stars: 9, createdAt: 2 }),
            t2: pendingDoc({ name: 'Done', approved: true, createdAt: 3 }),
            t3: pendingDoc({ name: 'Plain', role: '', stars: 0, createdAt: 1 }),
        }),
    });
    await page.window.loadPendingSubmissions();
    const cards = page.$$('#pending-list .testimonial-admin-card');
    assert.equal(cards.length, 2);
    assert.equal(cards[0].querySelector('.tac-stars').textContent, '★★★★★', 'stars capped at 5');
    assert.equal(cards[0].querySelector('strong').textContent, '<b>Bad</b>');
    assert.equal(cards[0].querySelector('script'), null);
    assert.equal(cards[0].querySelector('b'), null);
    assert.match(cards[0].querySelector('.tac-meta').textContent, /· <i>r<\/i>/);
    assert.equal(cards[1].querySelector('strong').textContent, 'Plain');
    assert.doesNotMatch(cards[1].querySelector('.tac-meta').textContent, /·/, 'no role, no dot');
    assert.equal(cards[1].querySelector('.tac-stars').textContent, '★★★★★', 'zero stars defaults to 5');
    page.close();
});

test('opening the Testimonials tab loads the pending list; empty and failing states', async () => {
    const page = await open({ pre: w => setStore(w, 'testimonials', {}) });
    click(page, '[data-tab="testimonials"]');
    await page.settle(20);
    assert.match(page.$('#pending-list').textContent, /No pending submissions/);
    page.close();

    const bad = await open({ hook: failWhen('query', 'testimonials') });
    await bad.window.loadPendingSubmissions();
    assert.match(bad.$('#pending-list').textContent, /Failed to load: boom/);
    bad.close();
});

test('approvePending publishes into config/settings, then deletes the pending doc', async () => {
    const ops = [];
    const page = await open({
        pre: w => { withTestimonials(SAMPLE)(w); setStore(w, 'testimonials', { p1: pendingDoc({ name: 'Pat' }) }); },
        hook: (op, c, i) => { ops.push(`${op} ${c}/${i}`); },
    });
    await page.window.loadPendingSubmissions();
    ops.length = 0;
    click(page, '#pending-list .tac-approve');
    await page.settle(20);
    const iSet = ops.indexOf('set config/settings');
    const iDel = ops.indexOf('delete testimonials/p1');
    assert.ok(iSet >= 0 && iDel > iSet, 'publish first, delete after: ' + ops);
    const stored = demoData(page, 'config').settings;
    assert.equal(stored.testimonials.length, 4);
    assert.deepEqual(stored.testimonials[3], { name: 'Pat', role: 'Client', quote: 'Lovely work.', stars: 5 });
    assert.equal(stored.email, 'hello@example.com', 'merge write leaves other settings');
    assert.equal(stored.services.length, 5);
    assert.equal(demoData(page, 'testimonials').p1, undefined);
    assert.equal(page.$$('#approved-list .testimonial-admin-card').length, 4);
    assert.match(page.$('#pending-list').textContent, /No pending submissions/);
    assert.match(toastText(page), /Approved and published/);
    page.close();
});

test('b1: if publishing fails the pending testimonial is kept and the buttons come back', async () => {
    const page = await open({
        pre: w => setStore(w, 'testimonials', { p1: pendingDoc() }),
        hook: failWhen('set', 'config', 'settings'),
    });
    await page.window.loadPendingSubmissions();
    const before = cfg(page).testimonials.length;
    click(page, '#pending-list .tac-approve');
    await page.settle(20);
    assert.ok(demoData(page, 'testimonials').p1, 'pending doc still stored');
    assert.equal(cfg(page).testimonials.length, before);
    assert.match(toastText(page), /Couldn't approve/);
    const btns = page.$$('#pending-list button');
    assert.equal(btns.length, 2);
    assert.ok(btns.every(b => !b.disabled));
    assert.equal(page.$$('#pending-list .testimonial-admin-card').length, 1, 'card stays');
    page.close();
});

test('b1: if only clearing the pending doc fails, the testimonial is still published', async () => {
    const page = await open({
        pre: w => setStore(w, 'testimonials', { p1: pendingDoc() }),
        hook: failWhen('delete', 'testimonials'),
    });
    await page.window.loadPendingSubmissions();
    click(page, '#pending-list .tac-approve');
    await page.settle(20);
    assert.equal(demoData(page, 'config').settings.testimonials.at(-1).name, 'Pat');
    assert.match(toastText(page), /couldn't clear the pending entry/);
    page.close();
});

test('approvePending refuses when settings never loaded', async () => {
    const writes = [];
    const page = await open({
        pre: w => setStore(w, 'testimonials', { p1: pendingDoc() }),
        hook: (op, c, i) => { if (op === 'get' && c === 'config') throw new Error('boom'); if (op === 'set' || op === 'delete') writes.push(op + c); },
    });
    await page.window.loadPendingSubmissions();
    click(page, '#pending-list .tac-approve');
    await page.settle(20);
    assert.match(toastText(page), /settings didn't load/);
    assert.deepEqual(writes, []);
    assert.ok(demoData(page, 'testimonials').p1);
    page.close();
});

test('b6: Approve disables its buttons at once and a double click adds the testimonial once', async () => {
    let sets = 0, release;
    const gate = new Promise(r => { release = r; });
    const page = await open({
        pre: w => { withTestimonials([])(w); setStore(w, 'testimonials', { p1: pendingDoc() }); },
        hook: async (op, c, i) => { if (op === 'set' && c === 'config' && i === 'settings') { sets++; await gate; } },
    });
    await page.window.loadPendingSubmissions();
    const approve = page.$('#pending-list .tac-approve');
    click(page, approve);
    approve.click();   // like a browser: a disabled button ignores the click
    assert.ok(page.$$('#pending-list button').every(b => b.disabled), 'both buttons disabled synchronously');
    release();
    await page.settle(20);
    assert.equal(sets, 1);
    assert.equal(demoData(page, 'config').settings.testimonials.length, 1);
    assert.equal(page.$$('#approved-list .testimonial-admin-card').length, 1);
    page.close();
});

test('b5: Approve keeps unsaved edits in the approved list', async () => {
    const page = await open({
        pre: w => { withTestimonials(SAMPLE)(w); setStore(w, 'testimonials', { p1: pendingDoc() }); },
    });
    await page.window.loadPendingSubmissions();
    page.$$('#approved-list .ta-name')[0].value = 'Edited Ann';
    click(page, '#pending-list .tac-approve');
    await page.settle(20);
    assert.equal(page.$$('#approved-list .ta-name')[0].value, 'Edited Ann');
    assert.equal(page.$$('#approved-list .ta-name').length, 4);
    assert.equal(demoData(page, 'config').settings.testimonials[0].name, 'Edited Ann', 'published with the edit');
    page.close();
});

test('rejectPending: cancelled confirm does nothing; confirmed deletes the doc and the card', async () => {
    const page = await open({
        pre: w => setStore(w, 'testimonials', { p1: pendingDoc(), p2: pendingDoc({ name: 'Q', createdAt: 2 }) }),
    });
    await page.window.loadPendingSubmissions();
    page.window.__confirmAnswer = false;
    click(page, '#pending-list .tac-reject');
    await page.settle(20);
    assert.equal(Object.keys(demoData(page, 'testimonials')).length, 2);
    assert.equal(page.$$('#pending-list .testimonial-admin-card').length, 2);
    assert.ok(page.$$('#pending-list button').every(b => !b.disabled));

    page.window.__confirmAnswer = true;
    click(page, '#pending-list .tac-reject');
    await page.settle(20);
    assert.equal(Object.keys(demoData(page, 'testimonials')).length, 1);
    assert.equal(page.$$('#pending-list .testimonial-admin-card').length, 1);
    assert.match(toastText(page), /Testimonial removed/);
    click(page, '#pending-list .tac-reject');
    await page.settle(20);
    assert.match(page.$('#pending-list').textContent, /No pending submissions/);
    page.close();
});

test('rejectPending failure keeps the doc and re-enables the buttons', async () => {
    const page = await open({
        pre: w => setStore(w, 'testimonials', { p1: pendingDoc() }),
        hook: failWhen('delete', 'testimonials'),
    });
    await page.window.loadPendingSubmissions();
    click(page, '#pending-list .tac-reject');
    await page.settle(20);
    assert.ok(demoData(page, 'testimonials').p1);
    assert.match(toastText(page), /Couldn't remove/);
    assert.ok(page.$$('#pending-list button').every(b => !b.disabled));
    page.close();
});

// ── Approved testimonials ─────────────────────────────────────────

test('renderApprovedList renders editable rows, escaped, with the star level selected', async () => {
    const page = await open({
        pre: withTestimonials([{ name: 'A "q" <b>', role: '<i>', quote: '</textarea><b>x</b>', stars: 3 }, { name: 'N', role: '', quote: 'Q' }]),
    });
    const rows = page.$$('#approved-list .testimonial-admin-card');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].querySelector('.ta-name').value, 'A "q" <b>');
    assert.equal(rows[0].querySelector('.ta-role').value, '<i>');
    assert.equal(rows[0].querySelector('.ta-quote').value, '</textarea><b>x</b>');
    assert.equal(rows[0].querySelector('.ta-stars').value, '3');
    assert.equal(rows[1].querySelector('.ta-stars').value, '5', 'default 5');
    assert.equal(page.$$('#approved-list b').length, 0);
    page.close();
});

test('readApprovedFromUI trims fields and reads the star number', async () => {
    const page = await open({ pre: withTestimonials(SAMPLE) });
    const row = page.$$('#approved-list .testimonial-admin-card')[1];
    row.querySelector('.ta-name').value = '  Bobby ';
    row.querySelector('.ta-role').value = ' pal ';
    row.querySelector('.ta-quote').value = '  Nice  ';
    row.querySelector('.ta-stars').value = '2';
    const out = JSON.parse(JSON.stringify(page.window.readApprovedFromUI()));
    assert.deepEqual(out[1], { name: 'Bobby', role: 'pal', quote: 'Nice', stars: 2 });
    assert.equal(out.length, 3);
    page.close();
});

test('b5: Remove drops that row and keeps unsaved edits in the others', async () => {
    const page = await open({ pre: withTestimonials(SAMPLE) });
    page.$$('#approved-list .ta-name')[0].value = 'Edited Ann';
    page.$$('#approved-list .ta-quote')[1].value = 'Edited Bob quote';
    click(page, page.$$('#approved-list .ta-delete')[2]);
    const names = page.$$('#approved-list .ta-name').map(e => e.value);
    assert.deepEqual(names, ['Edited Ann', 'Bob']);
    assert.equal(page.$$('#approved-list .ta-quote')[1].value, 'Edited Bob quote');
    assert.deepEqual([...cfg(page).testimonials.map(t => t.name)], ['Edited Ann', 'Bob']);
    page.close();
});

test('Remove on the first row removes the right one', async () => {
    const page = await open({ pre: withTestimonials(SAMPLE) });
    click(page, page.$$('#approved-list .ta-delete')[0]);
    assert.deepEqual(page.$$('#approved-list .ta-name').map(e => e.value), ['Bob', 'Cy']);
    page.close();
});

test('b5: Add testimonial appends a blank row and keeps unsaved edits', async () => {
    const page = await open({ pre: withTestimonials(SAMPLE) });
    page.$$('#approved-list .ta-name')[1].value = 'Edited Bob';
    click(page, '#addTestimonialBtn');
    const names = page.$$('#approved-list .ta-name').map(e => e.value);
    assert.deepEqual(names, ['Ann', 'Edited Bob', 'Cy', '']);
    assert.equal(page.$$('#approved-list .ta-stars')[3].value, '5');
    page.close();
});

test('saving writes edited approved testimonials to config/settings', async () => {
    const page = await open({ pre: withTestimonials(SAMPLE) });
    page.$$('#approved-list .ta-name')[0].value = 'Saved Ann';
    click(page, page.$$('#approved-list .ta-delete')[2]);
    click(page, '#saveBtn');
    await page.settle(20);
    assert.deepEqual(demoData(page, 'config').settings.testimonials.map(t => t.name), ['Saved Ann', 'Bob']);
    page.close();
});

// ── B12: first-run checklist ──────────────────────────────────────

const setupItems = page => page.$$('#setup-list li').map(li => li.textContent);
const setupShown = page => !page.$('#setup-card').hidden;

test('b12: the checklist lists what is missing in the demo (mail domain, App Check)', async () => {
    const page = await open();
    assert.ok(setupShown(page));
    assert.equal(setupItems(page).length, 2);
    assert.match(setupItems(page)[0], /mailDomain/);
    assert.match(setupItems(page)[1], /appCheckSiteKey.*README step 8/);
    page.close();
});

test('b12: it lists email, dates and placeholder services, and hides when complete', async () => {
    const page = await open({ pre(w) {
        const s = getStore(w, 'config');
        s.settings.email = '';
        s.settings.availableDates = [];
        s.settings.services = [{ id: 'a', name: 'Service One', active: true }, { id: 'b', name: 'Service Two', active: true }];
        setStore(w, 'config', s);
    } });
    const items = setupItems(page);
    assert.equal(items.length, 5);
    assert.match(items[0], /contact email/);
    assert.match(items[1], /available dates/);
    assert.match(items[2], /placeholder services/);
    page.eval("config.email = 'a@example.test'; config.availableDates = ['2026-03-20']; config.services = [{ name: 'Weeding', active: true }]; SITE_CONFIG.mailDomain = 'example.test'; SITE_CONFIG.appCheckSiteKey = 'k'; renderSetupCard();");
    assert.equal(setupShown(page), false);
    page.close();
});

test('b12: a theme config without mailDomain or appCheckSiteKey does not throw', async () => {
    const page = await open();
    page.eval('SITE_CONFIG.mailDomain = undefined; SITE_CONFIG.appCheckSiteKey = undefined; renderSetupCard();');
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.equal(setupItems(page).length, 2);
    page.close();
});

test('b12: the checklist rechecks after a save and after a date toggle', async () => {
    const page = await open();
    page.eval("SITE_CONFIG.mailDomain = 'example.test'; SITE_CONFIG.appCheckSiteKey = 'k'; renderSetupCard();");
    assert.equal(setupShown(page), false);
    fill(page, '#cfg-email', '');
    click(page, '#saveBtn');
    await page.settle(50);
    assert.ok(setupShown(page));
    assert.match(setupItems(page).join('|'), /contact email/);
    fill(page, '#cfg-email', 'a@example.test');
    page.eval('config.availableDates = []; updateCalCount();');
    assert.match(setupItems(page).join('|'), /available dates/);
    page.close();
});

test('b12: Hide persists across a reload with the same storage', async () => {
    const page = await open();
    assert.ok(setupShown(page));
    click(page, '#setup-hide');
    assert.equal(setupShown(page), false);
    assert.equal(page.window.localStorage.getItem('groveminder-setup-hidden'), '1');
    const storage = {};
    for (let i = 0; i < page.window.localStorage.length; i++) { const k = page.window.localStorage.key(i); storage[k] = page.window.localStorage.getItem(k); }
    page.close();
    const again = await open({ storage });
    assert.equal(setupShown(again), false);
    again.close();
});

// ── B14c: reminders switch and timer status line ──────────────────
// Answer the cron_status post with `reply` (an Error throws); record each such call on w.__cron.
const cronReply = reply => w => {
    const prev = w.fetch;
    w.__cron = [];
    w.fetch = async (url, init) => {
        const body = /mailer\.php/.test(String(url)) ? JSON.parse(init.body) : null;
        if (!body || body.form !== 'cron_status') return prev(url, init);
        w.__cron.push({ body, headers: init.headers });
        if (reply instanceof Error) throw reply;
        return new w.Response(JSON.stringify(reply), { status: 200 });
    };
};
const cronLine = page => page.$('#cron-status');
const remindersOn = (w, v) => { const s = getStore(w, 'config'); s.settings.reminders = v; setStore(w, 'config', s); };

test('B14c: the reminders switch is off by default and round-trips through save', async () => {
    const page = await open();
    assert.equal(page.$('#cfg-reminders').checked, false);
    assert.equal(cfg(page).reminders, false, 'DEFAULTS');
    click(page, '#cfg-reminders');
    assert.equal(page.$('#cfg-reminders').checked, true);
    click(page, '#saveBtn');
    await page.settle(20);
    assert.equal(demoData(page, 'config').settings.reminders, true);
    page.$('#cfg-reminders').checked = false;
    await page.window.loadConfig();
    assert.equal(page.$('#cfg-reminders').checked, true, 'loaded back from config/settings');
    click(page, '#cfg-reminders');
    click(page, '#saveBtn');
    await page.settle(20);
    assert.equal(demoData(page, 'config').settings.reminders, false);
    page.close();
});

test('B14c: the switch is on only for reminders === true', async () => {
    for (const [v, want] of [[true, true], ['true', false], [1, false], [false, false]]) {
        const page = await open({ pre: w => remindersOn(w, v) });
        assert.equal(page.$('#cfg-reminders').checked, want, JSON.stringify(v));
        page.close();
    }
});

test('B14c: after sign-in the status line shows the last run, asked with the admin token', async () => {
    const page = await open({ pre: cronReply({ ok: true, ranAt: 1700000000, ago: 7200, reminders: { sent: 1, failed: 0, purged: 0, waiting: 2 } }) });
    assert.equal(page.window.__cron.length, 1);
    assert.deepEqual(page.window.__cron[0].body, { form: 'cron_status' });
    assert.equal(page.window.__cron[0].headers['X-Firebase-Token'], 'demo');
    assert.equal(cronLine(page).textContent, 'Last run: 2 hours ago.');
    assert.equal(cronLine(page).classList.contains('error'), false);
    page.close();
});

test('B14c: fmtAgo says minutes, hours or days', async () => {
    const page = await open();
    const f = page.window.fmtAgo;
    assert.deepEqual([0, 59, 60, 119, 3599, 3600, 7199, 86399, 86400, 172800].map(f), [
        'just now', 'just now', '1 minute ago', '1 minute ago', '59 minutes ago', '1 hour ago', '1 hour ago',
        '23 hours ago', '1 day ago', '2 days ago']);
    page.close();
});

test('B14c: a timer that never ran points to the README', async () => {
    const page = await open({ pre: cronReply({ ok: true, ranAt: null, ago: null, reminders: null }) });
    assert.equal(cronLine(page).textContent, 'The timer has not run yet: see the README, Day-before reminders.');
    assert.equal(cronLine(page).classList.contains('error'), false);
    page.close();
});

test('B14c: a failed status call shows a quiet error line', async () => {
    const replies = [{ ok: false, error: 'Not authorized.' }, new Error('offline'), { ok: true, ranAt: 5, ago: '<b>x</b>' }, { ok: true, ranAt: 5 }];
    for (const r of replies) {
        const page = await open({ pre: cronReply(r) });
        assert.equal(cronLine(page).textContent, "Couldn't check the reminder timer. Reload to try again.", String(r.error || r.message || r.ago));
        assert.equal(cronLine(page).classList.contains('error'), true);
        assert.equal(cronLine(page).children.length, 0);
        page.close();
    }
});

test('B14c: the demo answers the status call with a run an hour ago', async () => {
    const page = await open();
    assert.equal(cronLine(page).textContent, 'Last run: 1 hour ago.');
    page.close();
});
