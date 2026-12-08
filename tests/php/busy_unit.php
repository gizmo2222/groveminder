<?php
// Unit checks for the busy-calendar import (B30): the PHP port of the admin page's iCal
// parser (hp-lib.php gm_ical_busy_days) and the import, save and status helpers in
// mailer.php. Helpers are loaded by name (mailer.php runs a request when included); the
// fetch is a stub and the files live in a temporary folder, so nothing touches the network.
// Usage: php busy_unit.php <repo root>
$root = $argv[1] ?? dirname(__DIR__, 2);
$pass = 0; $fail = 0;

function t($name, $ok) {
    global $pass, $fail;
    if ($ok) { $pass++; echo "ok   $name\n"; } else { $fail++; echo "FAIL $name\n"; }
}

// Evaluates the named top-level functions and constants from a source file (as calendar_unit.php).
function load($file, $names) {
    $src = str_replace("\r\n", "\n", file_get_contents($file));
    foreach ($names as $n) {
        if (!preg_match('/^(function ' . preg_quote($n, '/') . '\(.*?^\})/ms', $src, $m)
            && !preg_match('/^(const ' . preg_quote($n, '/') . '\s*=[^;]*;)/m', $src, $m)) { echo "FAIL could not find $n in $file\n"; exit(1); }
        eval($m[1]);
    }
}

load("$root/hp-lib.php", ['gm_ip_is_public', 'gm_resolve_host', 'GM_ICAL_MAX_BYTES', 'GM_ICAL_MAX_REDIRECTS', 'gm_check_url',
    'gm_redirect_target', 'gm_fetch_following', 'GM_BUSY_MAX_EVENT_DAYS', 'GM_BUSY_MAX_OCCURRENCES', 'gm_iso_add', 'gm_iso_diff',
    'gm_iso_wd', 'gm_iso_ymd', 'gm_days_in_month', 'gm_ical_dt', 'gm_ical_event_days', 'gm_ical_add_span', 'gm_ical_exdates',
    'gm_rrule_parse', 'gm_rrule_expand', 'gm_rrule_periods_before', 'gm_rrule_period', 'gm_rrule_month_days', 'gm_ical_busy_days']);
load("$root/mailer.php", ['gm_now', 'gm_valid_date', 'gm_read_json', 'gm_write_json', 'gm_busy_upcoming', 'gm_busy_host',
    'gm_busy_summary', 'gm_busy_fetch', 'gm_busy_refresh', 'gm_busy_import', 'gm_busy_save', 'gm_cron_status',
    'gm_sms_settings', 'gm_sms_secrets_file']);
function hp_site_config() { return ['timezone' => 'America/Chicago']; }
function gm_reminder_paths() { return null; }

const TODAY = '2026-11-07';
const ZONE  = 'America/Chicago';
function cal($events) { return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" . implode('', $events) . "END:VCALENDAR\r\n"; }
function ev(...$lines) { return "BEGIN:VEVENT\r\n" . implode("\r\n", $lines) . "\r\nEND:VEVENT\r\n"; }
function busy($events, $today = TODAY) { return gm_ical_busy_days(cal($events), $today, ZONE); }
function days($events, $today = TODAY) { return busy($events, $today)['dates']; }

// ── The parser ────────────────────────────────────────────────────────────────
t('all-day: DTEND is exclusive', days([ev('DTSTART;VALUE=DATE:20261110', 'DTEND;VALUE=DATE:20261112')]) === ['2026-11-10', '2026-11-11']);
t('all-day: no DTEND is one day', days([ev('DTSTART;VALUE=DATE:20261110')]) === ['2026-11-10']);
t('timed: ending at midnight does not take the next day', days([ev('DTSTART:20261110T180000', 'DTEND:20261111T000000')]) === ['2026-11-10']);
t('timed: past midnight covers its last day', days([ev('DTSTART:20261110T220000', 'DTEND:20261111T010000')]) === ['2026-11-10', '2026-11-11']);
// 03:00Z on Nov 11 is 21:00 on Nov 10 in Chicago
t('UTC: a trailing Z is read in the site zone', days([ev('DTSTART:20261111T030000Z', 'DTEND:20261111T040000Z')]) === ['2026-11-10']);
t('UTC: the same feed in UTC stays on the 11th', gm_ical_busy_days(cal([ev('DTSTART:20261111T030000Z', 'DTEND:20261111T040000Z')]), TODAY, 'UTC')['dates'] === ['2026-11-11']);
t('TZID and floating times are read as written', days([ev('DTSTART;TZID=Europe/Paris:20261112T003000', 'DTEND;TZID=Europe/Paris:20261112T013000')]) === ['2026-11-12']);
t('folded lines are unfolded', days(["BEGIN:VEVENT\r\nDTSTART;VALUE=\r\n DATE:20261113\r\nEND:VEVENT\r\n"]) === ['2026-11-13']);
t('LF-only feeds are read', gm_ical_busy_days("BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20261114\nEND:VEVENT\nEND:VCALENDAR\n", TODAY, ZONE)['dates'] === ['2026-11-14']);
t('past days are left out', days([ev('DTSTART;VALUE=DATE:20261101'), ev('DTSTART;VALUE=DATE:20261105', 'DTEND;VALUE=DATE:20261109')]) === ['2026-11-07', '2026-11-08']);
t('TRANSP:TRANSPARENT (show as free) blocks nothing', days([ev('DTSTART;VALUE=DATE:20261110', 'TRANSP:TRANSPARENT'), ev('DTSTART;VALUE=DATE:20261111', 'TRANSP:OPAQUE')]) === ['2026-11-11']);
t('STATUS:CANCELLED blocks nothing', days([ev('DTSTART;VALUE=DATE:20261110', 'STATUS:CANCELLED'), ev('DTSTART;VALUE=DATE:20261111', 'STATUS:CONFIRMED')]) === ['2026-11-11']);
t('a later component\'s STATUS does not cancel the event', days([ev('DTSTART;VALUE=DATE:20261110') . "BEGIN:VTODO\r\nSTATUS:CANCELLED\r\nEND:VTODO\r\n"]) === ['2026-11-10']);
t('no DTSTART or a bad date is skipped', days([ev('SUMMARY:x'), ev('DTSTART;VALUE=DATE:20261340'), ev('DTSTART:20261115T250000')]) === []);
$span = days([ev('DTSTART;VALUE=DATE:20261101', 'DTEND;VALUE=DATE:21001101')]);
t('cap: one event blocks at most 366 days, from today', count($span) === 366 && $span[0] === TODAY && end($span) === '2027-11-07');

// RRULE, the B28 cases of tests/pages/admin-calendar.test.mjs
$r = busy([ev('DTSTART;VALUE=DATE:20271210', 'RRULE:FREQ=HOURLY'), ev('DTSTART;VALUE=DATE:20271211', 'RRULE;X=1:FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1'),
    ev('DTSTART;VALUE=DATE:20271212', 'RRULE:FREQ=WEEKLY;BYDAY=1MO'), ev('DTSTART;VALUE=DATE:20271213', 'RRULE:FREQ=DAILY;INTERVAL=0'),
    ev('DTSTART;VALUE=DATE:20271214', 'RRULE:garbage'), ev('DTSTART;VALUE=DATE:20271220')]);
t('RRULE: a rule it cannot read keeps its first date', $r['dates'] === ['2027-12-10', '2027-12-11', '2027-12-12', '2027-12-13', '2027-12-14', '2027-12-20']);
t('  ...and is counted as notExpanded', $r['notExpanded'] === 5);
t('RRULE: weekly BYDAY, INTERVAL=2, UNTIL', days([ev('DTSTART;VALUE=DATE:20260105', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU;UNTIL=20261210')])
    === ['2026-11-09', '2026-11-11', '2026-11-23', '2026-11-25', '2026-12-07', '2026-12-09']);
t('RRULE: COUNT counts from DTSTART', days([ev('DTSTART;VALUE=DATE:20261101', 'RRULE:FREQ=DAILY;COUNT=10')]) === ['2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10']);
t('RRULE: UNTIL is inclusive', days([ev('DTSTART;VALUE=DATE:20261110', 'RRULE:FREQ=DAILY;UNTIL=20261113')]) === ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']);
t('RRULE: a UTC UNTIL is read on the local date', days([ev('DTSTART:20261110T090000', 'RRULE:FREQ=DAILY;UNTIL=20261113T030000Z')]) === ['2026-11-10', '2026-11-11', '2026-11-12']);
t('RRULE: monthly 2TU', days([ev('DTSTART;VALUE=DATE:20261110', 'RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=3')]) === ['2026-11-10', '2026-12-08', '2027-01-12']);
t('RRULE: monthly -1FR', days([ev('DTSTART;VALUE=DATE:20261127', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3')]) === ['2026-11-27', '2026-12-25', '2027-01-29']);
t('RRULE: monthly every Tuesday', days([ev('DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=MONTHLY;BYDAY=TU;COUNT=6')])
    === ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29', '2027-01-05']);
t('RRULE: monthly on the 31st skips short months', days([ev('DTSTART;VALUE=DATE:20261231', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=31;COUNT=4')])
    === ['2026-12-31', '2027-01-31', '2027-03-31', '2027-05-31']);
t('RRULE: a skipped month does not count towards COUNT', days([ev('DTSTART;VALUE=DATE:20261031', 'RRULE:FREQ=MONTHLY;COUNT=4')]) === ['2026-12-31', '2027-01-31', '2027-03-31']);
t('RRULE: BYMONTHDAY=-1 is the last day', days([ev('DTSTART;VALUE=DATE:20261130', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3')]) === ['2026-11-30', '2026-12-31', '2027-01-31']);
t('RRULE: yearly', days([ev('DTSTART;VALUE=DATE:20250315', 'RRULE:FREQ=YEARLY')]) === ['2027-03-15']);
t('RRULE: yearly BYMONTH', days([ev('DTSTART;VALUE=DATE:20260105', 'RRULE:FREQ=YEARLY;BYMONTH=1,6')]) === ['2027-01-05', '2027-06-05']);
t('RRULE: Feb 29 is skipped in other years', days([ev('DTSTART;VALUE=DATE:20240229', 'RRULE:FREQ=YEARLY')]) === []);
t('RRULE: EXDATE lines remove occurrences', days([ev('DTSTART;TZID=America/Chicago:20261110T090000', 'DTEND;TZID=America/Chicago:20261110T100000',
    'RRULE:FREQ=DAILY;COUNT=5', 'EXDATE;VALUE=DATE:20261111,20261113', 'EXDATE;TZID=America/Chicago:20261114T090000')]) === ['2026-11-10', '2026-11-12']);
t('RRULE: each occurrence spans the days of the first', days([ev('DTSTART;VALUE=DATE:20261113', 'DTEND;VALUE=DATE:20261115', 'RRULE:FREQ=WEEKLY;COUNT=2')])
    === ['2026-11-13', '2026-11-14', '2026-11-20', '2026-11-21']);
t('RRULE: one still running today counts from today', days([ev('DTSTART;VALUE=DATE:20261106', 'DTEND;VALUE=DATE:20261108', 'RRULE:FREQ=WEEKLY;COUNT=2')])
    === ['2026-11-07', '2026-11-13', '2026-11-14']);
$d = days([ev('DTSTART;VALUE=DATE:20260101', 'RRULE:FREQ=DAILY')]);
t('RRULE: an unbounded rule stops 366 days from today', count($d) === 366 && $d[0] === TODAY && end($d) === '2027-11-07');
$rule = gm_rrule_parse('FREQ=DAILY', new DateTimeZone(ZONE));
t('RRULE: at most 500 occurrences per event', count(gm_rrule_expand('2026-01-01', $rule, [], '2026-01-01', '2030-01-01')) === 500);

// ── Import, save and status (mailer.php) ──────────────────────────────────────
$dir = sys_get_temp_dir() . '/gm-busy-' . getmypid() . '-' . mt_rand();
mkdir($dir);
$P = ['queue' => "$dir/q.json", 'lock' => "$dir/q.lock", 'beat' => "$dir/beat.json", 'busy' => "$dir/busy.json"];
$at = function ($s) { return new DateTimeImmutable($s, new DateTimeZone(ZONE)); };
$feed = cal([ev('DTSTART;VALUE=DATE:20261110'), ev('DTSTART;VALUE=DATE:20261120', 'TRANSP:TRANSPARENT')]);
$mode = 'ok';
$fetch = function ($url, $check) use (&$mode, &$feed) {
    if ($mode === 'down') return ['code' => 0, 'body' => '', 'location' => '', 'toobig' => false, 'error' => 'Connection timed out'];
    if ($mode === 'html') return ['code' => 200, 'body' => '<html>login</html>', 'location' => '', 'toobig' => false, 'error' => ''];
    return ['code' => 200, 'body' => $feed, 'location' => '', 'toobig' => false, 'error' => ''];
};
$URL = 'https://93.184.216.34/private/basic-secret-token.ics';

t('import: no busy file, nothing to do', gm_busy_import($at('2026-11-07 10:00'), $P, $fetch) === null);
[$code, $reply] = gm_busy_save('http://93.184.216.34/a.ics', $at('2026-11-07 10:00'), $P, $fetch);
t('save: http:// is refused', $code === 400 && !$reply['ok'] && !is_file($P['busy']));
[$code, $reply] = gm_busy_save('https://127.0.0.1/a.ics', $at('2026-11-07 10:00'), $P, $fetch);
t('save: a private address is refused', $code === 400 && strpos($reply['error'], 'private or internal') !== false && !is_file($P['busy']));
[$code, $reply] = gm_busy_save('https://93.184.216.34/' . str_repeat('a', 2000), $at('2026-11-07 10:00'), $P, $fetch);
t('save: a link over 2000 characters is refused', $code === 400 && !is_file($P['busy']));
[$code, $reply] = gm_busy_save($URL, $at('2026-11-07 10:00'), $P, $fetch);
t('save: a good feed is saved and imported at once', $code === 200 && $reply['ok'] && $reply['count'] === 1 && $reply['error'] === '');
t('  ...the reply names the host', $reply['host'] === '93.184.216.34');
t('  ...but never the address', strpos(json_encode($reply), 'secret-token') === false);
$s = gm_read_json($P['busy']);
t('  ...the file keeps the address and the dates', $s['url'] === $URL && $s['dates'] === ['2026-11-10'] && is_int($s['savedAt']));

$mode = 'down';
$b = gm_busy_import($at('2026-11-08 10:00'), $P, $fetch);
t('import: a failed fetch keeps the last good dates', gm_read_json($P['busy'])['dates'] === ['2026-11-10'] && $b['count'] === 1);
t('  ...and records the error', strpos($b['error'], 'Connection timed out') !== false);
$mode = 'html';
$b = gm_busy_import($at('2026-11-08 11:00'), $P, $fetch);
t('import: a body without BEGIN:VCALENDAR keeps them too', $b['count'] === 1 && strpos($b['error'], 'calendar feed') !== false);
$b = gm_busy_import($at('2026-11-11 10:00'), $P, $fetch);
t('import: on failure the past days are purged', gm_read_json($P['busy'])['dates'] === [] && $b['count'] === 0);
$mode = 'ok';
$feed = cal([ev('DTSTART;VALUE=DATE:20261112'), ev('DTSTART;VALUE=DATE:20261113', 'RRULE:FREQ=HOURLY')]);
$b = gm_busy_import($at('2026-11-11 12:00'), $P, $fetch);
t('import: a good feed replaces the dates and clears the error', gm_read_json($P['busy'])['dates'] === ['2026-11-12', '2026-11-13'] && $b['error'] === '');
t('  ...records when, and the rules it could not read', $b['importedAt'] === $at('2026-11-11 12:00')->getTimestamp() && gm_read_json($P['busy'])['notExpanded'] === 1);
t('  ...and the summary never has the address', strpos(json_encode($b), 'secret-token') === false && $b['set'] === true);
t('upcoming: past and malformed dates are dropped', gm_busy_upcoming(['2026-11-06', '2026-11-07', 'x', '2026-02-30', '2026-11-09'], TODAY) === ['2026-11-07', '2026-11-09']);
$st = gm_cron_status($P);
t('status: busy comes from the busy file', $st['busy']['set'] === true && $st['busy']['host'] === '93.184.216.34');
t('  ...without the address', strpos(json_encode($st), 'secret-token') === false);
putenv('GM_BUSY_FEED_FILE=' . "$dir/feed.ics");
file_put_contents("$dir/feed.ics", cal([ev('DTSTART;VALUE=DATE:20261115')]));
$mode = 'down';
$b = gm_busy_import($at('2026-11-11 13:00'), $P, $fetch);
t('GM_BUSY_FEED_FILE stands in for the fetch on the command line', gm_read_json($P['busy'])['dates'] === ['2026-11-15'] && $b['error'] === '');
putenv('GM_BUSY_FEED_FILE');
[$code, $reply] = gm_busy_save('', $at('2026-11-11 14:00'), $P, $fetch);
t('save: an empty address removes the feed', $code === 200 && $reply['ok'] && !is_file($P['busy']));
t('  ...so the status says not set', gm_cron_status($P)['busy']['set'] === false && gm_cron_status($P)['busy']['count'] === 0);
t('  ...and the timer has nothing to do', gm_busy_import($at('2026-11-11 15:00'), $P, $fetch) === null);
t('save: no data folder is an error, not a crash', gm_busy_save($URL, $at('2026-11-11 14:00'), null, $fetch)[0] === 500);

array_map('unlink', glob("$dir/*"));
rmdir($dir);
echo "pass $pass fail $fail\n";
exit($fail ? 1 : 0);
