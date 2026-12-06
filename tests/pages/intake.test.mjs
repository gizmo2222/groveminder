// B29: per-service intake questions. The booking form shows the selected service's
// questions and saves the answers; the admin panel edits the questions, shows the
// answers on the booking card and in the CSV backup.
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadPage, fill, click, submit, demoData, ROOT } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const TEMPLATES = readFileSync(path.join(ROOT, 'email-templates.json'), 'utf8');

const SERVICES = [
    { id: 's1', icon: 'M', name: 'Mowing', desc: 'Cut', active: true, questions: [
        { label: 'Roughly how big is the lawn?', required: true },
        { label: 'Any pets?', required: false },
        { label: 'Gate <code>', required: false },
    ] },
    { id: 's2', icon: 'H', name: 'Hedges', desc: 'Trim', active: true },
    { id: 's3', icon: 'O', name: 'Old', desc: 'gone', active: false, questions: [{ label: 'Hidden?', required: true }] },
];
const settings = (over = {}) => ({
    email: 'hello@example.com', availableDates: ['2026-03-20'], theme: 'grove',
    services: SERVICES, faq: [], testimonials: [], ...over,
});

async function openIndex(over = {}) {
    const page = await loadPage('index.html', { now: NOW, seed: { config: { settings: settings(over) } } });
    const D = page.window.Date, orig = D.now.bind(D);
    D.now = () => orig() + 5000;   // past the 3 s bot check
    const calls = [];
    const prev = page.window.fetch;
    page.window.fetch = async (u, init) => { calls.push(JSON.parse(init.body)); return prev(u, init); };
    return { page, calls };
}
const questionLabels = page => page.$$('#b-questions label').map(l => l.textContent);
function fillBooking(page, service = 'Mowing') {
    fill(page, '#b-name', 'Jane Smith');
    fill(page, '#b-email', 'jane@email.com');
    fill(page, '#b-service', service);
    fill(page, '#b-date', '2026-03-20');
}

// ── booking form ────────────────────────────────────────────────

test('B29: the question fields follow the selected service', async () => {
    const { page } = await openIndex();
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.deepEqual(questionLabels(page), [], 'no service selected: no questions');
    fill(page, '#b-service', 'Mowing');
    assert.deepEqual(questionLabels(page), ['Roughly how big is the lawn? *', 'Any pets?', 'Gate <code>']);
    const inputs = page.$$('#b-questions input');
    assert.deepEqual(inputs.map(i => i.id), ['b-q1', 'b-q2', 'b-q3']);
    assert.deepEqual(page.$$('#b-questions label').map(l => l.htmlFor), ['b-q1', 'b-q2', 'b-q3']);
    assert.deepEqual(inputs.map(i => i.required), [true, false, false]);
    assert.ok(inputs.every(i => i.maxLength === 300 && i.closest('.form-group')));
    assert.equal(page.$('#b-questions code'), null, 'a label is text, not markup');
    fill(page, '#b-service', 'Hedges');
    assert.deepEqual(questionLabels(page), [], 'a service without questions shows none');
    fill(page, '#b-service', 'Other');
    assert.deepEqual(questionLabels(page), []);
    fill(page, '#b-service', 'Mowing');
    assert.equal(page.$$('#b-questions input').length, 3);
    page.close();
});

test('B29: a required question blocks the submit', async () => {
    const { page, calls } = await openIndex();
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 0);
    assert.equal(calls.length, 0);
    assert.ok(page.$('#b-q1').closest('.form-group').classList.contains('is-invalid'));
    page.close();
});

test('B29: the saved booking has the answers map with labels, blanks left out; the mail gets the list', async () => {
    const { page, calls } = await openIndex();
    fillBooking(page);
    fill(page, '#b-q1', '  About 200 m2 ');
    fill(page, '#b-q3', '4321');
    submit(page, '#bookingForm');
    await page.settle();
    const saved = Object.values(demoData(page, 'bookings'));
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0].answers, {
        q1: { q: 'Roughly how big is the lawn?', a: 'About 200 m2' },
        q3: { q: 'Gate <code>', a: '4321' },
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].vars.answers, [
        { q: 'Roughly how big is the lawn?', a: 'About 200 m2' },
        { q: 'Gate <code>', a: '4321' },
    ]);
    // the reset clears the question fields along with the service
    assert.equal(page.$('#b-service').value, '');
    assert.deepEqual(questionLabels(page), []);
    page.close();
});

test('B29: a service without questions saves and sends no answers, as before', async () => {
    const { page, calls } = await openIndex();
    fillBooking(page, 'Hedges');
    submit(page, '#bookingForm');
    await page.settle();
    const saved = Object.values(demoData(page, 'bookings'));
    assert.equal(saved.length, 1);
    assert.equal('answers' in saved[0], false);
    assert.equal('answers' in calls[0].vars, false);
    page.close();
});

test('B29: only optional questions left blank give no answers field', async () => {
    const { page } = await openIndex({ services: [{ name: 'Mowing', active: true, questions: [{ label: 'Pets?', required: false }, { label: '  ', required: true }] }] });
    fill(page, '#b-service', 'Mowing');
    assert.deepEqual(questionLabels(page), ['Pets?'], 'an empty label shows no field');
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    const saved = Object.values(demoData(page, 'bookings'));
    assert.equal(saved.length, 1);
    assert.equal('answers' in saved[0], false);
    page.close();
});

test('B29: the demo shows its Garden Tidy-Up question', async () => {
    const page = await loadPage('index.html', { now: NOW });
    fill(page, '#b-service', 'Garden Tidy-Up');
    assert.deepEqual(questionLabels(page), ['Roughly how big is the garden?']);
    page.close();
});

// ── admin: services ─────────────────────────────────────────────

async function openAdmin(opts = {}) {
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
const svcRows = page => page.$$('#services-list .service-row');
const qRows = row => [...row.querySelectorAll('.svc-q-row')];
const saveAdmin = async page => { click(page, '#saveBtn'); await page.settle(100); };
const pubServices = page => demoData(page, 'config').settings.services;

test('B29 admin: questions render under the payment link, edit, add, remove and save', async () => {
    const page = await openAdmin();
    assert.deepEqual(page.errors.map(e => e.message), []);
    const tidy = svcRows(page)[0];
    assert.equal(tidy.querySelector('.svc-q-title').textContent, 'Intake questions (optional)');
    assert.ok(tidy.querySelector('.svc-paylink').compareDocumentPosition(tidy.querySelector('.svc-questions')) & 4, 'after the payment link');
    assert.equal(qRows(tidy).length, 1);
    assert.equal(qRows(tidy)[0].querySelector('.svc-q-label').value, 'Roughly how big is the garden?');
    assert.equal(qRows(tidy)[0].querySelector('.svc-q-req').checked, false);
    assert.equal(qRows(tidy)[0].querySelector('.svc-q-label').maxLength, 100);
    // edit, add a required one, add a blank one (dropped on save)
    qRows(tidy)[0].querySelector('.svc-q-label').value = '  How big is the garden?  ';
    click(page, tidy.querySelector('.svc-q-add'));
    qRows(tidy)[1].querySelector('.svc-q-label').value = 'Any steps?';
    qRows(tidy)[1].querySelector('.svc-q-req').checked = true;
    click(page, tidy.querySelector('.svc-q-add'));
    assert.equal(qRows(tidy).length, 3);
    // a second service gets one, then loses it again
    const second = svcRows(page)[1];
    assert.equal(qRows(second).length, 0);
    click(page, second.querySelector('.svc-q-add'));
    qRows(second)[0].querySelector('.svc-q-label').value = 'Gone soon';
    click(page, qRows(second)[0].querySelector('.svc-q-del'));
    assert.equal(qRows(second).length, 0);
    await saveAdmin(page);
    const pub = pubServices(page);
    assert.deepEqual(pub[0].questions, [
        { label: 'How big is the garden?', required: false },
        { label: 'Any steps?', required: true },
    ]);
    assert.equal('questions' in pub[1], false, 'no questions: no key, as before');
    assert.equal('questions' in pub[2], false);
    page.close();
});

test('B29 admin: "+ Add question" hides at five and comes back after a remove; labels capped at 100', async () => {
    const page = await openAdmin();
    const tidy = svcRows(page)[0];
    const add = tidy.querySelector('.svc-q-add');
    for (let i = 0; i < 4; i++) click(page, add);
    assert.equal(qRows(tidy).length, 5);
    assert.equal(add.hidden, true);
    click(page, qRows(tidy)[4].querySelector('.svc-q-del'));
    assert.equal(add.hidden, false);
    click(page, add);
    qRows(tidy).forEach((r, i) => { r.querySelector('.svc-q-label').value = 'Q' + i; });
    qRows(tidy)[4].querySelector('.svc-q-label').value = 'x'.repeat(120);   // maxlength stops typing, not a script
    assert.equal(page.window.readServicesFromUI()[0].questions.length, 5);
    assert.equal(page.window.readServicesFromUI()[0].questions[4].label, 'x'.repeat(100));
    page.close();
});

test('B29 admin: publicService keeps the questions, also for a service with a hidden rate', async () => {
    const page = await openAdmin();
    const q = [{ label: 'Pets?', required: true }];
    const plain = v => JSON.parse(JSON.stringify(v));   // the page's objects come from another realm
    assert.deepEqual(plain(page.window.publicService({ name: 'A', questions: q, rate: { public: false, base: '9' } })), { name: 'A', questions: q });
    assert.deepEqual(plain(page.window.publicService({ name: 'B', questions: q, rate: { public: true, base: '9' } }).questions), q);
    page.close();
});

test('B29 admin: questions survive a re-render from Add service and a save round trip', async () => {
    const page = await openAdmin();
    click(page, '#addServiceBtn');
    assert.equal(qRows(svcRows(page)[0]).length, 1);
    await saveAdmin(page);
    const ls = page.window.localStorage, storage = {};
    for (let i = 0; i < ls.length; i++) storage[ls.key(i)] = ls.getItem(ls.key(i));
    const fresh = await openAdmin({ storage });
    assert.equal(qRows(svcRows(fresh)[0])[0].querySelector('.svc-q-label').value, 'Roughly how big is the garden?');
    fresh.close();
    page.close();
});

// ── admin: booking card, template hint, CSV ─────────────────────

const B = (extra = {}) => ({
    name: 'Ann', email: 'ann@example.com', service: 'Mowing', date: '2026-04-02', notes: 'gate',
    status: 'pending', createdAt: 1000, ...extra,
});

test('B29 admin: the booking card shows the answers under the notes, escaped, in slot order', async () => {
    const seed = { bookings: {
        a1: B({ answers: { q3: { q: 'Gate <b>code</b>', a: '<img src=x>' }, q1: { q: 'Size?', a: 'Big' }, x: { q: 'Bad', a: 'slot' } } }),
        a2: B({ createdAt: 900, name: 'NoAnswers' }),
    } };
    const page = await openAdmin({ seed });
    await page.window.loadBookings();
    const card = page.$('.booking-card[data-id="a1"]');
    const box = card.querySelector('.booking-answers');
    assert.ok(box);
    assert.ok(card.querySelector('.booking-notes').compareDocumentPosition(box) & 4, 'under the notes');
    assert.deepEqual([...box.children].map(d => d.textContent), ['Size?: Big', 'Gate <b>code</b>: <img src=x>']);
    assert.equal(box.querySelector('b, img'), null, 'visitor text is text, not markup');
    assert.equal(page.$('.booking-card[data-id="a2"] .booking-answers'), null);
    page.close();
});

test('B29 admin: the booking_admin template hint lists {answers}', async () => {
    const page = await openAdmin();
    const t = page.eval('EMAIL_TEMPLATE_TYPES').find(x => x.key === 'booking_admin');
    assert.match(t.hint, /\{answers\}/);
    assert.match(JSON.parse(TEMPLATES).booking_admin.body, /\{notes\}\{answers\}\{bookingLink\}/);
    page.close();
});

test('B29 admin: the bookings CSV has an answers column after notes', async () => {
    const state = { blobs: [] };
    const seed = { bookings: {
        a1: B({ answers: { q2: { q: 'Pets?', a: 'A cat' }, q1: { q: 'Size?', a: '=1+1' } } }),
        a2: B({ createdAt: 900 }),
    } };
    const page = await openAdmin({ seed, beforeApp: w => {
        w.URL.createObjectURL = blob => { state.blobs.push(blob); return 'blob:x'; };
        w.URL.revokeObjectURL = () => {};
        w.HTMLAnchorElement.prototype.click = () => {};
    } });
    click(page, '#exportBookingsBtn');
    await page.settle(20);
    const text = Buffer.from(await state.blobs.at(-1).arrayBuffer()).toString('utf8');
    const lines = text.split('\r\n');
    assert.ok(lines[0].includes('"notes","answers"'), lines[0]);
    assert.ok(lines[1].endsWith('"Size?: =1+1 | Pets?: A cat"') || lines[1].includes('"Size?: =1+1 | Pets?: A cat"'), lines[1]);
    assert.equal(lines[0].split(',').filter(c => c === '"answers"').length, 1);
    page.close();
});
