process.env.TZ = 'America/Chicago';
// B17: the optional footer link to the privacy notice, and the notice template itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { loadPage, ROOT } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';

async function footer(config) {
    const page = await loadPage('index.html', { now: NOW, config });
    const wrap = page.$('#footerPrivacyWrap');
    const link = page.$('#footerPrivacy');
    const out = { shown: !wrap.hidden, href: link.getAttribute('href'), text: link.textContent, errors: page.errors.map(e => e.message) };
    page.close();
    return out;
}

test('no privacyUrl (an older site-config) shows no link', async () => {
    const f = await footer({});
    assert.deepEqual(f.errors, []);
    assert.equal(f.shown, false);
    assert.equal(f.href, null);
});

test('a page next to index.html or an https address shows the "Privacy" link', async () => {
    for (const url of ['privacy.html', '/privacy', 'privacy-notice.htm', 'https://example.com/privacy']) {
        const f = await footer({ privacyUrl: url });
        assert.equal(f.shown, true, url);
        assert.equal(f.href, url);
        assert.equal(f.text, 'Privacy');
    }
    const padded = await footer({ privacyUrl: '  privacy.html ' });
    assert.equal(padded.href, 'privacy.html');
});

test('anything else shows no link', async () => {
    for (const url of ['javascript:alert(1)', 'http://example.com/privacy', '../privacy.html', '//evil.example/p', 'data:text/html,x', 'https://x.co/a b', '', 42]) {
        const f = await footer({ privacyUrl: url });
        assert.equal(f.shown, false, String(url));
        assert.equal(f.href, null, String(url));
    }
});

test('the link text comes from copy.privacyLink', async () => {
    const f = await footer({ privacyUrl: 'privacy.html', copy: { privacyLink: 'Datenschutz' } });
    assert.equal(f.text, 'Datenschutz');
});

test('the template runs no script, loads nothing remote and covers what README → Privacy lists', () => {
    const html = fs.readFileSync(path.join(ROOT, 'theme-template', 'privacy.html'), 'utf8');
    const doc = new JSDOM(html).window.document;
    assert.equal(doc.querySelectorAll('script').length, 0);
    assert.equal(doc.querySelectorAll('link, img, iframe').length, 0);
    assert.match(doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content, /default-src 'none'/);
    const text = doc.body.textContent;
    for (const must of ['_GRECAPTCHA', 'firebase-heartbeat-database', 'Google Fonts', 'within one month', 'protected by reCAPTCHA']) {
        assert.ok(text.includes(must), must);
    }
    assert.ok(doc.querySelectorAll('mark').length > 5, 'placeholders are highlighted');
});
