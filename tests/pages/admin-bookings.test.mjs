// admin.html bookings, outbound calls (cal-push.php, mailer.php) and calendar-push settings.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toastText, loadPage, fill, click, demoData } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';

// Record every call to the PHP endpoints. `state.reply(url, body)` may return a body object,
// throw, or return undefined to let demo-firebase answer.
function netHook(state) {
    return win => {
        const prev = win.fetch;
        win.fetch = async (url, init) => {
            if (!/(cal-push|mailer)\.php/.test(String(url))) return prev(url, init);
            const body = JSON.parse(init.body);
            // the Settings status line and the busy days (B30), on every sign-in
            if (body.form === 'cron_status' || body.form === 'busy_dates') return prev(url, init);
            state.calls.push({ url: String(url), body, headers: init.headers });
            const r = state.reply ? state.reply(String(url), body) : undefined;
            if (r === undefined) return prev(url, init);
            return new win.Response(JSON.stringify(r), { status: 200 });
        };
    };
}
const mk = (over = {}) => ({ calls: [], ...over });
const open = async (opts = {}, state = mk()) => {
    const page = await loadPage('admin.html', { now: NOW, beforeApp: netHook(state), ...opts });
    await page.settle(20);
    return { page, state };
};
const cal = state => state.calls.filter(c => c.url.includes('cal-push'));
const mail = state => state.calls.filter(c => c.url.includes('mailer'));
const B = (id, extra = {}) => ({
    name: 'Ann', email: 'ann@example.com', phone: '555', service: 'Pruning',
    date: '2026-04-02', time: '9:00', notes: 'gate code', status: 'pending', createdAt: 1000, ...extra,
});
// Make doc.update on `bookings` fail.
const failUpdates = page => page.eval(`(() => { const o = db.collection.bind(db); db.collection = n => { const c = o(n);
    if (n === 'bookings') { const d = c.doc; c.doc = id => { const r = d(id); r.update = async () => { throw new Error('nope'); }; return r; }; }
    return c; }; })()`);
const col = (page, id) => demoData(page, 'bookings')[id];
const withEmailCal = bookings => ({ seed: { bookings, private: { calendar: { method: 'email', email: 'me@x.com' } } } });

test('escHtml escapes the five characters and tolerates null', async () => {
    const { page } = await open();
    const e = page.window.escHtml;
    assert.equal(e(`<a href="x" b='y'>&`), '&lt;a href=&quot;x&quot; b=&#39;y&#39;&gt;&amp;');
    assert.equal(e(null), '');
    assert.equal(e(undefined), '');
    assert.equal(e(5), '5');
    page.close();
});

test('authHeaders sends the token, or nothing when signed out', async () => {
    const { page } = await open();
    assert.deepEqual(JSON.parse(JSON.stringify(await page.window.authHeaders())), { 'X-Firebase-Token': 'demo' });
    page.eval('auth.currentUser = null');
    assert.deepEqual(JSON.parse(JSON.stringify(await page.window.authHeaders())), {});
    page.close();
});

test('loadBookings splits by status, newest first, and escapes visitor text', async () => {
    const seed = { bookings: {
        p1: B('p1', { createdAt: 10, name: 'Old <b>Pend</b>' }),
        p2: B('p2', { createdAt: 30, name: 'New Pend' }),
        c1: B('c1', { status: 'confirmed', createdAt: 20, name: 'Conf' }),
        d1: B('d1', { status: 'declined', createdAt: 5, name: 'Decl' }),
        odd: B('odd', { status: 'weird', createdAt: 1, name: 'Odd' }),
    } };
    const { page } = await open({ seed });
    await page.window.loadBookings();
    const names = id => page.$$(`#bookings-${id} .booking-client strong`).map(e => e.textContent);
    assert.deepEqual(names('pending'), ['New Pend', 'Old <b>Pend</b>', 'Odd']);
    assert.deepEqual(names('confirmed'), ['Conf']);
    assert.deepEqual(names('declined'), ['Decl']);
    assert.equal(page.$('#bookings-pending b'), null, 'visitor html is text, not markup');
    page.close();
});

test('c8: a pending request older than the 100 newest still shows, once', async () => {
    const bookings = { oldPending: B('oldPending', { createdAt: 1, name: 'Ancient Pending' }) };
    for (let i = 0; i < 105; i++) bookings['c' + i] = B('c' + i, { status: 'confirmed', createdAt: 1000 + i, name: 'C' + i });
    bookings.recent = B('recent', { createdAt: 5000, name: 'Recent Pending' });
    const { page } = await open({ seed: { bookings } });
    await page.window.loadBookings();
    const pend = page.$$('#bookings-pending .booking-client strong').map(e => e.textContent);
    assert.deepEqual(pend, ['Recent Pending', 'Ancient Pending'], 'recent pending is not duplicated');
    assert.equal(page.$$('#bookings-confirmed .booking-card').length, 99, 'the 100 newest rows hold 99 confirmed plus the recent pending');
    page.close();
});

test('loadBookings reports a failed load, escaped, in all three lists', async () => {
    const { page } = await open({ seed: { bookings: { a: B('a') } } });
    page.eval(`(() => { const o = db.collection.bind(db); db.collection = n => { const c = o(n);
        if (n === 'bookings') { c.orderBy = () => ({ limit: () => ({ get: async () => { throw new Error('boom <i>x</i>'); } }) }); }
        return c; }; })()`);
    await page.window.loadBookings();
    for (const id of ['pending', 'confirmed', 'declined']) {
        const el = page.$('#bookings-' + id);
        assert.match(el.textContent, /Failed to load: boom <i>x<\/i>/);
        assert.equal(el.querySelector('i'), null);
    }
    page.close();
});

test('loadBookings sorts rows whose createdAt is a Firestore timestamp', async () => {
    const { page } = await open();
    page.eval(`(() => { const o = db.collection.bind(db); const ts = ms => ({ toMillis: () => ms });
        const snap = rows => ({ forEach: fn => rows.forEach(([id, d]) => fn({ id, data: () => d })) });
        db.collection = n => { const c = o(n);
            if (n === 'bookings') { c.orderBy = () => ({ limit: () => ({ get: async () => snap([['x', { name: 'Early', status: 'pending', createdAt: ts(5) }], ['y', { name: 'Late', status: 'pending', createdAt: ts(50) }]]) }) });
                c.where = () => ({ limit: () => ({ get: async () => snap([]) }) }); }
            return c; }; })()`);
    await page.window.loadBookings();
    assert.deepEqual(page.$$('#bookings-pending strong').map(e => e.textContent), ['Late', 'Early']);
    page.close();
});

test('renderBookingList: empty list, and buttons per list type', async () => {
    const { page } = await open();
    const c = page.document.createElement('div');
    page.window.renderBookingList(c, [], 'pending');
    assert.equal(c.textContent, 'None.');
    page.window.renderBookingList(c, [B('z', { phone: '', notes: '', time: '' })], 'pending');
    assert.ok(c.querySelector('.bk-confirm') && c.querySelector('.bk-decline'));
    assert.equal(c.querySelector('.booking-when').textContent, '2026-04-02', 'no " at " without a time');
    assert.equal(c.querySelector('.booking-notes'), null);
    assert.ok(!c.textContent.includes('📞'));
    page.window.renderBookingList(c, [B('z')], 'confirmed');
    assert.equal(c.querySelector('.bk-confirm'), null);
    assert.ok(c.querySelector('.bk-decline'));
    assert.match(c.querySelector('.booking-badge').className, /confirmed/);
    assert.equal(c.querySelector('.booking-when').textContent, '2026-04-02 at 9:00');
    page.window.renderBookingList(c, [B('z')], 'declined');
    assert.equal(c.querySelector('.bk-confirm'), null);
    assert.equal(c.querySelector('.bk-decline'), null);
    assert.match(c.querySelector('.booking-badge').className, /declined/);
    page.close();
});

// ── B11: post-job review request ─────────────────────────────────
const review = (page, list = 'confirmed') => page.$(`#bookings-${list} .bk-review`);
const reviewBadge = (page, list = 'confirmed') => page.$(`#bookings-${list} .booking-badge.reviewed`);

test('B11: the review button shows only on a confirmed booking with an email when the link is set', async () => {
    const { page } = await open({ seed: { bookings: {
        c1: B('c1', { status: 'confirmed' }),
        c2: B('c2', { status: 'confirmed', email: '', createdAt: 900 }),
        p1: B('p1', { createdAt: 800 }),
        d1: B('d1', { status: 'declined', createdAt: 700 }),
    } } });
    await page.window.loadBookings();
    assert.equal(page.$$('#bookings-confirmed .bk-review').length, 1, 'only the confirmed card with an email');
    assert.equal(review(page).textContent, 'Job done — ask for a review');
    assert.match(review(page).className, /\bbtn-sm\b/);
    assert.equal(review(page).getAttribute('style'), null, 'no inline style');
    assert.equal(review(page, 'pending'), null);
    assert.equal(review(page, 'declined'), null);
    assert.equal(reviewBadge(page), null);
    page.close();
});

test('B11: no review button when googleReviewUrl is empty or missing', async () => {
    for (const googleReviewUrl of ['', '   ', undefined]) {
        const { page } = await open({ config: { googleReviewUrl: googleReviewUrl ?? null }, seed: { bookings: { c1: B('c1', { status: 'confirmed' }) } } });
        await page.window.loadBookings();
        assert.equal(review(page), null, `link ${JSON.stringify(googleReviewUrl)}`);
        assert.ok(page.$('#bookings-confirmed .bk-decline'), 'the card is otherwise the same');
        page.close();
    }
});

test('B11: Job done posts review_request, records reviewRequestedAt and shows the badge, also after a reload', async () => {
    const { page, state } = await open({ seed: { bookings: { c1: B('c1', { status: 'confirmed' }) } } });
    await page.window.loadBookings();
    const btn = review(page);
    click(page, btn);
    assert.equal(btn.disabled, true, 'locked at once');
    btn.click();   // a second click on the disabled button does nothing
    await page.settle(20);
    assert.equal(mail(state).length, 1);
    assert.equal(mail(state)[0].body.form, 'review_request');
    assert.deepEqual(mail(state)[0].body.vars, { name: 'Ann', email: 'ann@example.com', phone: '555', service: 'Pruning', date: '2026-04-02', time: '9:00', notes: 'gate code', repeat: '', part: '' });
    assert.ok(!('reviewUrl' in mail(state)[0].body.vars), 'the server adds the link');
    assert.equal(mail(state)[0].headers['X-Firebase-Token'], 'demo');
    assert.equal(typeof col(page, 'c1').reviewRequestedAt, 'number', 'server timestamp written');
    assert.equal(col(page, 'c1').status, 'confirmed');
    assert.equal(review(page), null);
    assert.equal(reviewBadge(page).textContent, 'Review requested');
    assert.equal(toastText(page), '✓ Review request sent.');
    await page.window.loadBookings();
    assert.equal(review(page), null, 'no button after a reload');
    assert.ok(reviewBadge(page), 'the badge instead');
    page.close();
});

test('B11: a booking already asked shows the badge even with the link unset', async () => {
    const { page } = await open({ config: { googleReviewUrl: '' }, seed: { bookings: { c1: B('c1', { status: 'confirmed', reviewRequestedAt: 5 }) } } });
    await page.window.loadBookings();
    assert.equal(review(page), null);
    assert.ok(reviewBadge(page));
    page.close();
});

test('B11: a failed review mail re-enables the button and records nothing', async () => {
    const state = mk({ reply: url => url.includes('mailer') ? { ok: false, error: 'Review link not set' } : undefined });
    const { page } = await open({ seed: { bookings: { c1: B('c1', { status: 'confirmed' }) } } }, state);
    await page.window.loadBookings();
    click(page, review(page));
    await page.settle(20);
    assert.equal(mail(state).length, 1);
    assert.equal(review(page).disabled, false);
    assert.equal(reviewBadge(page), null);
    assert.ok(!('reviewRequestedAt' in col(page, 'c1')));
    assert.equal(toastText(page), 'Email delivery failed — check the server mail setup.');
    page.close();
});

test('B11: a failed reviewRequestedAt write still shows the badge for this visit', async () => {
    const { page, state } = await open({ seed: { bookings: { c1: B('c1', { status: 'confirmed' }) } } });
    await page.window.loadBookings();
    failUpdates(page);
    click(page, review(page));
    await page.settle(20);
    assert.equal(mail(state).length, 1);
    assert.ok(reviewBadge(page));
    assert.ok(!('reviewRequestedAt' in col(page, 'c1')));
    page.close();
});

test('confirm with no calendar method: status saved, mail sent, nothing pushed', async () => {
    const { page, state } = await open({ seed: { bookings: { p1: B('p1') } } });
    await page.window.loadBookings();
    click(page, '#bookings-pending .bk-confirm');
    await page.settle(20);
    assert.equal(col(page, 'p1').status, 'confirmed');
    assert.ok(!('calPushed' in col(page, 'p1')), 'nothing attempted, nothing recorded');
    assert.equal(cal(state).length, 0);
    assert.equal(mail(state).length, 1);
    assert.equal(mail(state)[0].body.form, 'booking_confirmed');
    assert.deepEqual(mail(state)[0].body.vars, { name: 'Ann', email: 'ann@example.com', phone: '555', service: 'Pruning', date: '2026-04-02', time: '9:00', notes: 'gate code', repeat: '', part: '' });
    assert.equal(mail(state)[0].headers['X-Firebase-Token'], 'demo');
    assert.equal(page.$$('#bookings-confirmed .booking-card').length, 1, 'list reloaded');
    page.close();
});

test('confirm without a visitor email sends no mail', async () => {
    const { page, state } = await open({ seed: { bookings: { p1: B('p1', { email: '' }) } } });
    await page.window.loadBookings();
    click(page, '#bookings-pending .bk-confirm');
    await page.settle(20);
    assert.equal(col(page, 'p1').status, 'confirmed');
    assert.equal(mail(state).length, 0);
    page.close();
});

test('c5: a successful push is recorded as calPushed true', async () => {
    const state = mk({ reply: url => url.includes('cal-push') ? { ok: true } : undefined });
    const { page } = await open(withEmailCal({ p1: B('p1') }), state);
    await page.window.loadBookings();
    click(page, '#bookings-pending .bk-confirm');
    await page.settle(20);
    assert.strictEqual(col(page, 'p1').calPushed, true);
    assert.equal(cal(state).length, 1);
    assert.equal(mail(state).length, 1);
    page.close();
});

test('c5: a failed push is recorded as calPushed false and mail still goes out', async () => {
    const state = mk({ reply: url => url.includes('cal-push') ? { ok: false, error: 'bad password' } : undefined });
    const { page } = await open(withEmailCal({ p1: B('p1') }), state);
    await page.window.confirmBooking({ id: 'p1', ...B('p1') }, null);
    await page.settle(20);
    assert.strictEqual(col(page, 'p1').calPushed, false);
    assert.equal(col(page, 'p1').status, 'confirmed');
    assert.equal(mail(state).length, 1);
    page.close();
});

test('c5: a push the server skips leaves calPushed unset', async () => {
    const { page, state } = await open(withEmailCal({ p1: B('p1') }));
    await page.window.confirmBooking({ id: 'p1', ...B('p1') }, null);
    await page.settle(20);
    assert.equal(cal(state).length, 1, 'demo answers skipped:true');
    assert.ok(!('calPushed' in col(page, 'p1')));
    page.close();
});

test('c5: a mail failure toast no longer blames the contact email', async () => {
    const state = mk({ reply: url => url.includes('mailer') ? { ok: false } : undefined });
    const { page } = await open({}, state);
    const ok = await page.window.sendMail('booking_confirmed', {});
    assert.equal(ok, false);
    assert.equal(toastText(page), 'Email delivery failed — check the server mail setup.');
    assert.equal(page.$('#toast').className, 'show error');
    page.close();
});

test('sendMail returns the reply on success and false when fetch throws', async () => {
    const { page, state } = await open();
    state.reply = () => ({ ok: true, reminderQueued: false });
    assert.deepEqual({ ...await page.window.sendMail('question_admin', { name: 'x' }) }, { ok: true, reminderQueued: false });
    assert.deepEqual(mail(state)[0].body, { form: 'question_admin', vars: { name: 'x' } });
    // B14c: extra top-level fields go next to form and vars, and cannot replace them
    await page.window.sendMail('booking_declined', { name: 'y' }, { id: 'abc', form: 'cron', vars: 1 });
    assert.deepEqual(mail(state)[1].body, { id: 'abc', form: 'booking_declined', vars: { name: 'y' } });
    state.reply = () => { throw new Error('offline'); };
    assert.equal(await page.window.sendMail('question_admin', {}), false);
    assert.match(toastText(page), /server mail setup/);
    page.close();
});

test('c2: Confirm disables the card buttons at once; a double click acts once', async () => {
    const state = mk({ reply: url => url.includes('cal-push') ? { ok: true } : undefined });
    const { page } = await open(withEmailCal({ p1: B('p1') }), state);
    await page.window.loadBookings();
    const btn = page.$('#bookings-pending .bk-confirm');
    const dec = page.$('#bookings-pending .bk-decline');
    click(page, btn);
    assert.equal(btn.disabled, true);
    assert.equal(dec.disabled, true, 'Decline is locked too');
    btn.click();   // HTMLElement.click() skips disabled buttons, like a real click
    dec.click();
    await page.settle(30);
    assert.equal(cal(state).length, 1, 'one calendar push');
    assert.equal(mail(state).length, 1, 'one email');
    assert.equal(col(page, 'p1').status, 'confirmed');
    page.close();
});

test('c2: Decline disables the card buttons at once; a double click mails once', async () => {
    const { page, state } = await open({ seed: { bookings: { p1: B('p1') } } });
    await page.window.loadBookings();
    const btn = page.$('#bookings-pending .bk-decline');
    const conf = page.$('#bookings-pending .bk-confirm');
    click(page, btn);
    assert.equal(btn.disabled, true);
    assert.equal(conf.disabled, true);
    btn.click();
    conf.click();
    await page.settle(30);
    assert.equal(col(page, 'p1').status, 'declined');
    assert.deepEqual(mail(state).map(m => m.body.form), ['booking_declined']);
    assert.equal(cal(state).length, 0);
    assert.equal(toastText(page), 'Booking declined.');
    page.close();
});

test('a failed confirm re-enables the buttons and does nothing else', async () => {
    const { page, state } = await open(withEmailCal({ p1: B('p1') }));
    await page.window.loadBookings();
    failUpdates(page);
    const btn = page.$('#bookings-pending .bk-confirm');
    click(page, btn);
    await page.settle(20);
    assert.equal(btn.disabled, false);
    assert.equal(page.$('#bookings-pending .bk-decline').disabled, false);
    assert.equal(toastText(page), "Couldn't confirm this booking — try again.");
    assert.equal(col(page, 'p1').status, 'pending');
    assert.equal(state.calls.length, 0);
    page.close();
});

test('a failed decline re-enables the buttons and sends no mail', async () => {
    const { page, state } = await open({ seed: { bookings: { p1: B('p1') } } });
    await page.window.loadBookings();
    failUpdates(page);
    const btn = page.$('#bookings-pending .bk-decline');
    click(page, btn);
    await page.settle(20);
    assert.equal(btn.disabled, false);
    assert.equal(toastText(page), "Couldn't decline this booking — try again.");
    assert.equal(col(page, 'p1').status, 'pending');
    assert.equal(mail(state).length, 0);
    page.close();
});

test('declining a booking without an email sends no mail', async () => {
    const { page, state } = await open({ seed: { bookings: { p1: B('p1', { email: '' }) } } });
    await page.window.declineBooking({ id: 'p1', ...B('p1', { email: '' }) }, null);
    await page.settle(20);
    assert.equal(col(page, 'p1').status, 'declined');
    assert.equal(mail(state).length, 0);
    page.close();
});

test('buildVars fills blanks for missing fields', async () => {
    const { page } = await open();
    assert.deepEqual(JSON.parse(JSON.stringify(page.window.buildVars({}))), { name: '', email: '', phone: '', service: '', date: '', time: '', notes: '', repeat: '', part: '' });
    assert.equal(page.window.buildVars({ name: 'Z', extra: 1 }).name, 'Z');
    assert.ok(!('extra' in page.window.buildVars({ extra: 1 })));
    page.close();
});

test('calPush does nothing for method none', async () => {
    const { page, state } = await open();
    assert.strictEqual(await page.window.calPush(B('x')), null);
    assert.equal(state.calls.length, 0);
    page.close();
});

test('calPush email payload: no recipient sent (B20: the server reads the saved one), timezone sent', async () => {
    const { page, state } = await open({ seed: { config: { settings: { email: 'contact@x.com' } } } });
    page.eval(`calConfig.method = 'email'; calConfig.email = ''`);
    await page.window.calPush(B('x', { notes: undefined }));
    const c = cal(state)[0];
    assert.equal(c.body.method, 'email');
    assert.deepEqual(c.body.cal, {});
    assert.equal(c.body.booking.timezone, 'America/Chicago');
    assert.equal(c.body.booking.notes, '');
    assert.equal(c.body.booking.name, 'Ann');
    assert.equal(c.headers['X-Firebase-Token'], 'demo');
    page.eval(`calConfig.email = 'mine@x.com'`);
    await page.window.calPush(B('x'));
    assert.deepEqual(cal(state)[1].body.cal, {});
    page.close();
});

test('calPush google payload omits empty credentials and defaults the calendar id', async () => {
    const { page, state } = await open();
    page.eval(`calConfig.method = 'google'; calConfig.googleJson = ''; calConfig.googleCalId = ''`);
    await page.window.calPush(B('x'));
    assert.deepEqual(cal(state)[0].body.cal, { googleCalId: 'primary' });
    page.eval(`calConfig.googleJson = '{"a":1}'; calConfig.googleCalId = 'cal@g'`);
    await page.window.calPush(B('x'));
    assert.deepEqual(cal(state)[1].body.cal, { googleJson: '{"a":1}', googleCalId: 'cal@g' });
    page.close();
});

test('calPush caldav payload prefers the calendar address and omits empty login', async () => {
    const { page, state } = await open();
    page.eval(`calConfig.method = 'caldav'; calConfig.caldavUrl = 'https://srv/'; calConfig.caldavCal = ''; calConfig.caldavUser = ''; calConfig.caldavPass = ''`);
    await page.window.calPush(B('x'));
    assert.deepEqual(cal(state)[0].body.cal, { caldavUrl: 'https://srv/' });
    page.eval(`calConfig.caldavCal = 'https://srv/cal1'; calConfig.caldavUser = 'u'; calConfig.caldavPass = 'p'`);
    await page.window.calPush(B('x'));
    assert.deepEqual(cal(state)[1].body.cal, { caldavUrl: 'https://srv/cal1', caldavUser: 'u', caldavPass: 'p' });
    page.close();
});

test('B41: the exact-host setting is sent with a push and a discovery only when ticked', async () => {
    const { page, state } = await open();
    page.eval(`calConfig.method = 'caldav'; calConfig.caldavUrl = 'https://srv/'; calConfig.caldavExactHost = true`);
    await page.window.calPush(B('x'));
    assert.deepEqual(cal(state)[0].body.cal, { caldavUrl: 'https://srv/', caldavExactHost: true });
    fill(page, '#cal-caldav-url', 'https://dav.host.example/');
    click(page, '#findCalendarsBtn');
    await page.settle(10);
    assert.equal(cal(state)[1].body.method, 'caldav_discover');
    assert.equal(cal(state)[1].body.cal.caldavExactHost, undefined, 'unticked: not sent');
    page.$('#cal-caldav-exact').checked = true;
    click(page, '#findCalendarsBtn');
    await page.settle(10);
    assert.deepEqual(cal(state)[2].body.cal, { caldavUrl: 'https://dav.host.example/', caldavExactHost: true });
    page.close();
});

test('calPush results: added, skipped, server error, thrown error', async () => {
    const state = mk();
    const { page } = await open({}, state);
    const clear = () => page.eval(`document.getElementById('toast').textContent = ''`);
    page.eval(`calConfig.method = 'email'; calConfig.email = 'a@b.c'`);
    state.reply = () => ({ ok: true });
    assert.strictEqual(await page.window.calPush(B('x')), true);
    assert.equal(toastText(page), '✓ Added to calendar.');
    clear();
    state.reply = () => ({ ok: true, skipped: true });
    assert.strictEqual(await page.window.calPush(B('x')), null);
    assert.equal(toastText(page), '');
    state.reply = () => ({ ok: false });
    assert.strictEqual(await page.window.calPush(B('x')), false);
    assert.match(toastText(page), /Couldn't add to calendar/);
    assert.equal(page.$('#toast').className, 'show error');
    clear();
    state.reply = () => { throw new Error('down'); };
    assert.strictEqual(await page.window.calPush(B('x')), false);
    assert.match(toastText(page), /Couldn't add to calendar/);
    page.close();
});

test('loadCalConfig fills the form from private/calendar; defaults otherwise', async () => {
    const saved = { method: 'caldav', caldavUser: 'me', caldavPass: 'pw', caldavCal: 'https://c/1', icalUrl: 'https://i/x.ics' };
    const { page } = await open({ seed: { private: { calendar: saved } } });
    const v = id => page.$('#' + id).value;
    assert.equal(v('cal-method'), 'caldav');
    assert.equal(v('cal-caldav-user'), 'me');
    assert.equal(v('cal-caldav-pass'), 'pw');
    assert.equal(v('cal-caldav-cal'), 'https://c/1');
    assert.equal(v('cfg-ical'), 'https://i/x.ics');
    assert.equal(v('cal-caldav-url'), 'https://caldav.icloud.com/', 'default fills the gap');
    assert.equal(page.$('#cal-caldav-exact').checked, false, 'B41: off unless saved');
    assert.equal(v('cal-google-id'), 'primary');
    assert.equal(page.eval('calLoaded'), true);
    const { page: p3 } = await open({ seed: { private: { calendar: { ...saved, caldavExactHost: true } } } });
    assert.equal(p3.$('#cal-caldav-exact').checked, true, 'B41: a saved true ticks the box');
    p3.close();
    const { page: p2 } = await open();
    assert.equal(p2.$('#cal-method').value, 'none');
    assert.equal(p2.eval('calLoaded'), true, 'a missing doc still counts as loaded');
    page.close(); p2.close();
});

test('loadCalConfig failure warns, leaves calLoaded false, and falls back to the legacy iCal url', async () => {
    const { page } = await open();
    page.eval(`calLoaded = false; legacyIcalUrl = 'https://old/legacy.ics'; calConfig = { ...CAL_DEFAULTS };
        (() => { const o = db.collection.bind(db); db.collection = n => { const c = o(n);
        if (n === 'private') c.doc = () => ({ get: async () => { throw new Error('denied'); } }); return c; }; })()`);
    await page.window.loadCalConfig();
    assert.equal(page.eval('calLoaded'), false);
    assert.equal(toastText(page), "Couldn't load your calendar settings. Reload before saving.");
    assert.equal(page.$('#cfg-ical').value, 'https://old/legacy.ics');
    page.close();
});

test('harvestCalUI trims fields and defaults the Google calendar id', async () => {
    const { page } = await open();
    fill(page, '#cal-method', 'google');
    fill(page, '#cal-email', '  a@b.c ');
    fill(page, '#cal-google-json', ' {"k":1}\n');
    fill(page, '#cal-google-id', '   ');
    fill(page, '#cal-caldav-url', ' https://u/ ');
    fill(page, '#cal-caldav-user', ' usr ');
    fill(page, '#cal-caldav-pass', ' pw ');
    fill(page, '#cal-caldav-cal', ' https://c ');
    fill(page, '#cfg-ical', ' https://i.ics ');
    page.window.harvestCalUI();
    assert.deepEqual(JSON.parse(page.eval('JSON.stringify(calConfig)')), {
        method: 'google', email: 'a@b.c', googleJson: '{"k":1}', googleCalId: 'primary',
        caldavUrl: 'https://u/', caldavUser: 'usr', caldavPass: 'pw', caldavCal: 'https://c', caldavExactHost: false, icalUrl: 'https://i.ics',
    });
    page.$('#cal-caldav-exact').checked = true;
    page.window.harvestCalUI();
    assert.equal(page.eval('calConfig.caldavExactHost'), true);
    page.close();
});

test('saveCalConfig refuses before the settings loaded, then writes private/calendar', async () => {
    const { page } = await open();
    page.eval('calLoaded = false');
    await assert.rejects(() => page.window.saveCalConfig(), /not loaded/);
    assert.equal(demoData(page, 'private').calendar, undefined);
    page.eval('calLoaded = true');
    fill(page, '#cal-method', 'email');
    fill(page, '#cal-email', ' me@x.com ');
    await page.window.saveCalConfig();
    const saved = demoData(page, 'private').calendar;
    assert.equal(saved.method, 'email');
    assert.equal(saved.email, 'me@x.com');
    page.close();
});

test('updateCalFields shows only the fields for the chosen method', async () => {
    const { page } = await open();
    const shown = () => ['email', 'google', 'caldav'].filter(k => page.$(`#cal-${k}-fields`).style.display === '');
    assert.deepEqual(shown(), []);
    for (const m of ['email', 'google', 'caldav']) {
        fill(page, '#cal-method', m);   // the change handler calls updateCalFields
        assert.deepEqual(shown(), [m]);
    }
    fill(page, '#cal-method', 'none');
    assert.deepEqual(shown(), []);
    page.close();
});

test('g3: pending testimonials load without a where() (no composite index) and skip approved ones', async () => {
    const wheres = [];
    const { page } = await open({
        seed: { testimonials: {
            t1: { quote: 'Lovely', name: 'A', approved: false, createdAt: 1, stars: 5 },
            t2: { quote: 'Newer', name: 'B', approved: false, createdAt: 2, stars: 4 },
            t3: { quote: 'Done', name: 'C', approved: true, createdAt: 3, stars: 5 },
        } },
        beforeApp: win => {
            const d = win.firebase.firestore(), o = d.collection.bind(d);
            d.collection = n => { const c = o(n); const w = c.where; c.where = (...a) => { wheres.push([n, ...a]); return w(...a); }; return c; };
        },
    });
    await page.window.loadPendingSubmissions();
    assert.deepEqual(wheres.filter(w => w[0] === 'testimonials'), []);
    const txt = page.$('#pending-list').textContent;
    assert.ok(txt.includes('Lovely') && txt.includes('Newer') && !txt.includes('Done'));
    assert.ok(txt.indexOf('Newer') < txt.indexOf('Lovely'), 'newest first');
    page.close();
});

// B13b: admin.html#booking=<id> deep link
const link = (id, bookings, extra = {}) => open({ hash: '#booking=' + id, seed: { bookings }, ...extra });
const tabOn = page => page.$('.tab-btn.active').dataset.tab;

// ── B14c: day-before reminder ─────────────────────────────────────
const reminderBadge = (page, list = 'confirmed') => page.$(`#bookings-${list} .booking-badge.reminder`);
const confirmReply = queued => mk({ reply: (url, body) => url.includes('mailer') && body.form === 'booking_confirmed' ? { ok: true, reminderQueued: queued } : undefined });

test('B14c: Confirm and Decline post the booking id next to form and vars', async () => {
    const { page, state } = await open({ seed: { bookings: { p1: B('p1'), p2: B('p2', { createdAt: 900 }) } } });
    await page.window.loadBookings();
    click(page, '#bookings-pending .booking-card[data-id="p1"] .bk-confirm');
    await page.settle(20);
    click(page, '#bookings-pending .booking-card[data-id="p2"] .bk-decline');
    await page.settle(20);
    assert.deepEqual(mail(state).map(c => [c.body.form, c.body.id]), [['booking_confirmed', 'p1'], ['booking_declined', 'p2']]);
    assert.equal(mail(state)[0].body.vars.date, '2026-04-02');
    page.close();
});

test('B14c: reminderQueued true saves the flag and shows the note, also after a reload', async () => {
    const { page, state } = await open({ seed: { bookings: { p1: B('p1') } } }, confirmReply(true));
    await page.window.loadBookings();
    click(page, '#bookings-pending .bk-confirm');
    await page.settle(20);
    assert.equal(mail(state).length, 1);
    assert.equal(col(page, 'p1').reminderQueued, true);
    assert.equal(reminderBadge(page).textContent, 'Reminder queued');
    assert.equal(page.$$('#bookings-confirmed .booking-badge.reminder').length, 1, 'shown once');
    await page.window.loadBookings();
    assert.ok(reminderBadge(page), 'still there from the saved flag');
    page.close();
});

test('B14c: reminderQueued false, or a reply without it, shows no note and saves nothing', async () => {
    for (const queued of [false, undefined, 'yes']) {
        const { page } = await open({ seed: { bookings: { p1: B('p1') } } }, confirmReply(queued));
        await page.window.loadBookings();
        click(page, '#bookings-pending .bk-confirm');
        await page.settle(20);
        assert.equal(col(page, 'p1').status, 'confirmed');
        assert.ok(!('reminderQueued' in col(page, 'p1')), String(queued));
        assert.equal(reminderBadge(page), null, String(queued));
        page.close();
    }
});

test('B14c: a failed reminderQueued write still shows the note for this visit', async () => {
    const { page } = await open({ seed: { bookings: { c1: B('c1', { status: 'confirmed' }) } } });
    await page.window.loadBookings();
    failUpdates(page);
    await page.window.noteReminderQueued({ id: 'c1' });
    assert.ok(!('reminderQueued' in col(page, 'c1')), 'the write failed');
    assert.ok(reminderBadge(page), 'shown on the card');
    await page.window.loadBookings();
    assert.ok(reminderBadge(page), 'kept across a reload in this visit');
    page.close();
});

test('B14c: the note shows only on confirmed cards', async () => {
    const { page } = await open({ seed: { bookings: { d1: B('d1', { status: 'declined', reminderQueued: true }), c1: B('c1', { status: 'confirmed', reminderQueued: true }) } } });
    await page.window.loadBookings();
    assert.ok(reminderBadge(page, 'confirmed'));
    assert.equal(reminderBadge(page, 'declined'), null);
    page.close();
});

test('B13b: a link to a pending booking opens Calendar, highlights the card, focuses Confirm, clears the hash', async () => {
    const { page } = await link('p2', { p1: B('p1'), p2: B('p2', { name: 'Bea' }) });
    assert.equal(tabOn(page), 'calendar');
    const flashed = page.$$('.booking-card.bk-flash');
    assert.equal(flashed.length, 1);
    assert.equal(flashed[0].dataset.id, 'p2');
    assert.equal(page.document.activeElement, flashed[0].querySelector('.bk-confirm'));
    assert.equal(page.window.location.hash, '');
    assert.equal(page.window.history.length, 1, 'no new history entry');
    page.close();
});

test('B13b: an unknown id toasts not found and clears the hash', async () => {
    const { page } = await link('nope', { p1: B('p1') });
    assert.equal(toastText(page), 'Booking not found');
    assert.equal(page.$$('.bk-flash').length, 0);
    assert.equal(page.window.location.hash, '');
    page.close();
});

test('B13b: a confirmed or declined booking toasts that it was already handled', async () => {
    let r = await link('c1', { c1: B('c1', { status: 'confirmed' }) });
    assert.equal(toastText(r.page), 'This booking was already confirmed');
    assert.equal(r.page.$$('.bk-flash').length, 0);
    r.page.close();
    r = await link('d1', { d1: B('d1', { status: 'declined' }) });
    assert.equal(toastText(r.page), 'This booking was already declined');
    r.page.close();
});

test('B13b: a malformed hash is ignored and left alone', async () => {
    for (const hash of ['#booking=', '#booking=a-b', '#booking=' + 'a'.repeat(41), '#other=p1']) {
        const { page } = await open({ hash, seed: { bookings: { p1: B('p1') } } });
        assert.equal(tabOn(page), 'settings', hash);
        assert.equal(toastText(page), '', hash);
        assert.equal(page.window.location.hash, hash);
        page.close();
    }
});

test('B13b: a link opened while signed out is handled after sign-in', async () => {
    const state = mk();
    const out = win => { netHook(state)(win); win.firebase.auth().currentUser = null; };
    const page = await loadPage('admin.html', { now: NOW, beforeApp: out, hash: '#booking=p1', seed: { bookings: { p1: B('p1') } } });
    await page.settle(20);
    assert.equal(page.$('#screen-admin').classList.contains('visible'), false);
    assert.equal(page.window.location.hash, '#booking=p1', 'kept until sign-in');
    await page.window.firebase.auth().signInWithEmailAndPassword('a@b.c', 'x');
    await page.settle(20);
    assert.equal(tabOn(page), 'calendar');
    assert.equal(page.$$('.bk-flash').length, 1);
    assert.equal(page.window.location.hash, '');
    page.close();
});

test('B13b: a hashchange while the panel is open is handled', async () => {
    const { page } = await open({ seed: { bookings: { p1: B('p1') } } });
    assert.equal(tabOn(page), 'settings');
    page.window.location.hash = '#booking=p1';
    await page.settle(20);
    assert.equal(tabOn(page), 'calendar');
    assert.equal(page.$$('.bk-flash').length, 1);
    page.close();
});

// B18: "Retry adding to calendar" on a confirmed card whose push failed.
const retryBtn = page => page.$('#bookings-confirmed .bk-calretry');
const pushReply = answer => mk({ reply: url => url.includes('cal-push') ? answer() : undefined });

test('B18: the retry button shows only for calPushed false with a push method set', async () => {
    const seed = {
        f: B('f', { status: 'confirmed', calPushed: false }),
        t: B('t', { status: 'confirmed', calPushed: true }),
        u: B('u', { status: 'confirmed' }),
        d: B('d', { status: 'declined', calPushed: false }),
    };
    const { page } = await open(withEmailCal(seed));
    await page.window.loadBookings();
    const ids = page.$$('.bk-calretry').map(b => b.closest('.booking-card').dataset.id);
    assert.deepEqual(ids, ['f']);
    assert.equal(retryBtn(page).textContent, 'Retry adding to calendar');
    page.close();
    // With no push method there is nothing to retry
    const off = await open({ seed: { bookings: { f: B('f', { status: 'confirmed', calPushed: false }) } } });
    await off.page.window.loadBookings();
    assert.equal(off.page.$$('.bk-calretry').length, 0);
    off.page.close();
});

test('B18: a successful retry records calPushed true and removes the button', async () => {
    const state = pushReply(() => ({ ok: true }));
    const { page } = await open(withEmailCal({ f: B('f', { status: 'confirmed', calPushed: false }) }), state);
    await page.window.loadBookings();
    click(page, retryBtn(page));
    await page.settle(20);
    assert.equal(cal(state).length, 1);
    assert.equal(cal(state)[0].body.booking.name, 'Ann');
    assert.equal(mail(state).length, 0, 'a retry sends no mail');
    assert.strictEqual(col(page, 'f').calPushed, true);
    assert.equal(retryBtn(page), null);
    assert.match(toastText(page), /Added to calendar/);
    await page.window.loadBookings();
    assert.equal(retryBtn(page), null, 'gone after a reload too');
    page.close();
});

test('B18: a failed retry keeps the button, enabled, and calPushed false', async () => {
    const state = pushReply(() => ({ ok: false, error: 'bad password' }));
    const { page } = await open(withEmailCal({ f: B('f', { status: 'confirmed', calPushed: false }) }), state);
    await page.window.loadBookings();
    click(page, retryBtn(page));
    await page.settle(20);
    assert.equal(cal(state).length, 1);
    assert.ok(retryBtn(page));
    assert.equal(retryBtn(page).disabled, false);
    assert.strictEqual(col(page, 'f').calPushed, false);
    assert.match(toastText(page), /Couldn't add to calendar/);
    page.close();
});

test('B18: a retry the server skips removes the button and records nothing', async () => {
    const { page, state } = await open(withEmailCal({ f: B('f', { status: 'confirmed', calPushed: false }) }));
    await page.window.loadBookings();
    click(page, retryBtn(page));
    await page.settle(20);
    assert.equal(cal(state).length, 1, 'demo answers skipped:true');
    assert.equal(retryBtn(page), null);
    assert.strictEqual(col(page, 'f').calPushed, false);
    page.close();
});

test('B18: a failed push on Confirm puts the button on the confirmed card straight away', async () => {
    let ok = false;
    const state = pushReply(() => (ok ? { ok: true } : { ok: false, error: 'down' }));
    const { page } = await open(withEmailCal({ p1: B('p1') }), state);
    await page.window.loadBookings();
    click(page, '#bookings-pending .bk-confirm');
    await page.settle(20);
    assert.strictEqual(col(page, 'p1').calPushed, false);
    assert.ok(retryBtn(page), 'shown without another reload');
    assert.equal(page.$$('#bookings-confirmed .bk-calretry').length, 1);
    ok = true;
    click(page, retryBtn(page));
    await page.settle(20);
    assert.strictEqual(col(page, 'p1').calPushed, true);
    assert.equal(retryBtn(page), null);
    page.close();
});

test('B18: if saving the flag fails, this visit still remembers the push result', async () => {
    const state = pushReply(() => ({ ok: true }));
    const { page } = await open(withEmailCal({ f: B('f', { status: 'confirmed', calPushed: false }) }), state);
    await page.window.loadBookings();
    failUpdates(page);
    click(page, retryBtn(page));
    await page.settle(20);
    assert.equal(retryBtn(page), null);
    assert.strictEqual(col(page, 'f').calPushed, false, 'the write failed');
    await page.window.loadBookings();
    assert.equal(retryBtn(page), null, 'not offered again this visit');
    page.close();
});

// ── B26: Delete as spam ──────────────────────────────────────────
const delBtn = (page, list = 'pending') => page.$(`#bookings-${list} .bk-delete`);
const exists = (page, id) => col(page, id) !== undefined;
const key = (page, el, k) => el.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: k, bubbles: true }));

test('B26: Delete as spam shows on pending and declined cards, not confirmed', async () => {
    const { page } = await open({ seed: { bookings: { p: B('p'), c: B('c', { status: 'confirmed' }), d: B('d', { status: 'declined' }) } } });
    await page.window.loadBookings();
    assert.ok(delBtn(page, 'pending'));
    assert.ok(delBtn(page, 'declined'));
    assert.equal(delBtn(page, 'confirmed'), null);
    page.close();
});

test('B26: the first click asks and removes nothing; Cancel and Escape restore the actions', async () => {
    const { page, state } = await open({ seed: { bookings: { p: B('p') } } });
    await page.window.loadBookings();
    click(page, '.tab-btn[data-tab="calendar"]');   // focus needs a visible tab; it reloads the lists
    await page.settle(30);
    click(page, delBtn(page));
    await page.settle(10);
    const row = page.$('#bookings-pending .bk-confirm-row');
    assert.match(row.textContent, /Delete this request for good\? It cannot be undone\./);
    assert.equal(page.$('#bookings-pending .bk-confirm'), null, 'actions swapped out');
    assert.equal(page.document.activeElement, page.$('#bookings-pending .bk-delete-cancel'));
    assert.equal(exists(page, 'p'), true);
    click(page, page.$('#bookings-pending .bk-delete-cancel'));
    assert.equal(page.$('#bookings-pending .bk-confirm-row'), null);
    assert.ok(page.$('#bookings-pending .bk-confirm') && page.$('#bookings-pending .bk-decline'));
    assert.equal(page.document.activeElement, delBtn(page));
    click(page, delBtn(page));
    key(page, page.$('#bookings-pending .bk-delete-cancel'), 'Escape');
    assert.equal(page.$('#bookings-pending .bk-confirm-row'), null);
    assert.ok(page.$('#bookings-pending .bk-confirm'));
    assert.equal(exists(page, 'p'), true);
    assert.equal(state.calls.length, 0);
    page.close();
});

test('B26: Yes, delete removes the document and card, shows None. and toasts, with no mail', async () => {
    const { page, state } = await open({ seed: { bookings: { p: B('p'), q: B('q', { createdAt: 500 }) } } });
    await page.window.loadBookings();
    click(page, delBtn(page));
    click(page, page.$('#bookings-pending .bk-delete-yes'));
    await page.settle(30);
    assert.equal(toastText(page), 'Request deleted.');
    assert.equal(exists(page, 'p'), false);
    assert.equal(exists(page, 'q'), true);
    assert.equal(page.$$('#bookings-pending .booking-card').length, 1);
    click(page, delBtn(page));
    click(page, page.$('#bookings-pending .bk-delete-yes'));
    await page.settle(30);
    assert.equal(page.$('#bookings-pending').textContent, 'None.');
    assert.equal(exists(page, 'q'), false);
    assert.equal(state.calls.length, 0, 'no mailer or calendar call');
    page.close();
});

test('B26: a declined card can be removed too', async () => {
    const { page } = await open({ seed: { bookings: { d: B('d', { status: 'declined' }) } } });
    await page.window.loadBookings();
    click(page, delBtn(page, 'declined'));
    click(page, page.$('#bookings-declined .bk-delete-yes'));
    await page.settle(30);
    assert.equal(exists(page, 'd'), false);
    assert.equal(page.$('#bookings-declined').textContent, 'None.');
    page.close();
});

test('B26: a failed delete keeps the card, re-enables the buttons and toasts', async () => {
    const { page } = await open({ seed: { bookings: { p: B('p') } } });
    await page.window.loadBookings();
    await page.eval(`(() => { const o = db.collection.bind(db); db.collection = n => { const c = o(n);
        if (n === 'bookings') { const d = c.doc; c.doc = id => { const r = d(id); r.delete = async () => { throw new Error('nope'); }; return r; }; }
        return c; }; })()`);
    click(page, delBtn(page));
    const yes = page.$('#bookings-pending .bk-delete-yes'), cancel = page.$('#bookings-pending .bk-delete-cancel');
    click(page, yes);
    assert.equal(yes.disabled, true);
    assert.equal(cancel.disabled, true);
    await page.settle(30);
    assert.equal(yes.disabled, false);
    assert.equal(cancel.disabled, false);
    assert.equal(toastText(page), "Couldn't delete this request — try again.");
    assert.equal(page.$$('#bookings-pending .booking-card').length, 1);
    assert.equal(exists(page, 'p'), true);
    page.close();
});
