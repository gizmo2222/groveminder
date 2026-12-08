// index.html: brand/meta, config rendering, validation, spam checks, the four forms,
// the Zelle copy button and the FAQ accordion. Covers phase-2 fixes a3, a4, a6, g6.
process.env.TZ = 'America/Chicago';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submit, loadPage, fill, click, demoData, DEMO_PREFIX } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';

function settings(over = {}) {
    return {
        email: 'hello@example.com',
        venmoHandle: '', cashappHandle: '', zelleHandle: '',
        availableDates: ['2026-03-10', '2026-03-20', '2026-03-25'],
        theme: 'grove',
        services: [{ id: 's1', icon: 'S', name: 'Mowing', desc: 'Cut the grass', active: true }],
        faq: [{ q: 'Q one?', a: 'A one' }, { q: 'Q two?', a: 'A two' }],
        testimonials: [],
        ...over,
    };
}

async function load(over = {}, opts = {}) {
    const page = await loadPage('index.html', { now: NOW, seed: { config: { settings: settings(over) } }, ...opts });
    return page;
}

// The bot check wants 3 s since page load: move Date.now() forward instead of waiting.
function skew(page, ms = 5000) {
    const D = page.window.Date, orig = D.now.bind(D);
    D.now = () => orig() + ms;
}

// Spy on the network the page uses for mailer.php. handler(url, init) may return a Response.
function spyMail(page, handler) {
    const calls = [];
    const orig = page.window.fetch;
    page.window.fetch = async (u, init) => {
        calls.push({ url: String(u), body: JSON.parse(init.body) });
        return handler ? handler(u, init) : orig(u, init);
    };
    return calls;
}
const reply = (page, status, body) => new page.window.Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

// Make Firestore writes to one collection fail.
function failWrites(collectionName) {
    return w => {
        const orig = w.firebase.firestore;
        const f = () => {
            const d = orig();
            return { collection: n => {
                const c = d.collection(n);
                return n === collectionName ? Object.assign(c, { add: async () => { throw new Error('offline'); } }) : c;
            } };
        };
        f.FieldValue = orig.FieldValue;
        w.firebase.firestore = f;
    };
}

function fillBooking(page) {
    fill(page, '#b-name', 'Jane Smith');
    fill(page, '#b-email', 'jane@email.com');
    fill(page, '#b-phone', '555-1234');
    fill(page, '#b-service', 'Mowing');
    fill(page, '#b-date', '2026-03-20');
    fill(page, '#b-time', '10:30');
    fill(page, '#b-notes', 'Side gate is open');
}
const fillQa = page => { fill(page, '#q-name', 'Ann'); fill(page, '#q-email', 'ann@x.org'); fill(page, '#q-question', 'Do you do hedges?'); };
const fillRates = page => { fill(page, '#ra-name', 'Rob'); fill(page, '#ra-email', 'rob@x.org'); fill(page, '#ra-service', 'Mowing'); fill(page, '#ra-details', 'Weekly'); };
const shown = page => id => page.$(id).style.display === 'block';

// ── applyMeta ───────────────────────────────────────────────────

test('applyMeta fills brand, hero, labels and footer from SITE_CONFIG', async () => {
    const page = await load();
    const d = page.document;
    assert.equal(d.title, "Wren's Garden Care");
    assert.equal(page.$('#navLogo').textContent, "🌿 Wren's Garden Care");
    assert.equal(page.$('#navBook').textContent, 'Book');
    assert.equal(page.$('#navAsk').textContent, 'Ask');
    assert.equal(page.$('#heroEmoji').textContent, '🌿');
    assert.equal(page.$('#heroTitle').firstElementChild.textContent, 'Wren\'s');
    assert.equal(page.$('#heroTitle').textContent, "Wren's Garden Care");
    assert.equal(page.$('#heroTagline').textContent, '"Gardens tended like they\'re my own"');
    assert.match(page.$('#heroDesc').textContent, /^Garden upkeep/);
    assert.match(page.$('#b-notes').placeholder, /^Anything that helps/);
    assert.equal(page.$('#r-role').placeholder, 'e.g. Client · 2 years');
    assert.match(page.$('#ratesIntro').textContent, /^Rates vary/);
    assert.match(page.$('#ra-details').placeholder, /^What you need/);
    assert.equal(page.$('#footerSiteName').textContent, "🌿 Wren's Garden Care");
    assert.equal(page.$('#footerCopyright').textContent, "Wren's Garden Care");
    assert.equal(page.$('#footerYear').textContent, '2026');
    assert.deepEqual(page.errors, []);
    page.close();
});

test('applyMeta: hero image replaces the emoji; no tagline leaves it empty; one-word name', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { heroImage: 'hero.jpg', tagline: '', siteName: 'Wren' } });
    const img = page.$('img.hero-image');
    assert.ok(img);
    assert.equal(img.getAttribute('src'), 'hero.jpg');
    assert.equal(page.$('#heroEmoji'), null);
    assert.equal(page.$('#heroTagline').textContent, '');
    assert.equal(page.$('#heroTitle').textContent, 'Wren');
    page.close();
});

test('applyMeta never parses the site name as HTML; copy overrides win', async () => {
    const page = await loadPage('index.html', { now: NOW, config: { siteName: '<img src=x onerror=1> Co', copy: { navBook: 'Reserve', ratesIntro: 'Ask me' } } });
    assert.equal(page.$('#heroTitle img'), null);
    assert.equal(page.$('#heroTitle').firstElementChild.textContent, '<img');
    assert.equal(page.$('#navBook').textContent, 'Reserve');
    assert.equal(page.$('#navAsk').textContent, 'Ask');
    assert.equal(page.$('#ratesIntro').textContent, 'Ask me');
    page.close();
});

test('B4: the reply promise on the forms comes from copy.replyWindow, default within 24 hours', async () => {
    let page = await load();
    const spans = [...page.window.document.querySelectorAll('.reply-window')];
    assert.equal(spans.length, 3);
    assert.ok(spans.every(s => s.textContent === 'within 24 hours'));
    assert.match(page.$('#bookSuccess').textContent, /in touch within 24 hours to confirm/);
    page.close();
    page = await loadPage('index.html', { now: NOW, config: { copy: { replyWindow: 'within two working days <b>' } } });
    assert.match(page.$('#bookSuccess').textContent, /in touch within two working days <b> to confirm/);
    assert.match(page.$('#bookingForm .form-note').textContent, /get back to you within two working days <b>\./);
    assert.match(page.$('#qaSuccess').textContent, /reply to your email within two working days <b>\./);
    assert.equal(page.$('.form-note b'), null);
    page.close();
});

test('B5: cancellation policy and deposit note show on the booking form only when set', async () => {
    let page = await load();
    assert.equal(page.$('#bookPolicy').hidden, true);
    assert.equal(page.$('#bookDeposit').hidden, true);
    page.close();
    page = await loadPage('index.html', { now: NOW, config: { copy: { cancellationPolicy: 'Cancel <i>free</i> up to 48 hours before.', depositNote: 'A $20 deposit holds the date.' } } });
    assert.equal(page.$('#bookPolicy').hidden, false);
    assert.equal(page.$('#bookPolicy').textContent, 'Cancel <i>free</i> up to 48 hours before.');
    assert.equal(page.$('#bookPolicy i'), null);
    assert.equal(page.$('#bookDeposit').hidden, false);
    assert.equal(page.$('#bookDeposit').textContent, 'A $20 deposit holds the date.');
    page.close();
});

test('booking date field gets min = today and max = two years on', async () => {
    const page = await load();
    assert.equal(page.$('#b-date').min, '2026-03-15');
    assert.equal(page.$('#b-date').max, '2028-03-15');
    page.close();
});

// ── esc ─────────────────────────────────────────────────────────

test('escHtml escapes the five HTML characters and tolerates null', async () => {
    const page = await load();
    const { escHtml: esc } = page.window;
    assert.equal(esc(`<a href="x" t='y'>&</a>`), '&lt;a href=&quot;x&quot; t=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    assert.equal(esc(null), '');
    assert.equal(esc(undefined), '');
    assert.equal(esc(0), '0');
    page.close();
});

// ── applyConfig ─────────────────────────────────────────────────

test('services render with public rates only, inactive hidden, text escaped', async () => {
    const page = await load({ services: [
        { name: 'Mowing', icon: 'M', desc: 'Cut', active: true, rate: { public: true, base: '40', min: '2', notes: 'Weekends +$10' } },
        { name: 'Hedges', icon: 'H', desc: 'Trim', rate: { public: false, base: '99' } },
        { name: 'Old', icon: 'O', desc: 'gone', active: false },
        { name: '<b>Bold</b>', icon: '<i>', desc: '"q"', active: true, rate: { public: true, base: '' } },
    ] });
    const cards = page.$$('.service-card');
    assert.deepEqual(cards.map(c => c.querySelector('.service-name').textContent), ['Mowing', 'Hedges', '<b>Bold</b>']);
    assert.equal(cards[0].querySelector('.service-rate').firstChild.textContent, '$40/hr · 2 hr min');
    assert.equal(cards[0].querySelector('.service-rate-note').textContent, 'Weekends +$10');
    assert.equal(cards[1].querySelector('.service-rate'), null, 'private rate stays off the page');
    assert.equal(cards[2].querySelector('.service-rate'), null, 'public rate with no base is not shown');
    assert.equal(cards[2].querySelector('b'), null);
    assert.deepEqual([...page.$('#b-service').options].map(o => o.textContent), ['Select...', 'Mowing', 'Hedges', '<b>Bold</b>', 'Other']);
    assert.deepEqual([...page.$('#ra-service').options].map(o => o.textContent), ['Select...', 'Mowing', 'Hedges', '<b>Bold</b>', 'Other']);
    page.close();
});

test('a rate with no minimum or notes shows just the base', async () => {
    const page = await load({ services: [{ name: 'Mowing', icon: 'M', desc: 'Cut', rate: { public: true, base: '40' } }] });
    const r = page.$('.service-rate');
    assert.equal(r.textContent, '$40/hr');
    assert.equal(r.querySelector('.service-rate-note'), null);
    page.close();
});

test('testimonials: incomplete ones dropped, stars clamped 1..5, text escaped', async () => {
    const page = await load({ testimonials: [
        { name: 'Ann', quote: 'Great <b>work</b>', role: 'Client', stars: 3 },
        { name: 'NoQuote' },
        { quote: 'NoName' },
        { name: 'Hi', quote: 'q', stars: 9 },
        { name: 'Lo', quote: 'q', stars: -2 },
        { name: 'Dflt', quote: 'q' },
    ] });
    const cards = page.$$('.testimonial-card');
    assert.equal(cards.length, 4);
    assert.deepEqual(cards.map(c => c.querySelector('.testimonial-stars').textContent.length), [3, 5, 1, 5]);
    assert.equal(cards[0].querySelector('.testimonial-quote').textContent, '"Great <b>work</b>"');
    assert.equal(cards[0].querySelector('b'), null);
    assert.equal(cards[0].querySelector('.testimonial-author').textContent, 'Ann');
    page.close();
});

test('no approved testimonials shows the empty message from siteCopy', async () => {
    const page = await load({ testimonials: [{ name: 'only name' }] });
    assert.equal(page.$$('.testimonial-card').length, 0);
    assert.equal(page.$('.testimonials-empty').textContent, 'Kind words from the people I work with will be shared here soon.');
    page.close();
});

test('pay buttons and footer email follow the saved handles', async () => {
    const page = await load({ venmoHandle: 'wren', cashappHandle: 'wren2', zelleHandle: 'z@x.org' });
    assert.equal(page.$('#venmoLink').href, 'https://venmo.com/wren');
    assert.notEqual(page.$('#venmoLink').style.display, 'none');
    assert.equal(page.$('#cashappLink').href, 'https://cash.app/$wren2');
    assert.equal(page.$('#zelleBtn').dataset.handle, 'z@x.org');
    assert.notEqual(page.$('#zelleBtn').style.display, 'none');
    assert.equal(page.$('#footerEmail').getAttribute('href'), 'mailto:hello@example.com');
    assert.equal(page.$('#footerEmail').textContent, 'hello@example.com');
    assert.equal(page.$('#footerEmailWrap').hidden, false);
    page.close();
});

test('missing handles hide their buttons; no email keeps the footer link hidden', async () => {
    const page = await load({ email: '' });
    for (const id of ['#venmoLink', '#cashappLink', '#zelleBtn']) assert.equal(page.$(id).style.display, 'none', id);
    assert.equal(page.$('#footerEmailWrap').hidden, true);
    page.close();
});

// B43: DEFAULTS holds only the lists, so a site with no config/settings yet must still render.
test('no saved settings: defaults render, pay buttons and footer email hidden, no open days', async () => {
    const page = await loadPage('index.html', { now: NOW, seed: { config: {} } });
    assert.deepEqual(page.errors, []);
    assert.equal(page.eval('JSON.stringify(Object.keys(DEFAULTS))'), '["services","testimonials","faq"]');
    for (const id of ['#venmoLink', '#cashappLink', '#zelleBtn']) assert.equal(page.$(id).style.display, 'none', id);
    assert.equal(page.$('#footerEmailWrap').hidden, true);
    assert.equal(page.$$('.cal-day.available').length, 0);
    assert.equal(page.eval('AVAILABLE_DATES.length'), 0);
    assert.equal(page.eval('JSON.stringify(AVAILABLE_PARTS)'), '{}');
    assert.ok(page.$$('#servicesGrid > *').length > 0, 'default services shown');
    page.close();
});

test('a saved theme is applied to the page', async () => {
    const page = await load({ theme: 'coastal' });
    const root = page.document.documentElement.style;
    const coastal = page.eval('THEMES.coastal');
    assert.equal(root.getPropertyValue('--primary').toLowerCase(), coastal.primary.toLowerCase());
    page.close();
});

test('FAQ accordion opens one item at a time and closes on a second click', async () => {
    const page = await load();
    const items = page.$$('#faqList .faq-item');
    assert.equal(items.length, 2);
    assert.equal(items[0].querySelector('.faq-question').textContent.replace('▾', '').trim(), 'Q one?');
    click(page, items[0].querySelector('.faq-question'));
    assert.ok(items[0].classList.contains('open'));
    click(page, items[1].querySelector('.faq-question'));
    assert.ok(!items[0].classList.contains('open'));
    assert.ok(items[1].classList.contains('open'));
    click(page, items[1].querySelector('.faq-question'));
    assert.ok(!items[1].classList.contains('open'));
    page.close();
});

test('FAQ entries are escaped', async () => {
    const page = await load({ faq: [{ q: '<u>q</u>', a: '<script>x</script>' }] });
    assert.equal(page.$('#faqList u'), null);
    assert.equal(page.$('#faqList .faq-answer-inner').textContent, '<script>x</script>');
    page.close();
});

test('with no saved settings the site-config defaults render', async () => {
    const page = await loadPage('index.html', { now: NOW, seed: {} });
    // seed() ran in demo-firebase, so drop the settings doc and reload through loadConfig again
    page.window.localStorage.setItem(DEMO_PREFIX + 'config', '{}');
    await page.window.loadConfig();
    assert.equal(page.$$('.service-card').length, 5);
    assert.ok(page.$$('#faqList .faq-item').length > 0);
    assert.equal(page.$$('.testimonial-card').length, 0);
    page.close();
});

test('a failing settings read falls back to the defaults (loadConfig catch)', async () => {
    const page = await loadPage('index.html', {
        now: NOW,
        beforeApp: w => {
            const orig = w.firebase.firestore;
            const f = () => ({ collection: () => ({ doc: () => ({ get: async () => { throw new Error('offline'); } }) }) });
            f.FieldValue = orig.FieldValue;
            w.firebase.firestore = f;
        },
    });
    assert.equal(page.$$('.service-card').length, 5);
    assert.deepEqual(page.errors, []);
    page.close();
});

// ── a6: malformed config/settings ───────────────────────────────

test('a6: wrong-shaped services/testimonials/faq/availableDates do not blank the page', async () => {
    const page = await load({
        services: 'oops',
        testimonials: [null, { name: 'Ann', quote: 'Fine' }, 7],
        faq: { q: 'not an array' },
        availableDates: { a: '2026-03-20' },
    });
    assert.equal(page.$('#calMonth').textContent, 'March 2026');
    assert.equal(page.$$('#calGrid .cal-day').length, 31);
    assert.equal(page.$$('#calGrid .cal-day.available').length, 0);
    assert.equal(page.$$('.service-card').length, 5, 'services fall back to the defaults');
    assert.equal(page.$$('.testimonial-card').length, 1);
    assert.equal(page.$('.testimonial-author').textContent, 'Ann');
    assert.ok(page.$$('#faqList .faq-item').length > 0, 'faq falls back to the defaults');
    assert.equal(page.logs.filter(l => l[0] === 'error').length, 0, 'applyConfig did not throw');
    page.close();
});

test('a6: null entries inside arrays are skipped', async () => {
    const page = await load({
        services: [null, { name: 'Mowing', icon: 'M', desc: 'x' }],
        faq: [null, { q: 'Only', a: 'one' }],
        availableDates: [null, '2026-03-20'],
    });
    assert.deepEqual(page.$$('.service-card .service-name').map(e => e.textContent), ['Mowing']);
    assert.equal(page.$$('#faqList .faq-item').length, 1);
    assert.equal(page.$$('#calGrid .cal-day.available').length, 1);
    page.close();
});

test('a6: a non-string email does not break the contact-email text of a send error', async () => {
    const page = await load({ email: 12345 }, { beforeApp: failWrites('bookings') });
    skew(page);
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(page.$('#bookingForm .send-error').textContent, 'Sorry, that did not go through. Please try again later.');
    page.close();
});

test('a6: a non-string email is not shown as a footer mailto link', async () => {
    for (const email of [12345, { a: 1 }, ['x@y.z']]) {
        const page = await load({ email });
        assert.equal(page.$('#footerEmailWrap').hidden, true, JSON.stringify(email));
        page.close();
    }
    const page = await load({ email: 'ann@x.org' });
    assert.equal(page.$('#footerEmailWrap').hidden, false);
    assert.equal(page.$('#footerEmail').getAttribute('href'), 'mailto:ann@x.org');
    page.close();
});

// ── looksLikeBot ────────────────────────────────────────────────

test('looksLikeBot: honeypot filled, or too soon after load', async () => {
    const page = await load();
    const form = page.$('#qaForm');
    assert.equal(page.window.looksLikeBot(form), true, 'under 3 s since load');
    skew(page);
    assert.equal(page.window.looksLikeBot(form), false);
    form.querySelector('.hp-field input').value = 'http://spam';
    assert.equal(page.window.looksLikeBot(form), true, 'honeypot');
    page.close();
});

test('looksLikeBot: exactly 3 s is allowed', async () => {
    const page = await load();
    const loadedAt = page.eval('PAGE_LOADED_AT');
    page.window.Date.now = () => loadedAt + 3000;
    assert.equal(page.window.looksLikeBot(page.$('#qaForm')), false);
    page.window.Date.now = () => loadedAt + 2999;
    assert.equal(page.window.looksLikeBot(page.$('#qaForm')), true);
    page.close();
});

test('B37: the elapsed sent to mailer.php is the clock looksLikeBot reads', async () => {
    const page = await load();
    const loadedAt = page.eval('PAGE_LOADED_AT');
    assert.equal(page.eval('BOT_MIN_MS'), 3000, 'same threshold as mailer.php');
    const calls = spyMail(page);
    page.window.Date.now = () => loadedAt + 2999;
    await page.window.notify('question', {});
    assert.equal(calls[0].body.elapsed, 2999, 'a too-soon send carries the same too-soon number');
    assert.equal(page.window.looksLikeBot(page.$('#qaForm')), true);
    page.window.Date.now = () => loadedAt + 4321.6;
    await page.window.notify('question', {});
    assert.equal(calls[1].body.elapsed, 4322, 'whole ms');
    assert.equal(page.window.looksLikeBot(page.$('#qaForm')), false);
    page.window.Date.now = () => loadedAt - 60000;
    assert.equal(page.window.sinceLoad(), 0, 'a clock moved back counts as just loaded');
    page.close();
});

// ── validateForm ────────────────────────────────────────────────

test('validateForm flags empty required fields and adds one error each', async () => {
    const page = await load();
    const form = page.$('#bookingForm');
    assert.equal(page.window.validateForm(form), false);
    const invalid = page.$$('#bookingForm .form-group.is-invalid');
    assert.equal(invalid.length, 4, 'name, email, service, date');
    assert.deepEqual(page.$$('#bookingForm .field-error').map(e => e.textContent), Array(4).fill('This field is required.'));
    // Running again does not stack messages
    page.window.validateForm(form);
    assert.equal(page.$$('#bookingForm .field-error').length, 4);
    page.close();
});

test('validateForm: whitespace counts as empty; bad email is refused, good one passes', async () => {
    const page = await load();
    const form = page.$('#qaForm');
    fill(page, '#q-name', '   ');
    fill(page, '#q-email', 'not-an-email');
    fill(page, '#q-question', 'Hi');
    assert.equal(page.window.validateForm(form), false);
    const msgs = page.$$('#qaForm .form-group').map(g => g.querySelector('.field-error')?.textContent);
    assert.deepEqual(msgs, ['This field is required.', 'Please enter a valid email address.', undefined]);
    fill(page, '#q-name', 'Ann');
    fill(page, '#q-email', 'ann@x.org');
    assert.equal(page.window.validateForm(form), true);
    assert.equal(page.$$('#qaForm .field-error').length, 0);
    page.close();
});

test('validateForm scrolls the first invalid group into view', async () => {
    const page = await load();
    let target = null;
    page.window.HTMLElement.prototype.scrollIntoView = function () { target = this; };
    page.window.validateForm(page.$('#bookingForm'));
    assert.equal(target, page.$('#b-name').closest('.form-group'));
    page.close();
});

test('typing in an invalid field clears its error', async () => {
    const page = await load();
    page.window.validateForm(page.$('#qaForm'));
    assert.equal(page.$$('#qaForm .field-error').length, 3);
    fill(page, '#q-name', 'A');
    assert.equal(page.$$('#qaForm .field-error').length, 2);
    assert.ok(!page.$('#q-name').closest('.form-group').classList.contains('is-invalid'));
    page.close();
});

test('g6: a date field holding a non-ISO value is refused with a calendar hint', async () => {
    const page = await load();
    fillBooking(page);
    // jsdom sanitises a date input's value, so pretend the browser kept what was typed.
    Object.defineProperty(page.$('#b-date'), 'value', { configurable: true, get: () => '12/1/2026', set() {} });
    assert.equal(page.window.validateForm(page.$('#bookingForm')), false);
    assert.equal(page.$('#b-date').closest('.form-group').querySelector('.field-error').textContent, 'Please pick a date from the calendar.');
    page.close();
});

test('g6: an ISO date passes validation', async () => {
    const page = await load();
    fillBooking(page);
    assert.equal(page.window.validateForm(page.$('#bookingForm')), true);
    page.close();
});

test('g6: a submit with a non-ISO date writes no booking and shows no success', async () => {
    const page = await load();
    skew(page);
    fillBooking(page);
    Object.defineProperty(page.$('#b-date'), 'value', { configurable: true, get: () => '12/1/2026', set() {} });
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 0);
    assert.equal(shown(page)('#bookSuccess'), false);
    page.close();
});

test('g6: where the browser has no date picker (type falls back to text) a typed date is still refused', async () => {
    const page = await load();
    fillBooking(page);
    const el = page.$('#b-date');
    el.type = 'text';
    el.value = '12/1/2026';
    assert.equal(page.window.validateForm(page.$('#bookingForm')), false);
    assert.equal(el.closest('.form-group').querySelector('.field-error').textContent, 'Please pick a date from the calendar.');
    el.value = '2026-12-01';
    assert.equal(page.window.validateForm(page.$('#bookingForm')), true);
    page.close();
});

// ── Booking form ────────────────────────────────────────────────

test('clicking an available calendar day fills the booking date; past and unavailable days do not', async () => {
    const page = await load();
    const days = page.$$('#calGrid .cal-day');
    const avail = days.filter(d => d.classList.contains('available'));
    assert.deepEqual(avail.map(d => d.textContent), ['20', '25'], 'the 10th is in the past');
    click(page, avail[0]);
    assert.equal(page.$('#b-date').value, '2026-03-20');
    assert.ok(avail[0].classList.contains('selected'));
    click(page, days.find(d => d.textContent === '18'));
    assert.equal(page.$('#b-date').value, '2026-03-20');
    page.close();
});

test('booking: valid submit saves a pending booking, thanks the visitor, resets and emails', async () => {
    const page = await load();
    skew(page);
    const calls = spyMail(page);
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    const saved = Object.values(demoData(page, 'bookings'));
    assert.equal(saved.length, 1);
    assert.deepEqual({ ...saved[0], createdAt: typeof saved[0].createdAt }, {
        name: 'Jane Smith', email: 'jane@email.com', phone: '555-1234', service: 'Mowing',
        date: '2026-03-20', time: '10:30', notes: 'Side gate is open', status: 'pending', createdAt: 'number',
    });
    assert.ok(shown(page)('#bookSuccess'));
    assert.equal(page.$('#bookingForm .send-error'), null);
    assert.equal(page.$('#b-name').value, '');
    const btn = page.$('#bookingForm button[type=submit]');
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, 'Send Booking Request');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'mailer.php');
    assert.equal(calls[0].body.form, 'booking');
    assert.equal(calls[0].body.vars.date, '2026-03-20');
    assert.equal(calls[0].body.vars.name, 'Jane Smith');
    assert.equal(calls[0].body.id, Object.keys(demoData(page, 'bookings'))[0]);
    assert.ok(calls[0].body.id);
    assert.equal(calls[0].body.website, '');
    assert.equal(typeof calls[0].body.elapsed, 'number');
    page.close();
});

test('booking: invalid form saves nothing and sends nothing', async () => {
    const page = await load();
    skew(page);
    const calls = spyMail(page);
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 0);
    assert.equal(calls.length, 0);
    assert.equal(shown(page)('#bookSuccess'), false);
    page.close();
});

test('booking: a bot (honeypot) sees success but nothing is saved or sent', async () => {
    const page = await load();
    skew(page);
    const calls = spyMail(page);
    fillBooking(page);
    fill(page, '#bookingForm .hp-field input', 'http://spam');
    submit(page, '#bookingForm');
    await page.settle();
    assert.ok(shown(page)('#bookSuccess'));
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 0);
    assert.equal(calls.length, 0);
    assert.equal(page.$('#b-name').value, '', 'form was reset');
    page.close();
});

test('booking: a submit within 3 s of load is treated as a bot', async () => {
    const page = await load();
    const calls = spyMail(page);
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    assert.ok(shown(page)('#bookSuccess'));
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 0);
    assert.equal(calls.length, 0);
    page.close();
});

test('a3: a rejected booking write shows an error, not success, and keeps what was typed', async () => {
    const page = await load({}, { beforeApp: failWrites('bookings') });
    skew(page);
    const calls = spyMail(page);
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(shown(page)('#bookSuccess'), false);
    const err = page.$('#bookingForm .send-error');
    assert.ok(err);
    assert.equal(err.getAttribute('role'), 'alert');
    assert.equal(err.textContent, 'Sorry, that did not go through. Please email hello@example.com directly.');
    assert.equal(page.$('#b-name').value, 'Jane Smith', 'form not reset');
    assert.equal(page.$('#b-date').value, '2026-03-20');
    const btn = page.$('#bookingForm button[type=submit]');
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, 'Send Booking Request');
    assert.equal(calls.length, 0, 'no email for a booking that was not saved');
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 0);
    page.close();
});

test('a3: a retry after a failed booking clears the old error', async () => {
    let fail = true;
    const page = await load({}, { beforeApp: w => {
        const orig = w.firebase.firestore;
        const f = () => { const d = orig(); return { collection: n => { const c = d.collection(n); const add = c.add; return Object.assign(c, { add: async x => { if (fail) throw new Error('x'); return add(x); } }); } }; };
        f.FieldValue = orig.FieldValue;
        w.firebase.firestore = f;
    } });
    skew(page);
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    assert.ok(page.$('#bookingForm .send-error'));
    fail = false;
    submit(page, '#bookingForm');
    await page.settle();
    assert.equal(page.$('#bookingForm .send-error'), null);
    assert.ok(shown(page)('#bookSuccess'));
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 1);
    page.close();
});

test('booking: a failing email after a saved booking does not undo the success', async () => {
    const page = await load();
    skew(page);
    spyMail(page, () => reply(page, 500, { ok: false }));
    fillBooking(page);
    submit(page, '#bookingForm');
    await page.settle();
    assert.ok(shown(page)('#bookSuccess'));
    assert.equal(page.$('#bookingForm .send-error'), null);
    assert.equal(Object.keys(demoData(page, 'bookings')).length, 1);
    page.close();
});

// ── notify and the question / rates forms ───────────────────────

const mailFailures = {
    'a 429 status': p => reply(p, 429, { ok: false }),
    'a 500 status': p => reply(p, 500, 'oops'),
    'ok:false in a 200': p => reply(p, 200, { ok: false }),
    'a non-JSON 200': p => reply(p, 200, 'not json'),
    'a network error': () => { throw new TypeError('offline'); },
};

for (const [formName, sel, successId, fillFn, label] of [
    ['question', '#qaForm', '#qaSuccess', fillQa, 'Ask Away'],
    ['rates', '#ratesForm', '#ratesSuccess', fillRates, 'Request Rate Info'],
]) {
    test(`${formName}: success posts to mailer.php, resets and thanks`, async () => {
        const page = await load();
        skew(page);
        const calls = spyMail(page);
        fillFn(page);
        submit(page, sel);
        await page.settle();
        assert.equal(calls.length, 1);
        assert.equal(calls[0].body.form, formName);
        assert.ok(shown(page)(successId));
        assert.equal(page.$(`${sel} .send-error`), null);
        assert.equal(page.$(`${sel} input[type=text]:not([name=website])`).value, '');
        const btn = page.$(`${sel} button[type=submit]`);
        assert.equal(btn.disabled, false);
        assert.equal(btn.textContent, label);
        page.close();
    });

    for (const [why, handler] of Object.entries(mailFailures)) {
        test(`a3: ${formName} with ${why} shows the error with the contact email, not success`, async () => {
            const page = await load();
            skew(page);
            spyMail(page, handler.length ? () => handler(page) : handler);
            fillFn(page);
            submit(page, sel);
            await page.settle();
            assert.equal(shown(page)(successId), false);
            const err = page.$(`${sel} .send-error`);
            assert.ok(err, 'error shown');
            assert.equal(err.textContent, 'Sorry, that did not go through. Please email hello@example.com directly.');
            assert.notEqual(page.$(`${sel} input[type=text]:not([name=website])`).value, '', 'what was typed is kept');
            const btn = page.$(`${sel} button[type=submit]`);
            assert.equal(btn.disabled, false);
            assert.equal(btn.textContent, label);
            page.close();
        });
    }

    test(`a3: ${formName} retry after a failure replaces the error with success`, async () => {
        const page = await load();
        skew(page);
        let ok = false;
        spyMail(page, () => ok ? reply(page, 200, { ok: true }) : reply(page, 500, {}));
        fillFn(page);
        submit(page, sel);
        await page.settle();
        submit(page, sel);
        await page.settle();
        assert.equal(page.$$(`${sel} .send-error`).length, 1, 'one error element, reused');
        ok = true;
        submit(page, sel);
        await page.settle();
        assert.equal(page.$(`${sel} .send-error`), null);
        assert.ok(shown(page)(successId));
        page.close();
    });

    test(`a3: ${formName} error without a contact email asks to try later`, async () => {
        const page = await load({ email: '' });
        skew(page);
        spyMail(page, () => reply(page, 500, {}));
        fillFn(page);
        submit(page, sel);
        await page.settle();
        assert.equal(page.$(`${sel} .send-error`).textContent, 'Sorry, that did not go through. Please try again later.');
        page.close();
    });

    test(`${formName}: a bot gets the thank-you but nothing is sent`, async () => {
        const page = await load();
        const calls = spyMail(page);   // no skew: too fast
        fillFn(page);
        submit(page, sel);
        await page.settle();
        assert.equal(calls.length, 0);
        assert.ok(shown(page)(successId));
        page.close();
    });

    test(`${formName}: an invalid form sends nothing`, async () => {
        const page = await load();
        skew(page);
        const calls = spyMail(page);
        submit(page, sel);
        await page.settle();
        assert.equal(calls.length, 0);
        assert.ok(page.$$(`${sel} .field-error`).length > 0);
        page.close();
    });
}

test('notify posts form, vars, honeypot value and elapsed ms', async () => {
    const page = await load();
    const calls = spyMail(page);
    await page.window.notify('question', { a: 1 });
    assert.equal(calls[0].url, 'mailer.php');
    assert.deepEqual({ ...calls[0].body, elapsed: typeof calls[0].body.elapsed }, { form: 'question', vars: { a: 1 }, website: '', elapsed: 'number' });
    page.$('input[name="website"][data-notify="rates"]').value = 'trap';
    await page.window.notify('rates', {});
    assert.equal(calls[1].body.website, 'trap');
    await page.window.notify('nosuchform', {});
    assert.equal(calls[2].body.website, '');
    page.close();
});

test('notify rejects on a non-ok response and resolves on ok', async () => {
    const page = await load();
    spyMail(page, () => reply(page, 200, { ok: true }));
    await page.window.notify('question', {});
    spyMail(page, () => reply(page, 500, { ok: true }));
    await assert.rejects(page.window.notify('question', {}), /mail failed/);
    page.close();
});

// ── Reference form ──────────────────────────────────────────────

function fillRef(page) {
    fill(page, '#r-name', 'Pat');
    fill(page, '#r-role', 'Client');
    fill(page, '#r-ref', 'Lovely work');
}

test('reference: saves a pending testimonial with the chosen stars, then resets the picker', async () => {
    const page = await load();
    skew(page);
    const calls = spyMail(page);
    click(page, page.$$('#refStars .star-pick')[2]);
    assert.equal(page.eval('refStarValue'), 3);
    fillRef(page);
    fill(page, '#r-email', 'pat@x.org');
    submit(page, '#refForm');
    await page.settle();
    const saved = Object.values(demoData(page, 'testimonials')).find(t => t.name === 'Pat');
    assert.deepEqual({ ...saved, createdAt: typeof saved.createdAt }, { name: 'Pat', role: 'Client', quote: 'Lovely work', stars: 3, approved: false, createdAt: 'number' });
    assert.ok(shown(page)('#refSuccess'));
    assert.equal(page.$('#r-name').value, '');
    assert.equal(page.eval('refStarValue'), 5);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.form, 'reference');
    assert.deepEqual(calls[0].body.vars, { name: 'Pat', email: 'pat@x.org' });
    page.close();
});

test('reference: without an email no mail is sent', async () => {
    const page = await load();
    skew(page);
    const calls = spyMail(page);
    fillRef(page);
    submit(page, '#refForm');
    await page.settle();
    assert.equal(calls.length, 0);
    assert.ok(shown(page)('#refSuccess'));
    page.close();
});

test('reference: invalid or bot submits save nothing', async () => {
    const page = await load();
    const before = Object.keys(demoData(page, 'testimonials')).length;
    submit(page, '#refForm');           // invalid
    fillRef(page);
    submit(page, '#refForm');           // too fast
    await page.settle();
    assert.equal(Object.keys(demoData(page, 'testimonials')).length, before);
    skew(page);
    fill(page, '#refForm .hp-field input', 'spam');
    submit(page, '#refForm');           // honeypot
    await page.settle();
    assert.equal(Object.keys(demoData(page, 'testimonials')).length, before);
    page.close();
});

test('star picker: hover previews, leaving restores the chosen value', async () => {
    const page = await load();
    const stars = page.$$('#refStars .star-pick');
    const lit = () => stars.map(s => s.style.color === 'var(--accent)');
    assert.deepEqual(lit(), [true, true, true, true, true]);
    click(page, stars[1]);
    assert.deepEqual(lit(), [true, true, false, false, false]);
    stars[3].dispatchEvent(new page.window.MouseEvent('mouseenter'));
    assert.deepEqual(lit(), [true, true, true, true, false]);
    stars[3].dispatchEvent(new page.window.MouseEvent('mouseleave'));
    assert.deepEqual(lit(), [true, true, false, false, false]);
    page.close();
});

test('reference: a failed testimonial write is not reported as success', async () => {
    const page = await load({}, { beforeApp: failWrites('testimonials') });
    skew(page);
    fillRef(page);
    submit(page, '#refForm');
    await page.settle();
    assert.equal(shown(page)('#refSuccess'), false);
    page.close();
});

// ── Zelle button ────────────────────────────────────────────────

test('zelle: click copies the handle and shows Copied!, then restores the label after 2 s', async () => {
    const page = await load({ zelleHandle: 'z@x.org' });
    const btn = page.$('#zelleBtn');
    const label = btn.innerHTML;
    assert.match(label, /Zelle/);
    click(page, btn);
    await page.settle();
    assert.deepEqual(page.window.navigator.clipboard.written, ['z@x.org']);
    assert.equal(btn.textContent, '✓ Copied!');
    await page.settle(2100);
    assert.equal(btn.innerHTML, label);
    page.close();
});

test('a4: two quick clicks leave the real label in place, not Copied!', async () => {
    const page = await load({ zelleHandle: 'z@x.org' });
    const btn = page.$('#zelleBtn');
    const label = btn.innerHTML;
    click(page, btn);
    await page.settle(300);
    click(page, btn);
    await page.settle(2300);
    assert.equal(btn.innerHTML, label);
    page.close();
});

test('a4: a second click restarts the 2 s timer (Copied! stays up 2 s after the last click)', async () => {
    const page = await load({ zelleHandle: 'z@x.org' });
    const btn = page.$('#zelleBtn');
    click(page, btn);
    await page.settle(1200);
    click(page, btn);
    await page.settle(1200);              // 2.4 s after the first click, 1.2 s after the second
    assert.equal(btn.textContent, '✓ Copied!');
    await page.settle(1100);
    assert.match(btn.textContent, /Zelle/);
    page.close();
});

test('a4: a rejected clipboard write shows the handle instead', async () => {
    const page = await load({ zelleHandle: 'z@x.org' });
    page.window.navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
    const btn = page.$('#zelleBtn');
    const label = btn.innerHTML;
    click(page, btn);
    await page.settle();
    assert.equal(btn.textContent, 'Zelle: z@x.org');
    await page.settle(2100);
    assert.equal(btn.innerHTML, label);
    page.close();
});

test('a4: a clipboard that throws synchronously shows the handle too', async () => {
    const page = await load({ zelleHandle: 'z@x.org' });
    page.window.navigator.clipboard.writeText = () => { throw new Error('no clipboard'); };
    click(page, page.$('#zelleBtn'));
    await page.settle();
    assert.equal(page.$('#zelleBtn').textContent, 'Zelle: z@x.org');
    page.close();
});

// ── Mobile nav ──────────────────────────────────────────────────

test('nav toggle opens the menu and a link click closes it', async () => {
    const page = await load();
    click(page, '#navToggle');
    assert.ok(page.$('#navLinks').classList.contains('open'));
    click(page, '#navLinks a');
    assert.ok(!page.$('#navLinks').classList.contains('open'));
    click(page, '#navToggle');
    click(page, '#navToggle');
    assert.ok(!page.$('#navLinks').classList.contains('open'));
    page.close();
});

// ── B7: JSON-LD ─────────────────────────────────────────────────

const ld = page => {
    const el = page.$('script#ldBusiness');
    return el ? { type: el.getAttribute('type'), text: el.textContent, data: JSON.parse(el.textContent) } : null;
};

test('B7: business: false (the demo) leaves the JSON-LD block out', async () => {
    const page = await load();
    assert.equal(ld(page), null);
    assert.deepEqual(page.errors, []);
    page.close();
});

test('B7: an old site-config with no business key still gets a LocalBusiness with the active services', async () => {
    const page = await load({ email: 'wren@example.com' }, { config: { business: null, heroImage: 'hero.jpg' } });
    const b = ld(page);
    const here = page.window.location.href.split(/[?#]/)[0];
    assert.equal(b.type, 'application/ld+json');
    assert.equal(b.data['@context'], 'https://schema.org');
    assert.equal(b.data['@type'], 'LocalBusiness');
    assert.equal(b.data.name, "Wren's Garden Care");
    assert.match(b.data.description, /^Garden upkeep/);
    assert.equal(b.data.email, 'wren@example.com');
    assert.equal(b.data.url, here);
    assert.equal(b.data.image, new URL('hero.jpg', here).href);
    assert.equal('telephone' in b.data, false);
    const offers = b.data.hasOfferCatalog.itemListElement;
    const shown = [...page.document.querySelectorAll('.service-name')].map(e => e.textContent);
    assert.ok(offers.length > 0);
    assert.deepEqual(offers.map(o => o.itemOffered.name), shown);
    assert.equal(offers[0].itemOffered['@type'], 'Service');
    assert.equal(page.document.querySelectorAll('script[type="application/ld+json"]').length, 1);
    assert.deepEqual(page.errors, []);
    page.close();
});

test('B7: business details are added; a bad type or url falls back; "<" cannot close the block', async () => {
    let page = await load({}, { config: { business: {
        type: 'HomeAndConstructionBusiness', url: 'https://wren.example/', areaServed: ' Portland, OR ',
        telephone: '+1-503-555-0100', address: '', priceRange: '$$',
    } } });
    const b = ld(page).data;
    assert.equal(b['@type'], 'HomeAndConstructionBusiness');
    assert.equal(b.url, 'https://wren.example/');
    assert.equal(b.areaServed, 'Portland, OR');
    assert.equal(b.telephone, '+1-503-555-0100');
    assert.equal(b.priceRange, '$$');
    assert.equal('address' in b, false, 'empty strings are left out');
    page.close();

    page = await load({ services: [
        { id: 'x', icon: '', name: '</script><img src=x>', desc: 'd', active: true },
        { id: 'y', name: 'Off', desc: '', active: false },
    ] }, { config: { business: { type: 'Local Business"', url: 'http://[bad' } } });
    const raw = ld(page);
    assert.equal(raw.data['@type'], 'LocalBusiness');
    assert.equal(raw.data.url, page.window.location.href.split(/[?#]/)[0]);
    assert.ok(!raw.text.includes('<'), raw.text);
    assert.deepEqual(raw.data.hasOfferCatalog.itemListElement.map(o => o.itemOffered.name), ['</script><img src=x>']);
    assert.equal(page.document.querySelector('img[src="x"]'), null);
    page.close();
});
