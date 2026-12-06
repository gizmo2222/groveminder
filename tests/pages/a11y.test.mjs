process.env.TZ = 'America/Chicago';
// B24: WCAG 2.2 AA across the five theme presets. The colour pairs the pages actually
// use are worked out from THEMES in site-core.js and the tokens in each page's CSS, so a
// preset or a rule that drops below 4.5:1 (3:1 for large text and control parts) fails
// here. Also: the login form a password manager can fill (3.3.8), and the optional
// accessibility statement link and template.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { loadPage, ROOT } from './harness.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const INDEX = read('index.html');
const ADMIN = read('admin.html');
const THEMES = Function('return ' + read('site-core.js').match(/const THEMES = (\{[\s\S]*?\n\});/)[1])();

// ── colour maths (WCAG 2.x relative luminance) ──
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, p) => a.map((v, i) => v * p + b[i] * (1 - p)); // p of a, the rest b
const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const WHITE = [255, 255, 255];
const TEXT = [0x2d, 0x2d, 0x2d];
const TEXT_LIGHT = [0x66, 0x66, 0x66];

// The CSS block for a selector (first match), and a page's root token.
function rule(css, selector) {
    const at = css.indexOf('\n        ' + selector + ' {');
    assert.ok(at >= 0, `rule ${selector}`);
    return css.slice(at, css.indexOf('}', at));
}
const token = (css, name) => hex(css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))[1]);

test('every preset keeps the text and control pairs the pages use at AA', () => {
    const fails = [];
    const check = (theme, what, fg, bg, need) => {
        const r = ratio(fg, bg);
        if (r < need) fails.push(`${theme}: ${what} ${r.toFixed(2)} < ${need}`);
    };
    for (const [key, t] of Object.entries(THEMES)) {
        const P = hex(t.primary), PL = hex(t.primaryLight), PD = hex(t.primaryDark);
        const A = hex(t.accent), AL = hex(t.accentLight), B = hex(t.bg);
        const heroEnd = mix(PL, P, 0.35);          // #hero light end: primary-light 35%
        const glass = mix(WHITE, P, 0.05);          // --glass card on #testimonials
        const line = mix(P, B, 0.10);               // admin --line
        check(key, 'accent-light on primary (hero, testimonials, admin header)', AL, P, 4.5);
        check(key, 'accent-light at the hero light end', AL, heroEnd, 4.5);
        check(key, 'accent-light on a glass card (testimonial author)', AL, glass, 4.5);
        check(key, 'white 82% at the hero light end (hero text)', mix(WHITE, heroEnd, 0.82), heroEnd, 4.5);
        check(key, 'on-dark-soft on primary (ref prompt)', mix(WHITE, P, 0.65), P, 4.5);
        check(key, 'idle star on a glass card (control part)', mix(WHITE, glass, 0.5), glass, 3);
        check(key, 'primary-dark on accent (admin available day, outline button hover)', PD, A, 4.5);
        check(key, 'primary-light on white (FAQ arrow, focus ring)', PL, WHITE, 4.5);
        check(key, 'primary-light on bg (focus ring)', PL, B, 4.5);
        check(key, 'accent-light focus ring on primary', AL, P, 3);
        check(key, 'primary on bg (titles)', P, B, 4.5);
        check(key, 'text-light on bg (hints)', TEXT_LIGHT, B, 4.5);
        check(key, 'admin prefix label on --line', mix(TEXT_LIGHT, TEXT, 0.6), line, 4.5);
    }
    for (const [page, css] of [['index', INDEX], ['admin', ADMIN]]) {
        const D = token(css, 'danger'), S = token(css, 'success');
        check(page, 'danger on white', D, WHITE, 4.5);
        check(page, 'danger on its 10% tint (badge, inline error)', D, mix(D, WHITE, 0.10), 4.5);
        check(page, 'white on danger (error toast)', WHITE, D, 4.5);
        check(page, 'success on white', S, WHITE, 4.5);
        check(page, 'success on its 12% tint (confirmed badge)', S, mix(S, WHITE, 0.12), 4.5);
        check(page, 'white on success (toast)', WHITE, S, 4.5);
        for (const [key, t] of Object.entries(THEMES)) {
            const glass = mix(WHITE, hex(t.primary), 0.05);
            check(`${page}/${key}`, 'danger 35% on a glass card (review form errors)', mix(D, WHITE, 0.35), glass, 4.5);
        }
    }
    assert.deepEqual(fails, []);
});

test('the rules use the colours the pair check assumes', () => {
    const uses = (css, selector, decl) => assert.ok(rule(css, selector).includes(decl), `${selector}: ${decl}`);
    uses(INDEX, '#hero', 'color-mix(in srgb, var(--primary-light) 35%, var(--primary)) 100%');
    uses(INDEX, '.hero-tagline', 'color: var(--accent-light);');
    uses(INDEX, '.hero-title span', 'color: var(--accent-light);');
    uses(INDEX, '.btn-outline', 'color: var(--accent-light);');
    uses(INDEX, '.section-label.on-dark', 'color: var(--accent-light);');
    uses(INDEX, '.testimonial-stars', 'color: var(--accent-light);');
    uses(INDEX, '.ref-prompt-text', 'color: var(--on-dark-soft);');
    uses(INDEX, '.star-pick', 'color: color-mix(in srgb, var(--white) 50%, transparent);');
    uses(INDEX, '.faq-question .arrow', 'color: var(--primary-light);');
    uses(INDEX, '.ref-form-wrap .field-error', 'var(--danger) 35%');
    uses(INDEX, '.ref-form-wrap .send-error', 'var(--danger) 35%');
    uses(INDEX, ':focus-visible', 'var(--primary-light)');
    uses(ADMIN, '.admin-logo', 'color: var(--accent-light);');
    uses(ADMIN, '.cal-day.available', 'color: var(--primary-dark);');
    uses(ADMIN, '.svc-delete', 'color: var(--text-light);');
    uses(ADMIN, '.field-prefix-label', 'color: color-mix(in srgb, var(--text-light) 60%, var(--text));');
    uses(ADMIN, ':focus-visible', 'var(--primary-light)');
    // Opacity on top of a colour halves the margin; these two stay at 0.8.
    uses(INDEX, '.label-hint', 'opacity: 0.8;');
    uses(INDEX, '.footer-copy', 'opacity: 0.8;');
    assert.match(INDEX, /prefers-reduced-motion: reduce[\s\S]*?\.hero-emoji, \.hero-image \{ animation: none; \}/);
});

test('small controls reach 24 px (2.5.8): nav links, the admin "View Site" link, prefixed number fields', () => {
    assert.match(rule(INDEX, '.nav-links a'), /display: inline-block;\s+padding: 0\.25rem 0;/);
    assert.match(rule(ADMIN, '.view-site-link'), /display: inline-block;\s+padding: 0\.35rem 0;/);
    assert.match(rule(ADMIN, '.field-prefix input'), /padding: 0\.6rem 0\.75rem;/);
});

test('the login form can be filled by a password manager and announces its error (3.3.8)', () => {
    const doc = new JSDOM(ADMIN).window.document;
    const email = doc.getElementById('login-email'), pass = doc.getElementById('login-password');
    assert.equal(email.getAttribute('autocomplete'), 'username');
    assert.equal(email.getAttribute('name'), 'username');
    assert.equal(email.type, 'email');
    assert.equal(pass.getAttribute('autocomplete'), 'current-password');
    assert.equal(pass.getAttribute('name'), 'password');
    assert.equal(doc.getElementById('loginError').getAttribute('role'), 'alert');
    for (const el of [email, pass]) {
        assert.equal(el.getAttribute('onpaste'), null);
        assert.equal(doc.querySelector(`label[for="${el.id}"]`) !== null, true);
    }
    assert.doesNotMatch(ADMIN, /addEventListener\(['"](paste|copy)['"]/);
});

async function a11yFooter(config) {
    const page = await loadPage('index.html', { now: '2026-03-15T10:00:00', config });
    const out = {
        shown: !page.$('#footerA11yWrap').hidden,
        href: page.$('#footerA11y').getAttribute('href'),
        text: page.$('#footerA11y').textContent,
        privacy: !page.$('#footerPrivacyWrap').hidden,
        errors: page.errors.map((e) => e.message),
    };
    page.close();
    return out;
}

test('accessibilityUrl: no key shows no link; a page name or https address shows it', async () => {
    const none = await a11yFooter({});
    assert.deepEqual(none.errors, []);
    assert.equal(none.shown, false);
    for (const url of ['accessibility.html', '/accessibility', 'https://example.com/a11y']) {
        const f = await a11yFooter({ accessibilityUrl: url });
        assert.equal(f.shown, true, url);
        assert.equal(f.href, url);
        assert.equal(f.text, 'Accessibility');
        assert.equal(f.privacy, false, 'privacy link stays independent');
    }
    const both = await a11yFooter({ accessibilityUrl: 'accessibility.html', privacyUrl: 'privacy.html', copy: { accessibilityLink: 'Barrierefreiheit' } });
    assert.equal(both.shown, true);
    assert.equal(both.privacy, true);
    assert.equal(both.text, 'Barrierefreiheit');
});

test('accessibilityUrl: anything else shows no link', async () => {
    for (const url of ['javascript:alert(1)', 'http://example.com/a', '../a.html', '//evil.example/a', 'data:text/html,x', '', 7]) {
        const f = await a11yFooter({ accessibilityUrl: url });
        assert.equal(f.shown, false, String(url));
        assert.equal(f.href, null, String(url));
    }
});

test('the accessibility statement template runs no script, loads nothing remote and has placeholders', () => {
    const doc = new JSDOM(read('theme-template/accessibility.html')).window.document;
    assert.equal(doc.querySelectorAll('script').length, 0);
    assert.equal(doc.querySelectorAll('link, img, iframe').length, 0);
    assert.match(doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content, /default-src 'none'/);
    const text = doc.body.textContent;
    for (const must of ['WCAG', '2.2', 'AA', '24 by 24', '4.5:1']) assert.ok(text.includes(must), must);
    assert.ok(doc.querySelectorAll('mark').length >= 4, 'placeholders are highlighted');
});
