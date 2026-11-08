// Both pages load in demo mode without script errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage } from './harness.mjs';

test('index.html loads in demo mode and renders the calendar', async () => {
    const page = await loadPage('index.html', { now: '2026-03-15T10:00:00' });
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.equal(typeof page.window.renderCalendar, 'function');
    assert.ok(page.$('#calDays, .cal-grid, #calendar'), 'calendar container');
    page.close();
});

test('admin.html loads in demo mode and shows the panel', async () => {
    const page = await loadPage('admin.html', { now: '2026-03-15T10:00:00' });
    await page.settle(50);
    assert.deepEqual(page.errors.map(e => e.message), []);
    assert.equal(typeof page.window.parseIcal, 'function');
    page.close();
});
