<?php
// ─────────────────────────────────────────────────────────────────────────────
// ical-proxy.php — fetches an iCal feed for the admin's "Sync from Calendar"
// (browsers can't fetch most calendar feeds directly because of CORS).
// Admin only, POST with a JSON body {"url": "..."}, HTTPS only, never to a private or internal address (each redirect
// hop is checked too), at most 5 MB, and only returns content that is an iCal feed.
// ─────────────────────────────────────────────────────────────────────────────

require __DIR__ . '/hp-lib.php';

hp_require_admin();
hp_require_post();
// B50: a ceiling for a stolen admin token looping fetches of outside URLs. Shared with
// mailer.php's busy_feed imports, and fails closed. The button is pressed by hand.
if (!hp_rate_limit('ical', 60, 86400, false)) {
    http_response_code(429);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Too many calendar syncs today. Try again tomorrow.';
    exit;
}

function fail($code, $msg) {
    http_response_code($code);
    header('Content-Type: text/plain; charset=utf-8');
    echo $msg;
    exit;
}

$in  = hp_input();
$url = trim(is_string($in['url'] ?? null) ? $in['url'] : '');
if (!$url) fail(400, 'Missing url');

// gm_check_url() (called first by gm_fetch_following, before any lookup) refuses a URL that
// is not https:// with 400 'Please use an https:// calendar link.', so no second check here.
$result = gm_fetch_following($url);
if (!isset($result['body'])) fail($result['status'], $result['error']);
$body = $result['body'];
if (strpos($body, 'BEGIN:VCALENDAR') === false) fail(422, 'URL does not appear to be a valid iCal feed');

header('Content-Type: text/calendar; charset=utf-8');
header('Cache-Control: no-store');
echo $body;
