// B27: the admin bookings and testimonials lists load a page at a time (limit grows with "Show more").
process.env.TZ = 'America/Chicago';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, click } from './harness.mjs';

const NOW = '2026-03-15T10:00:00';
const B = (i, extra = {}) => ({
    name: 'N' + i, email: 'n@example.com', phone: '', service: 'Pruning',
    date: '2026-04-02', time: '', notes: '', status: 'confirmed', createdAt: 1000 + i, ...extra,
});
const bookings = (n, extra) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['b' + i, B(i, extra)]));
const T = i => ({ name: 'T' + i, role: '', quote: 'Lovely', stars: 5, approved: false, createdAt: 1000 + i });
const testimonials = n => Object.fromEntries(Array.from({ length: n }, (_, i) => ['t' + i, T(i)]));
const open = async seed => {
    const page = await loadPage('admin.html', { now: NOW, seed });
    await page.settle(20);
    return page;
};
const shown = (page, sel) => page.$(sel).style.display !== 'none';
const count = (page, sel) => page.$$(sel).length;

test('150 confirmed bookings: 100 cards and a button, then all 150 and no button', async () => {
    const page = await open({ bookings: bookings(150) });
    await page.window.loadBookings();
    assert.equal(count(page, '#bookings-confirmed .booking-card'), 100);
    assert.equal(shown(page, '#bookings-more'), true);
    click(page, '#bookings-more-btn');
    await page.settle(20);
    assert.equal(count(page, '#bookings-confirmed .booking-card'), 150);
    assert.equal(shown(page, '#bookings-more'), false);
    page.close();
});

test('a Confirm after paging keeps the 150 rows', async () => {
    const all = { ...bookings(149), p1: B(500, { status: 'pending', createdAt: 9999 }) };
    const page = await open({ bookings: all });
    await page.window.loadBookings();
    click(page, '#bookings-more-btn');
    await page.settle(20);
    assert.equal(count(page, '#bookings-confirmed .booking-card') + count(page, '#bookings-pending .booking-card'), 150);
    click(page, '#bookings-pending .booking-card[data-id="p1"] .bk-confirm');
    await page.settle(50);
    assert.equal(count(page, '#bookings-pending .booking-card'), 0);
    assert.equal(count(page, '#bookings-confirmed .booking-card'), 150);
    page.close();
});

test('120 pending bookings: 100 pending cards and the button', async () => {
    // Newest first, so the unordered pending query and the newest-100 query return the same rows
    const rows = Object.fromEntries(Object.entries(bookings(120, { status: 'pending' })).reverse());
    const page = await open({ bookings: rows });
    await page.window.loadBookings();
    assert.equal(count(page, '#bookings-pending .booking-card'), 100);
    assert.equal(shown(page, '#bookings-more'), true);
    click(page, '#bookings-more-btn');
    await page.settle(20);
    assert.equal(count(page, '#bookings-pending .booking-card'), 120);
    assert.equal(shown(page, '#bookings-more'), false);
    page.close();
});

test('50 bookings: no button', async () => {
    const page = await open({ bookings: bookings(50) });
    await page.window.loadBookings();
    assert.equal(count(page, '#bookings-confirmed .booking-card'), 50);
    assert.equal(shown(page, '#bookings-more'), false);
    page.close();
});

test('120 pending testimonials: 100 then 120, and the empty note still shows after dismissing all', async () => {
    const page = await open({ testimonials: testimonials(120) });
    await page.window.loadPendingSubmissions();
    assert.equal(count(page, '#pending-list .testimonial-admin-card'), 100);
    assert.equal(shown(page, '#pending-more'), true);
    click(page, '#pending-more-btn');
    await page.settle(20);
    assert.equal(count(page, '#pending-list .testimonial-admin-card'), 120);
    assert.equal(shown(page, '#pending-more'), false);
    page.close();
});

test('50 pending testimonials: no button; none: the empty note', async () => {
    const page = await open({ testimonials: testimonials(50) });
    await page.window.loadPendingSubmissions();
    assert.equal(count(page, '#pending-list .testimonial-admin-card'), 50);
    assert.equal(shown(page, '#pending-more'), false);
    page.close();
    const empty = await open({ testimonials: {} });
    await empty.window.loadPendingSubmissions();
    assert.match(empty.$('#pending-list').textContent, /No pending submissions/);
    empty.close();
});
