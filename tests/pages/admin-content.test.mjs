// admin.html content editors: services and rates, FAQ, email templates, theme picker,
// toast, tabs. Edits are saved through the page's own Save button and read back from
// the demo store.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadPage, fill, click, demoData, ROOT } from './harness.mjs';

const TEMPLATES = readFileSync(path.join(ROOT, 'email-templates.json'), 'utf8');
const NOW = '2026-03-15T10:00:00';

async function open(opts = {}) {
    const page = await loadPage('admin.html', {
        now: NOW,
        fetch: async url => {
            if (url.endsWith('email-templates.json')) return new Response(TEMPLATES, { status: 200, headers: { 'Content-Type': 'application/json' } });
            throw new TypeError('network disabled in tests: ' + url);
        },
        ...opts,
    });
    page.window.confirm = () => true;
    await page.settle(100);
    return page;
}

async function save(page) {
    click(page, '#saveBtn');
    await page.settle(100);
}

const rows = page => page.$$('#services-list .service-row');
const settings = page => demoData(page, 'config').settings;
const privRates = page => demoData(page, 'private').rates.services;
const toast = page => page.$('#toast');

// ── services and rates ────────────────────────────────────────────

test('services render from settings, with hidden rates merged in from private/rates', async () => {
    const page = await open();
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.equal(rows(page).length, 5);
    const lawn = rows(page)[3];
    assert.equal(lawn.querySelector('.svc-name').value, 'Lawn Care');
    // The demo keeps lawn's rate only in private/rates, not in config/settings
    assert.equal(settings(page).services[3].rate, undefined);
    assert.equal(lawn.querySelector('.rate-base').value, '35');
    assert.equal(lawn.querySelector('.rate-min').value, '1');
    assert.equal(lawn.querySelector('.rate-notes').value, 'Quoted after a first visit.');
    assert.equal(lawn.querySelector('.rate-public').checked, false);
    assert.equal(rows(page)[0].querySelector('.rate-public').checked, true);
    page.close();
});

test('an edited service round-trips through Save: public rate in settings, hidden rate only in private', async () => {
    const page = await open();
    const [tidy, , , lawn] = rows(page);
    tidy.querySelector('.svc-name').value = 'Tidy & Trim <b>';
    tidy.querySelector('.svc-desc').value = 'New "desc"';
    tidy.querySelector('.svc-icon-input').value = '🍀';
    tidy.querySelector('.rate-base').value = '50';
    tidy.querySelector('.rate-min').value = '3';
    tidy.querySelector('.rate-notes').value = '  notes  ';
    lawn.querySelector('.rate-base').value = '40';
    await save(page);

    const pub = settings(page).services;
    assert.equal(pub[0].id, 'tidy');
    assert.equal(pub[0].name, 'Tidy & Trim <b>');
    assert.equal(pub[0].desc, 'New "desc"');
    assert.equal(pub[0].icon, '🍀');
    assert.deepEqual(pub[0].rate, { base: '50', min: '3', notes: 'notes', public: true });
    // lawn is not public: no rate in the public settings, full rate in private
    assert.equal('rate' in pub[3], false);
    assert.equal(pub[3].name, 'Lawn Care');
    assert.deepEqual(privRates(page).lawn, { base: '40', min: '1', notes: 'Quoted after a first visit.', public: false });
    assert.equal(privRates(page).tidy.base, '50');
    assert.match(toast(page).textContent, /Saved/);
    assert.equal(toast(page).className, 'show success');

    // And the editor shows the same thing after a fresh load
    const ls = page.window.localStorage;
    const storage = {};
    for (let i = 0; i < ls.length; i++) storage[ls.key(i)] = ls.getItem(ls.key(i));
    const again = await open({ storage });
    assert.equal(rows(again)[0].querySelector('.svc-name').value, 'Tidy & Trim <b>');
    assert.equal(rows(again)[3].querySelector('.rate-base').value, '40');
    again.close();
    page.close();
});

test('B6: a payment link is saved on the public service, trimmed, and shown again on reload', async () => {
    const page = await open();
    const [tidy, , , lawn] = rows(page);
    assert.equal(tidy.querySelector('.svc-paylink').value, '', 'no link in the demo seed');
    assert.equal(tidy.querySelector('.svc-paylink').type, 'url');
    tidy.querySelector('.svc-paylink').value = '  https://buy.stripe.com/tidy "x"  ';
    lawn.querySelector('.svc-paylink').value = 'https://buy.stripe.com/lawn';
    await save(page);
    const pub = settings(page).services;
    assert.equal(pub[0].payLink, 'https://buy.stripe.com/tidy "x"');
    // lawn's rate is private, but its link is public like its name
    assert.equal(pub[3].payLink, 'https://buy.stripe.com/lawn');
    assert.equal('rate' in pub[3], false);
    assert.equal(pub[1].payLink, '');

    const ls = page.window.localStorage;
    const storage = {};
    for (let i = 0; i < ls.length; i++) storage[ls.key(i)] = ls.getItem(ls.key(i));
    const again = await open({ storage });
    const field = rows(again)[0].querySelector('.svc-paylink');
    assert.equal(field.value, 'https://buy.stripe.com/tidy "x"', 'escaped into the value attribute, not broken out of it');
    assert.equal(rows(again)[3].querySelector('.svc-paylink').value, 'https://buy.stripe.com/lawn');
    again.close();
    page.close();
});

test('switching "Show rate publicly" moves a rate into or out of the public settings', async () => {
    const page = await open();
    const [tidy, , , lawn] = rows(page);
    tidy.querySelector('.rate-public').checked = false;
    lawn.querySelector('.rate-public').checked = true;
    await save(page);
    const pub = settings(page).services;
    assert.equal('rate' in pub[0], false);
    assert.equal(privRates(page).tidy.public, false);
    assert.equal(pub[3].rate.public, true);
    assert.equal(pub[3].rate.base, '35');
    page.close();
});

test('the active toggle follows the checkbox and is saved', async () => {
    const page = await open();
    const row = rows(page)[1];
    assert.equal(row.classList.contains('inactive'), false);
    const box = row.querySelector('input[type=checkbox]');
    box.checked = false;
    box.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    assert.equal(row.classList.contains('inactive'), true);
    await save(page);
    assert.equal(settings(page).services[1].active, false);
    box.checked = true;
    box.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    assert.equal(row.classList.contains('inactive'), false);
    page.close();
});

test('Add service appends a blank private row; Save gives it an id and keeps its rate out of settings', async () => {
    const page = await open();
    click(page, '#addServiceBtn');
    assert.equal(rows(page).length, 6);
    const row = rows(page)[5];
    assert.equal(row.querySelector('.svc-name').value, '');
    assert.equal(row.querySelector('.rate-public').checked, false);
    // edits made before the click survive the re-render
    row.querySelector('.svc-name').value = 'Hedge Cutting';
    rows(page)[0].querySelector('.svc-name').value = 'Edited first';
    click(page, '#addServiceBtn');
    assert.equal(rows(page).length, 7);
    assert.equal(rows(page)[0].querySelector('.svc-name').value, 'Edited first');
    assert.equal(rows(page)[5].querySelector('.svc-name').value, 'Hedge Cutting');
    await save(page);
    const pub = settings(page).services;
    assert.equal(pub.length, 7);
    assert.match(pub[5].id, /^svc_\d+$/);
    assert.match(pub[6].id, /^svc_\d+$/);
    assert.notEqual(pub[5].id, pub[6].id);
    assert.equal(pub[5].name, 'Hedge Cutting');
    assert.equal('rate' in pub[5], false);
    assert.ok(privRates(page)[pub[5].id]);
    page.close();
});

test('Remove asks first, keeps unsaved edits in other rows, and honours a no', async () => {
    const page = await open();
    const asked = [];
    page.window.confirm = msg => { asked.push(msg); return false; };
    rows(page)[2].querySelector('.svc-delete').click();
    assert.equal(rows(page).length, 5);
    assert.match(asked[0], /Remove "Plant Sitting"\? This cannot be undone\./);

    page.window.confirm = msg => { asked.push(msg); return true; };
    rows(page)[4].querySelector('.svc-name').value = 'Planning edited';
    rows(page)[0].querySelector('.svc-delete').click();
    assert.equal(rows(page).length, 4);
    assert.equal(rows(page)[0].querySelector('.svc-name').value, 'Seasonal Planting');
    assert.equal(rows(page)[3].querySelector('.svc-name').value, 'Planning edited');

    // a blank name falls back to "this service" in the question
    rows(page)[0].querySelector('.svc-name').value = '  ';
    rows(page)[0].querySelector('.svc-delete').click();
    assert.match(asked.at(-1), /Remove "this service"\?/);

    await save(page);
    assert.deepEqual(settings(page).services.map(s => s.id), ['sitting', 'lawn', 'design']);
    assert.deepEqual(Object.keys(privRates(page)).sort(), ['design', 'lawn', 'sitting']);
    page.close();
});

test('readServicesFromUI keeps fields the form does not show (id)', async () => {
    const page = await open();
    const out = page.eval('readServicesFromUI()');
    assert.equal(out.map(s => s.id).join(), 'tidy,planting,sitting,lawn,design');
    assert.equal(out[0].rate.base, '45');
    page.close();
});

test('publicService strips a rate unless it is public', async () => {
    const page = await open();
    const f = page.window.publicService;
    const noRate = { id: 'a', name: 'A' };
    assert.equal(f(noRate), noRate);
    const pubSvc = { id: 'b', rate: { public: true, base: '1' } };
    assert.equal(f(pubSvc), pubSvc);
    assert.equal(JSON.stringify(f({ id: 'c', name: 'C', rate: { public: false, base: '2' } })), '{"id":"c","name":"C"}');
    page.close();
});

test('saveConfig refuses to run before the private rates loaded and writes nothing', async () => {
    const page = await open();
    const before = JSON.stringify([demoData(page, 'config'), demoData(page, 'private')]);
    rows(page)[0].querySelector('.svc-name').value = 'Should not save';
    page.window.eval('ratesLoaded = false');
    await save(page);
    assert.match(toast(page).textContent, /private rates didn't load/);
    assert.equal(toast(page).className, 'show error');
    assert.equal(JSON.stringify([demoData(page, 'config'), demoData(page, 'private')]), before);
    assert.equal(page.$('#saveBtn').disabled, false);
    page.close();
});

test('saveConfig refuses to run before the settings loaded', async () => {
    const page = await open();
    const before = JSON.stringify(demoData(page, 'config'));
    page.window.eval('settingsLoaded = false');
    await save(page);
    assert.match(toast(page).textContent, /settings didn't finish loading/);
    assert.equal(JSON.stringify(demoData(page, 'config')), before);
    page.close();
});

test('a failed private save stops before the public save and re-enables the button', async () => {
    const page = await open();
    page.window.eval(`(() => {
        const orig = db.collection.bind(db);
        db.collection = name => {
            const c = orig(name);
            if (name !== 'private') return c;
            return { doc: id => { const d = c.doc(id); return id === 'rates' ? { get: () => d.get(), set: () => Promise.reject(new Error('down')) } : d; } };
        };
    })()`);
    const before = JSON.stringify(demoData(page, 'config'));
    rows(page)[0].querySelector('.svc-name').value = 'Lost edit';
    click(page, '#saveBtn');
    assert.equal(page.$('#saveBtn').disabled, true);
    assert.equal(page.$('#saveBtn').textContent, 'Saving…');
    await page.settle(100);
    assert.match(toast(page).textContent, /Save failed/);
    assert.equal(toast(page).className, 'show error');
    assert.equal(JSON.stringify(demoData(page, 'config')), before);
    assert.equal(page.$('#saveBtn').disabled, false);
    assert.equal(page.$('#saveBtn').textContent, 'Save Changes');
    page.close();
});

test('contact and payment fields are harvested on Save', async () => {
    const page = await open();
    fill(page, '#cfg-email', '  me@example.org ');
    fill(page, '#cfg-venmo', ' @me ');
    fill(page, '#cfg-cashapp', '$me');
    fill(page, '#cfg-zelle', 'z@example.org');
    await save(page);
    const s = settings(page);
    assert.equal(s.email, 'me@example.org');
    assert.equal(s.venmoHandle, '@me');
    assert.equal(s.cashappHandle, '$me');
    assert.equal(s.zelleHandle, 'z@example.org');
    page.close();
});

// ── FAQ ───────────────────────────────────────────────────────────

const faqRows = page => page.$$('#faq-list .faq-admin-row');

test('FAQ renders, edits are trimmed, added and removed rows are saved', async () => {
    const page = await open();
    const n = faqRows(page).length;
    assert.equal(n, 4);
    assert.equal(faqRows(page)[0].querySelector('.faq-q').value, 'Which areas do you cover?');

    faqRows(page)[0].querySelector('.faq-q').value = '  New question? ';
    faqRows(page)[0].querySelector('.faq-a').value = ' New <i>answer</i> \n';
    click(page, '#addFaqBtn');
    assert.equal(faqRows(page).length, n + 1);
    // the edit made before Add is still there
    assert.equal(faqRows(page)[0].querySelector('.faq-q').value, '  New question? '.trim());
    faqRows(page)[n].querySelector('.faq-q').value = 'Extra?';
    faqRows(page)[n].querySelector('.faq-a').value = 'Yes.';
    faqRows(page)[1].querySelector('.faq-del').click();
    assert.equal(faqRows(page).length, n);
    // a pending edit in another row survives a delete
    assert.equal(faqRows(page)[0].querySelector('.faq-q').value, 'New question?');
    await save(page);
    const faq = settings(page).faq;
    assert.equal(faq.length, n);
    assert.deepEqual(faq[0], { q: 'New question?', a: 'New <i>answer</i>' });
    assert.deepEqual(faq.at(-1), { q: 'Extra?', a: 'Yes.' });
    assert.equal(faq.some(x => x.q === page.eval('SITE_CONFIG.defaultFaq[1].q')), false);
    assert.equal(faq.some(x => x.q === page.eval('SITE_CONFIG.defaultFaq[2].q')), true);
    page.close();
});

test('readFaqFromUI returns trimmed pairs from the rows on screen', async () => {
    const page = await open();
    faqRows(page)[2].querySelector('.faq-q').value = '\t Q \n';
    const out = page.eval('readFaqFromUI()');
    assert.equal(out.length, 4);
    assert.equal(out[2].q, 'Q');
    page.close();
});

test('FAQ falls back to the config default when the saved settings have none', async () => {
    const page = await open({ seed: { config: { settings: { email: 'a@b.c', availableDates: [] } } } });
    assert.equal(faqRows(page).length, page.eval('SITE_CONFIG.defaultFaq.length'));
    page.close();
});

// ── DEFAULTS shared by reference (docs/overhaul-findings.md) ──────

test('editing services and FAQ in the panel never changes the DEFAULTS arrays', async () => {
    const page = await open({ seed: { config: { settings: { email: 'a@b.c', availableDates: [] } } } });
    const snap = page.eval('JSON.stringify([DEFAULTS.faq, DEFAULTS.services])');
    faqRows(page)[0].querySelector('.faq-q').value = 'changed';
    faqRows(page)[1].querySelector('.faq-del').click();
    click(page, '#addFaqBtn');
    rows(page)[0].querySelector('.svc-name').value = 'changed';
    rows(page)[1].querySelector('.svc-delete').click();
    click(page, '#addServiceBtn');
    await save(page);
    assert.equal(page.eval('JSON.stringify([DEFAULTS.faq, DEFAULTS.services])'), snap);
    page.close();
});

test('config built from saved settings does not alias the DEFAULTS arrays', async () => {
    const page = await open({ seed: { config: { settings: { email: 'a@b.c', availableDates: [] } } } });
    assert.equal(page.eval('config.faq === DEFAULTS.faq'), false);
    assert.equal(page.eval('config.testimonials === DEFAULTS.testimonials'), false);
    assert.equal(page.eval('config.services === DEFAULTS.services'), false);
    assert.equal(page.eval('JSON.stringify(config.faq) === JSON.stringify(DEFAULTS.faq)'), true, 'same content');
    page.close();
});

// ── email templates ───────────────────────────────────────────────

const subj = (page, k) => page.$('#tmpl-subj-' + k);
const body = (page, k) => page.$('#tmpl-body-' + k);

test('the template editor lists the fourteen mail types and the day-before text (B46c) with the shipped defaults', async () => {
    const page = await open();
    assert.equal(page.$$('#email-templates-list details').length, 15);
    const def = JSON.parse(TEMPLATES);
    assert.equal(subj(page, 'booking_visitor').value, def.booking_visitor.subject);
    assert.equal(body(page, 'booking_confirmed').value, def.booking_confirmed.body);
    assert.match(page.$$('#email-templates-list summary')[0].textContent, /Booking request received/);
    assert.match(page.$('#email-templates-list .cal-instructions-body p').textContent, /\{name\}/);
    // B11: the review request is listed, with its own placeholder and default
    assert.equal(subj(page, 'review_request').value, def.review_request.subject);
    assert.match(body(page, 'review_request').value, /\{reviewUrl\}/);
    assert.match(page.$$('#email-templates-list summary')[9].textContent, /Review request/);
    assert.match(page.$$('#email-templates-list .tmpl-hint')[9].textContent, /\{reviewUrl\}/);
    // B14c: the day-before reminder, with the visitor-safe variables and its default
    assert.match(page.$$('#email-templates-list summary')[10].textContent, /Day-before reminder/);
    assert.match(page.$$('#email-templates-list .tmpl-hint')[10].textContent, /\{policy\}/);
    assert.doesNotMatch(page.$$('#email-templates-list .tmpl-hint')[10].textContent, /\{email\}|\{notes\}|\{phone\}/);
    assert.equal(subj(page, 'booking_reminder').value, def.booking_reminder.subject);
    assert.equal(body(page, 'booking_reminder').value, def.booking_reminder.body);
    // B33b: the quote, with its default
    assert.match(page.$$('#email-templates-list summary')[12].textContent, /Quote/);
    assert.equal(body(page, 'quote_offer').value, def.quote_offer.body);
    // B33c: the two quote-accepted mails, last; only the operator's offers {bookingLink}
    assert.match(page.$$('#email-templates-list summary')[13].textContent, /Quote accepted/);
    assert.match(page.$$('#email-templates-list .tmpl-hint')[13].textContent, /\{bookingLink\}/);
    assert.doesNotMatch(page.$$('#email-templates-list .tmpl-hint')[14].textContent, /\{bookingLink\}|\{email\}/);
    assert.equal(body(page, 'quote_accepted_admin').value, def.quote_accepted_admin.body);
    assert.equal(body(page, 'quote_accepted_visitor').value, def.quote_accepted_visitor.body);
    page.close();
});

test('edited templates are saved trimmed and come back in the editor', async () => {
    const page = await open();
    subj(page, 'booking_declined').value = '  Sorry {name}  ';
    body(page, 'booking_declined').value = '\n</textarea><b>"x" & y</b>\nline2  \n';
    await save(page);
    const t = settings(page).emailTemplates;
    assert.equal(Object.keys(t).length, 15);
    assert.deepEqual(t.booking_declined, { subject: 'Sorry {name}', body: '</textarea><b>"x" & y</b>\nline2' });
    assert.equal(t.booking_visitor.subject, JSON.parse(TEMPLATES).booking_visitor.subject);

    page.window.eval('renderTemplateEditor()');
    assert.equal(subj(page, 'booking_declined').value, 'Sorry {name}');
    assert.equal(body(page, 'booking_declined').value, '</textarea><b>"x" & y</b>\nline2');
    assert.equal(page.$$('#email-templates-list b').length, 0);
    page.close();
});

test('a saved empty template stays empty; a missing one shows the default', async () => {
    const page = await open();
    page.eval('config.emailTemplates = { booking_admin: { subject: "", body: "" }, rates_admin: { subject: "S" } }');
    page.window.eval('renderTemplateEditor()');
    const def = JSON.parse(TEMPLATES);
    assert.equal(subj(page, 'booking_admin').value, '');
    assert.equal(body(page, 'booking_admin').value, '');
    assert.equal(subj(page, 'rates_admin').value, 'S');
    assert.equal(body(page, 'rates_admin').value, def.rates_admin.body);
    assert.equal(subj(page, 'question_admin').value, def.question_admin.subject);
    page.close();
});

test('readTemplatesFromUI skips a type whose fields are missing', async () => {
    const page = await open();
    subj(page, 'rates_visitor').remove();
    const t = page.eval('readTemplatesFromUI()');
    assert.equal('rates_visitor' in t, false);
    assert.equal(Object.keys(t).length, 14);
    page.close();
});

test('the template editor does nothing when its container is missing', async () => {
    const page = await open();
    page.$('#email-templates-list').remove();
    page.window.eval('renderTemplateEditor()');
    assert.deepEqual(page.errors.map(e => e.message), []);
    page.close();
});

// ── appearance ────────────────────────────────────────────────────

const cards = page => page.$$('#theme-picker .theme-card');
const primary = page => page.document.documentElement.style.getPropertyValue('--primary');

test('the theme picker shows every preset and marks the current one', async () => {
    const page = await open();
    assert.deepEqual(cards(page).map(c => c.dataset.theme), ['grove', 'coastal', 'lavender', 'slate', 'terracotta']);
    assert.deepEqual(cards(page).filter(c => c.classList.contains('selected')).map(c => c.dataset.theme), ['grove']);
    assert.equal(cards(page)[1].querySelectorAll('.theme-swatch').length, 4);
    assert.match(cards(page)[1].querySelector('.theme-name').textContent, /\S/);
    page.close();
});

test('clicking a theme card applies it at once and Save stores the choice', async () => {
    const page = await open();
    const coastal = page.eval('THEMES.coastal.primary');
    assert.notEqual(primary(page), coastal);
    click(page, cards(page)[1]);
    assert.equal(primary(page), coastal);
    assert.deepEqual(cards(page).filter(c => c.classList.contains('selected')).map(c => c.dataset.theme), ['coastal']);
    assert.equal(page.eval('config.theme'), 'coastal');
    // not saved until Save
    assert.equal(settings(page).theme, 'grove');
    await save(page);
    assert.equal(settings(page).theme, 'coastal');

    page.window.selectTheme('slate');
    assert.deepEqual(cards(page).filter(c => c.classList.contains('selected')).map(c => c.dataset.theme), ['slate']);
    assert.equal(primary(page), page.eval('THEMES.slate.primary'));
    page.close();
});

test('a saved theme is applied and selected when the panel opens', async () => {
    const page = await open({ seed: { config: { settings: { email: 'a@b.c', availableDates: [], theme: 'terracotta' } } } });
    assert.equal(primary(page), page.eval('THEMES.terracotta.primary'));
    assert.deepEqual(cards(page).filter(c => c.classList.contains('selected')).map(c => c.dataset.theme), ['terracotta']);
    page.close();
});

test('the theme picker renders nothing when its container is missing', async () => {
    const page = await open();
    page.$('#theme-picker').remove();
    page.window.eval('renderThemePicker()');
    assert.deepEqual(page.errors.map(e => e.message), []);
    page.close();
});

// ── toast ─────────────────────────────────────────────────────────

test('showToast shows the message, defaults to success, and hides itself', async () => {
    const page = await open();
    page.window.showToast('Hello');
    assert.equal(toast(page).textContent, 'Hello');
    assert.equal(toast(page).className, 'show success');
    page.window.showToast('Oops', 'error');
    assert.equal(toast(page).textContent, 'Oops');
    assert.equal(toast(page).className, 'show error');
    assert.equal(toast(page).className, 'show error');
    await page.settle(3800);
    assert.equal(toast(page).className, '');
    page.close();
});

// ── tabs ──────────────────────────────────────────────────────────

test('tab buttons switch the visible panel', async () => {
    const page = await open();
    const active = () => page.$$('.tab-panel.active').map(p => p.id);
    assert.deepEqual(active(), ['tab-settings']);
    for (const tab of ['services', 'faq', 'testimonials', 'calendar', 'settings']) {
        const btn = page.$(`.tab-btn[data-tab="${tab}"]`);
        click(page, btn);
        await page.settle(50);
        assert.deepEqual(active(), ['tab-' + tab]);
        assert.deepEqual(page.$$('.tab-btn.active').map(b => b.dataset.tab), [tab]);
    }
    page.close();
});

// B15: under 600 px the five tabs wrap to two rows instead of scrolling sideways.
test('the tab bar wraps on small screens instead of scrolling', () => {
    const html = readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
    const small = html.slice(html.indexOf('@media (max-width: 600px)'));
    const block = small.slice(0, small.indexOf('}', small.indexOf('.tab-nav {')) + 1);
    assert.match(block, /\.tab-nav \{[^}]*flex-wrap: wrap/);
    assert.doesNotMatch(block, /\.tab-nav \{[^}]*overflow-x/);
    assert.match(block, /\.tab-btn \{[^}]*flex: 1 1 auto/);
});

test('the Calendar tab loads the booking lists and the Testimonials tab the pending ones', async () => {
    const page = await open();
    assert.match(page.$('#bookings-pending').textContent, /Loading/);
    click(page, '.tab-btn[data-tab="calendar"]');
    await page.settle(100);
    assert.match(page.$('#bookings-pending').textContent, /Priya S\./);
    assert.match(page.$('#bookings-confirmed').textContent, /Marcus L\./);
    assert.match(page.$('#pending-list').textContent, /Loading/);
    click(page, '.tab-btn[data-tab="testimonials"]');
    await page.settle(100);
    assert.match(page.$('#pending-list').textContent, /Jo R\./);
    page.close();
});

test('Save gives an id to a stored service that has none, and files its rate under that id', async () => {
    const page = await open({ seed: { config: { settings: { email: 'a@b.c', availableDates: [], services: [
        { icon: '🌿', name: 'Old service', desc: '', active: true, rate: { base: '9', min: '', notes: '', public: false } },
    ] } } } });
    assert.equal(rows(page).length, 1);
    await save(page);
    const s = settings(page).services[0];
    assert.match(s.id, /^svc_\d+_0$/);
    assert.equal('rate' in s, false);
    assert.equal(privRates(page)[s.id].base, '9');
    page.close();
});
