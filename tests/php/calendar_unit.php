<?php
// Unit checks for the calendar security fixes. Nothing here touches the network:
// it loads the helper functions out of hp-lib.php and cal-push.php (cal-push.php cannot
// be included, since it runs a request when loaded) and calls them directly.
// Usage: php calendar_unit.php <repo root>
$root = $argv[1] ?? dirname(__DIR__, 2);
$pass = 0; $fail = 0;

function t($name, $ok) {
    global $pass, $fail;
    if ($ok) { $pass++; echo "ok   $name\n"; } else { $fail++; echo "FAIL $name\n"; }
}

// Evaluates the named top-level functions and constants from a source file.
function load($file, $names, $rename = []) {
    $src = str_replace("\r\n", "\n", file_get_contents($file));
    foreach ($names as $n) {
        if (!preg_match('/^(function ' . preg_quote($n, '/') . '\(.*?^\})/ms', $src, $m)
            && !preg_match('/^(const ' . preg_quote($n, '/') . '\s*=[^;]*;)/m', $src, $m)) { echo "FAIL could not find $n in $file\n"; exit(1); }
        eval(isset($rename[$n]) ? str_replace("function $n(", "function {$rename[$n]}(", $m[1]) : $m[1]);
    }
}

load("$root/hp-lib.php", ['GM_ICAL_MAX_BYTES', 'GM_ICAL_MAX_REDIRECTS', 'gm_check_url',
    'gm_redirect_target', 'gm_make_writer', 'gm_fetch_following']);
load("$root/cal-push.php", ['CALDAV_MAX_BYTES', 'CALDAV_MAX_REDIRECTS', 'caldavRegistrableDomain', 'caldavHostAllowed', 'absoluteUrl', 'loadCalendarSecrets', 'applyCalendarSecrets',
    'icalText', 'icalFold', 'bookingEnd', 'repeatRule', 'bookingSpan', 'makeIcal', 'withSiteZone', 'googleEventBody', 'b64url', 'getGoogleToken', 'xpathFor', 'xpathQuery', 'caldavStepError', 'discoverCaldav', 'discoverCaldavSteps',
    'pushCaldav', 'pushGoogle']);
load("$root/hp-lib.php", ['gm_day_parts', 'gm_ip_is_public', 'gm_resolve_host', 'hp_one_line', 'hp_multi_line', 'hp_fs_value', 'hp_fs_fields', 'hp_curl', 'hp_http']);
function hp_mail_from() { return 'noreply@example.test'; }   // makeIcal reads it; the real one lives in hp-lib.php

// ── L2: address checks ─────────────────────────────────────────────────────────
foreach (['127.0.0.1', '127.8.8.8', '10.0.0.5', '172.16.4.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '0.1.2.3', '100.64.0.1',
          '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', '::ffff:127.0.0.1', '::ffff:10.1.1.1', '64:ff9b::7f00:1', '2002:7f00:1::1',
          '192.0.0.1', '192.0.2.7', '198.18.0.1', '198.19.255.254', '198.51.100.9', '203.0.113.200', '192.88.99.1',
          '64:ff9b:1::1', '100::1', '2001::1', '2001:1::1', '2001:db8::5', '3fff::1', '3fff:fff::1'] as $ip) {
    t("refuses $ip", !gm_ip_is_public($ip));
}
foreach (['93.184.216.34', '8.8.8.8', '2606:4700:4700::1111', '::ffff:8.8.8.8', '198.17.255.1', '198.20.0.1', '192.0.1.1', '192.0.3.1', '2001:200::1', '2001:4860:4860::8888', '3fff:1000::1', '100:0:0:1::1'] as $ip) {
    t("allows $ip", gm_ip_is_public($ip));
}
t('refuses a name that resolves to loopback (localhost)', !gm_check_url('https://localhost/a.ics')['ok']);
t('refuses an https loopback URL', !gm_check_url('https://127.0.0.1:9/')['ok']);
t('refuses a bracketed IPv6 loopback URL', !gm_check_url('https://[::1]/')['ok']);
t('refuses the cloud metadata address', !gm_check_url('https://169.254.169.254/latest/')['ok']);
t('refuses http://', !gm_check_url('http://93.184.216.34/')['ok']);
t('refuses a login in the URL', !gm_check_url('https://user:pw@93.184.216.34/')['ok']);
t('allows a public literal address', gm_check_url('https://93.184.216.34/a.ics')['ok']);
// B45 (php-6): ical-proxy.php leaves the https check to gm_check_url, so its answer must be the friendly one
foreach (['http://93.184.216.34/a.ics', 'not a url', 'https:/93.184.216.34/', 'file:///etc/passwd', 'ftp://93.184.216.34/'] as $u) {
    $c = gm_check_url($u);
    t("B45: gm_check_url answers '$u' with 400 and the https wording", $c['ok'] === false && $c['status'] === 400 && $c['error'] === 'Please use an https:// calendar link.');
}

// ── L2: redirect hops ──────────────────────────────────────────────────────────
t('redirect: relative path',        gm_redirect_target('https://93.184.216.34/a/b.ics', 'c.ics') === 'https://93.184.216.34/a/c.ics');
t('redirect: absolute path',        gm_redirect_target('https://93.184.216.34:8443/a/b.ics', '/z.ics') === 'https://93.184.216.34:8443/z.ics');
t('redirect: protocol-relative',    gm_redirect_target('https://93.184.216.34/', '//8.8.8.8/x') === 'https://8.8.8.8/x');
t('redirect: http target dropped',  gm_redirect_target('https://93.184.216.34/', 'http://8.8.8.8/') === null);
t('redirect: file target dropped',  gm_redirect_target('https://93.184.216.34/', 'file:///etc/passwd') === null);

$log = [];
$fake = function ($map) use (&$log) {
    return function ($url, $check) use ($map, &$log) {
        $log[] = $url;
        return $map[$url] ?? ['code' => 404, 'body' => '', 'location' => '', 'toobig' => false];
    };
};
$ok   = ['code' => 200, 'body' => "BEGIN:VCALENDAR\nEND:VCALENDAR", 'location' => '', 'toobig' => false];
$redir = function ($to, $code = 302) { return ['code' => $code, 'body' => '', 'location' => $to, 'toobig' => false]; };

$log = [];
$r = gm_fetch_following('https://93.184.216.34/a', $fake(['https://93.184.216.34/a' => $redir('https://127.0.0.1/secret')]));
t('redirect to loopback is refused', isset($r['error']) && $r['status'] === 400);
t('redirect to loopback is never requested', $log === ['https://93.184.216.34/a']);

$log = [];
$r = gm_fetch_following('https://93.184.216.34/a', $fake(['https://93.184.216.34/a' => $redir('https://[::1]/'), ]));
t('redirect to IPv6 loopback is refused', isset($r['error']) && $log === ['https://93.184.216.34/a']);

$log = [];
$r = gm_fetch_following('https://93.184.216.34/a', $fake(['https://93.184.216.34/a' => $redir('http://8.8.8.8/')]));
t('redirect to http is refused', isset($r['error']) && count($log) === 1);

$r = gm_fetch_following('https://93.184.216.34/a', $fake(['https://93.184.216.34/a' => $redir('/b'), 'https://93.184.216.34/b' => $ok]));
t('a public redirect is followed', ($r['body'] ?? '') === $ok['body']);

$chain = ['https://93.184.216.34/1' => $redir('/2'), 'https://93.184.216.34/2' => $redir('/3'), 'https://93.184.216.34/3' => $redir('/4'),
          'https://93.184.216.34/4' => $ok, 'https://93.184.216.34/5' => $redir('/6')];
$log = [];
$r = gm_fetch_following('https://93.184.216.34/1', $fake($chain));
t('three redirects are allowed', ($r['body'] ?? '') === $ok['body'] && count($log) === 4);
$chain['https://93.184.216.34/4'] = $redir('/5');
$log = [];
$r = gm_fetch_following('https://93.184.216.34/1', $fake($chain));
t('a fourth redirect is refused', isset($r['error']) && count($log) === 4);

// ── L3: size cap ───────────────────────────────────────────────────────────────
$w = gm_make_writer(10, $st);
t('writer accepts a small chunk', $w(null, 'abcde') === 5 && $st['body'] === 'abcde');
t('writer accepts up to the limit', $w(null, 'fghij') === 5 && !$st['toobig']);
t('writer aborts past the limit', $w(null, 'k') === 0 && $st['toobig'] && $st['body'] === '');
$r = gm_fetch_following('https://93.184.216.34/a', function ($u, $c) { return ['code' => 200, 'body' => '', 'location' => '', 'toobig' => true]; });
t('an oversize body answers 502 with a message', ($r['status'] ?? 0) === 502 && strpos($r['error'], '5 MB') !== false);
t('the cap is 5 MB', GM_ICAL_MAX_BYTES === 5 * 1024 * 1024);

// ── L4: CalDAV hosts ───────────────────────────────────────────────────────────
$base = 'https://caldav.icloud.com/';
$allowed = ['/123/principal/', 'https://caldav.icloud.com/123/', 'https://p42-caldav.icloud.com/123/calendars/', 'https://P42-CalDAV.iCloud.com./x', 'rel/path/', '//p07-caldav.icloud.com/x'];
foreach ($allowed as $h) {
    try { $u = absoluteUrl($h, $base); t("allows $h", strpos($u, 'https://') === 0); }
    catch (RuntimeException $e) { t("allows $h", false); }
}
$refused = ['https://evil.example/x', 'https://icloud.com.evil.example/x', 'https://evilicloud.com/x', 'https://icloud.com/x', 'http://p42-caldav.icloud.com/x',
            'https://caldav.icloud.com@evil.example/x', 'https://user@caldav.icloud.com/x', '//evil.example/x', 'ftp://caldav.icloud.com/x', "https://caldav.icloud.com/x\r\nHost: evil"];
foreach ($refused as $h) {
    try { absoluteUrl($h, $base); t('refuses ' . json_encode($h), false); }
    catch (RuntimeException $e) { t('refuses ' . json_encode($h), true); }
}
t('registrable domain is the last two labels', caldavRegistrableDomain('p42-caldav.icloud.com') === 'icloud.com');
t('an IP host only matches itself', caldavHostAllowed('203.0.113.5', '203.0.113.5') && !caldavHostAllowed('203.0.113.6', '203.0.113.5'));
t('a same-domain sibling is allowed', caldavHostAllowed('dav.example.org', 'cal.example.org'));
t('the bare suffix itself (no label before the dot) is not a sibling', !caldavHostAllowed('.example.org', 'cal.example.org'));
t('a different domain is refused', !caldavHostAllowed('cal.example.org.evil.test', 'cal.example.org'));

// ── L12: server secrets file ───────────────────────────────────────────────────
$dir = sys_get_temp_dir() . '/gm-unit-' . bin2hex(random_bytes(4)); mkdir($dir);
t('no file means null', loadCalendarSecrets("$dir/calendar.php") === null);
file_put_contents("$dir/calendar.php", "<?php return ['caldavUser' => 'srv', 'caldavPass' => 'srvpw', 'googleJson' => ['private_key' => 'k']];");
$s = loadCalendarSecrets("$dir/calendar.php");
t('the file is read', is_array($s) && $s['caldavUser'] === 'srv');
$cal = applyCalendarSecrets(['caldavUser' => 'attacker', 'caldavPass' => 'x', 'googleJson' => '{}', 'caldavUrl' => 'https://p1-caldav.icloud.com/', 'email' => 'a@b.test'], $s);
t('the file wins over request credentials', $cal['caldavUser'] === 'srv' && $cal['caldavPass'] === 'srvpw');
t('an array googleJson becomes JSON', json_decode($cal['googleJson'], true) === ['private_key' => 'k']);
t('other request fields are kept', $cal['caldavUrl'] === 'https://p1-caldav.icloud.com/' && $cal['email'] === 'a@b.test');
$cal = applyCalendarSecrets(['caldavUser' => 'attacker', 'caldavPass' => 'x'], ['caldavUser' => 'only-user']);
t('a credential missing from the file is not taken from the request', $cal['caldavUser'] === 'only-user' && !isset($cal['caldavPass']));
file_put_contents("$dir/calendar.php", '<?php return "nope";');
t('a file that does not return an array is an error', isset(loadCalendarSecrets("$dir/calendar.php")['error']));
file_put_contents("$dir/calendar.php", '<?php throw new Exception("boom");');
t('a file that throws is an error', isset(loadCalendarSecrets("$dir/calendar.php")['error']));
unlink("$dir/calendar.php"); rmdir($dir);

// ── e4: a booking at 23:00 or later ends after it starts (the next day) ─────────
$ics = makeIcal(['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'time' => '23:30']);
t('e4: a 23:30 booking starts at 23:30', strpos($ics, "DTSTART:20261107T233000\r\n") !== false);
t('e4: ...and ends at 01:30 the next day', strpos($ics, "DTEND:20261108T013000\r\n") !== false);
t('e4: a 22:30 booking on Dec 31 ends at 00:30 on Jan 1', strpos(makeIcal(['name' => 'A', 'service' => 'S', 'date' => '2026-12-31', 'time' => '22:30']), "DTEND:20270101T003000\r\n") !== false);
t('e4: a 10:15 booking ends at 12:15 the same day', strpos(makeIcal(['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'time' => '10:15']), "DTEND:20261107T121500\r\n") !== false);

// ── e1: Google events use the booking's time zone ──────────────────────────────
$bk = ['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'time' => '14:00'];
$ev = googleEventBody($bk + ['timezone' => 'America/Denver']);
t('e1: a valid time zone is used for start and end', $ev['start']['timeZone'] === 'America/Denver' && $ev['end']['timeZone'] === 'America/Denver');
t('e1: ...with the local clock time', $ev['start']['dateTime'] === '2026-11-07T14:00:00' && $ev['end']['dateTime'] === '2026-11-07T16:00:00');
t('e1: an invalid time zone falls back to America/New_York', googleEventBody($bk + ['timezone' => 'Mars/Olympus'])['start']['timeZone'] === 'America/New_York');
t('e1: a non-string time zone falls back too', googleEventBody($bk + ['timezone' => ['x']])['start']['timeZone'] === 'America/New_York');
t('e1: a missing time zone falls back too', googleEventBody($bk)['end']['timeZone'] === 'America/New_York');
t('e4: a Google event at 23:30 ends the next day', googleEventBody(['time' => '23:30', 'timezone' => 'UTC'] + $bk)['end']['dateTime'] === '2026-11-08T01:30:00');
// ── B19: SITE_CONFIG.timezone writes timed .ics events in UTC ──────────────────
$zb = ['name' => 'A', 'service' => 'S'];
$ics = makeIcal($zb + ['date' => '2026-11-07', 'time' => '14:00'], 'America/Chicago');
t('B19: a Chicago 14:00 in November (CST) starts at 20:00 UTC', strpos($ics, "DTSTART:20261107T200000Z\r\n") !== false);
t('B19: ...and ends two hours later, 22:00 UTC', strpos($ics, "DTEND:20261107T220000Z\r\n") !== false);
t('B19: a Chicago 14:00 in July (CDT) starts at 19:00 UTC', strpos(makeIcal($zb + ['date' => '2027-07-01', 'time' => '14:00'], 'America/Chicago'), "DTSTART:20270701T190000Z\r\n") !== false);
$ics = makeIcal($zb + ['date' => '2027-03-14', 'time' => '1:30'], 'America/Chicago');
t('B19: 01:30 on the spring-forward day starts at 07:30 UTC', strpos($ics, "DTSTART:20270314T073000Z\r\n") !== false);
t('B19: ...and lasts two real hours (09:30 UTC)', strpos($ics, "DTEND:20270314T093000Z\r\n") !== false);
$ics = makeIcal($zb + ['date' => '2026-12-31', 'time' => '23:30'], 'Asia/Tokyo');
t('B19: a Tokyo 23:30 on Dec 31 is 14:30 UTC that day', strpos($ics, "DTSTART:20261231T143000Z\r\n") !== false);
$ics = makeIcal($zb + ['date' => '2026-12-31', 'time' => '23:30'], 'UTC');
t('B19: a UTC 23:30 on Dec 31 ends at 01:30 on Jan 1', strpos($ics, "DTSTART:20261231T233000Z\r\n") !== false && strpos($ics, "DTEND:20270101T013000Z\r\n") !== false);
t('B19: an unknown zone keeps the floating time', strpos(makeIcal($zb + ['date' => '2026-11-07', 'time' => '14:00'], 'Mars/Olympus'), "DTSTART:20261107T140000\r\n") !== false);
t('B19: a zone that is not a string keeps the floating time', strpos(makeIcal($zb + ['date' => '2026-11-07', 'time' => '14:00'], ['UTC']), "DTSTART:20261107T140000\r\n") !== false);
t('B19: no zone keeps the floating time', strpos(makeIcal($zb + ['date' => '2026-11-07', 'time' => '14:00']), "DTSTART:20261107T140000\r\n") !== false);
t('B19: a site zone wins over the browser\'s for Google', googleEventBody(withSiteZone($bk + ['timezone' => 'America/Denver'], 'Europe/London'))['start']['timeZone'] === 'Europe/London');
t('B19: no site zone keeps the browser\'s', googleEventBody(withSiteZone($bk + ['timezone' => 'America/Denver'], ''))['start']['timeZone'] === 'America/Denver');
t('B19: an all-day booking ignores the zone', strpos(makeIcal($zb + ['date' => '2026-11-07'], 'Asia/Tokyo'), "DTSTART;VALUE=DATE:20261107\r\n") !== false);
t('an all-day Google event has date fields', googleEventBody(['time' => ''] + $bk)['end'] === ['date' => '2026-11-08']);

// ── e3: the reason Google gives for a refused token is kept ─────────────────────
$tokenReply = null;
function googleTokenRequest($jwt) { global $tokenReply; return $tokenReply; }
$cnf = tempnam(sys_get_temp_dir(), 'gm');   // an empty openssl config, so key generation also works on Windows
$pk = openssl_pkey_new(['private_key_bits' => 2048, 'config' => $cnf]); openssl_pkey_export($pk, $pem, null, ['config' => $cnf]); unlink($cnf);
$sa = ['client_email' => 'sa@example.test', 'private_key' => $pem];
$tokenReply = ['body' => '{"error":"invalid_grant","error_description":"Invalid JWT Signature."}', 'code' => 400, 'error' => ''];
$r = getGoogleToken($sa);
t('e3: a 400 from Google surfaces its description', empty($r['token']) && strpos($r['error'] ?? '', 'Invalid JWT Signature') !== false);
$tokenReply = ['body' => '{"error":"invalid_grant"}', 'code' => 400, 'error' => ''];
t('e3: ...or at least its error code', strpos(getGoogleToken($sa)['error'] ?? '', 'invalid_grant') !== false);
$tokenReply = ['body' => false, 'code' => 0, 'error' => 'Could not resolve host'];
t('e3: a transport failure surfaces the curl message', strpos(getGoogleToken($sa)['error'] ?? '', 'Could not resolve') !== false);
$tokenReply = ['body' => '{"access_token":"tok123","expires_in":3600}', 'code' => 200, 'error' => ''];
t('e3: a good reply gives the token', (getGoogleToken($sa)['token'] ?? '') === 'tok123');
t('e3: an unusable private key is an error string', is_string(getGoogleToken(['client_email' => 'a', 'private_key' => 'junk'])['error'] ?? null));

// ── e2: CalDAV discovery survives a failed request ──────────────────────────────
$davReplies = [];
$davCalls = [];
function caldavRequest($method, $url, $user, $pass, $body = null, $extraHeaders = []) { global $davReplies, $davCalls; $davCalls[] = [$method, $url, $extraHeaders]; return array_shift($davReplies); }
$principal = ['body' => '<D:multistatus xmlns:D="DAV:"><D:response><D:propstat><D:prop><D:current-user-principal><D:href>/123/principal/</D:href></D:current-user-principal></D:prop></D:propstat></D:response></D:multistatus>', 'code' => 207, 'error' => ''];
$home = ['body' => '<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:response><D:propstat><D:prop><C:calendar-home-set><D:href>/123/calendars/</D:href></C:calendar-home-set></D:prop></D:propstat></D:response></D:multistatus>', 'code' => 207, 'error' => ''];
$davReplies = [$principal, ['body' => false, 'code' => 0, 'error' => 'timed out']];
try { $r = discoverCaldavSteps('https://caldav.icloud.com/', 'u', 'p'); t('e2: a failed step 2 returns the curl message', $r === ['ok' => false, 'error' => 'timed out']); }
catch (Throwable $e) { t('e2: a failed step 2 returns the curl message (threw ' . get_class($e) . ')', false); }
$davReplies = [$principal, $home, ['body' => false, 'code' => 0, 'error' => 'TLS failed']];
try { $r = discoverCaldavSteps('https://caldav.icloud.com/', 'u', 'p'); t('e2: a failed step 3 returns the curl message', $r === ['ok' => false, 'error' => 'TLS failed']); }
catch (Throwable $e) { t('e2: a failed step 3 returns the curl message (threw ' . get_class($e) . ')', false); }
$davReplies = [['body' => '', 'code' => 200, 'error' => '']];
try { $r = discoverCaldav('https://caldav.icloud.com/', 'u', 'p'); t('e2: an empty 200 at step 1 is an error, not a crash', $r['ok'] === false); }
catch (Throwable $e) { t('e2: an empty 200 at step 1 is an error, not a crash (threw ' . get_class($e) . ')', false); }
$davReplies = [$principal, ['body' => '', 'code' => 500, 'error' => '']];
t('e2: an HTTP error at step 2 is reported', strpos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'HTTP 500') !== false);

// ── e5: a transport error in the iCal fetch keeps its cause ─────────────────────
$r = gm_fetch_following('https://93.184.216.34/a', function ($u, $c) { return ['code' => 0, 'body' => '', 'location' => '', 'toobig' => false, 'error' => 'Connection timed out']; });
t('e5: a curl error is in the message', ($r['status'] ?? 0) === 502 && strpos($r['error'] ?? '', 'timed out') !== false);
$r = gm_fetch_following('https://93.184.216.34/a', function ($u, $c) { return ['code' => 404, 'body' => '', 'location' => '', 'toobig' => false, 'error' => '']; });
t('e5: a plain 404 keeps the generic message', ($r['error'] ?? '') === 'Could not fetch the calendar URL');


// == Coverage pass: branches the checks above did not reach ====================
$ical = function ($b) { return makeIcal($b + ['name' => 'A', 'service' => 'S', 'date' => '2026-11-07']); };
$D = "\u{2014}";

// -- hp-lib.php helpers
t('hp_one_line turns CR, LF, tab and control characters into one space', hp_one_line("a\r\nb\tc\x01d") === 'a b c d');
t('hp_one_line trims and cuts to the limit', hp_one_line("  " . str_repeat('x', 300) . "  ", 100) === str_repeat('x', 100));
t('hp_one_line defaults to 200 characters', strlen(hp_one_line(str_repeat('y', 500))) === 200);
t('hp_multi_line keeps newlines, turns CRLF into LF, drops other control characters', hp_multi_line("a\r\nb\x01c") === "a\nbc");
t('hp_multi_line trims', hp_multi_line("\r\n x\r\ny \r\n") === "x\ny");
t('hp_multi_line cuts to the limit (default 2000)', strlen(hp_multi_line(str_repeat('z', 3000))) === 2000 && strlen(hp_multi_line(str_repeat('z', 50), 10)) === 10);
t('hp_fs_value: string and integer', hp_fs_value(['stringValue' => 'hi']) === 'hi' && hp_fs_value(['integerValue' => '42']) === 42);
t('hp_fs_value: double, booleans, null', hp_fs_value(['doubleValue' => 1.5]) === 1.5 && hp_fs_value(['booleanValue' => false]) === false && hp_fs_value(['booleanValue' => true]) === true && hp_fs_value(['nullValue' => null]) === null);
t('hp_fs_value: timestamp', hp_fs_value(['timestampValue' => '2026-11-07T10:00:00Z']) === '2026-11-07T10:00:00Z');
t('hp_fs_value: array', hp_fs_value(['arrayValue' => ['values' => [['stringValue' => 'a'], ['integerValue' => '2']]]]) === ['a', 2]);
t('hp_fs_value: empty array and empty map', hp_fs_value(['arrayValue' => []]) === [] && hp_fs_value(['mapValue' => []]) === []);
t('hp_fs_value: map nests', hp_fs_value(['mapValue' => ['fields' => ['k' => ['stringValue' => 'v'], 'n' => ['mapValue' => ['fields' => ['d' => ['booleanValue' => true]]]]]]]) === ['k' => 'v', 'n' => ['d' => true]]);
t('hp_fs_value: unknown or non-array input is null', hp_fs_value(['geoPointValue' => []]) === null && hp_fs_value('x') === null);
t('hp_fs_fields maps every field', hp_fs_fields(['a' => ['stringValue' => 'x'], 'b' => ['integerValue' => '7']]) === ['a' => 'x', 'b' => 7]);

// -- ical-proxy.php: resolving, checking and redirect edges
t('gm_resolve_host returns a literal address as itself', gm_resolve_host('93.184.216.34') === ['93.184.216.34']);
t('gm_resolve_host strips brackets from an IPv6 literal', gm_resolve_host('[2606:4700:4700::1111]') === ['2606:4700:4700::1111']);
$c = gm_check_url('https://93.184.216.34:8443/a.ics');
t('gm_check_url keeps an explicit port and marks a literal', !empty($c['ok']) && $c['port'] === 8443 && $c['literal'] === true);
$c = gm_check_url('https://93.184.216.34/');
t('gm_check_url defaults to port 443', !empty($c['ok']) && $c['port'] === 443);
$c = gm_check_url('https://10.1.2.3/');
t('gm_check_url answers 400 for a private address', empty($c['ok']) && $c['status'] === 400);
$c = gm_check_url('https://nohost.example.test.invalid/');
t('gm_check_url refuses a name that does not resolve', empty($c['ok']));
t('gm_check_url answers 502 "could not find" for a name that does not resolve', ($c['status'] ?? 0) === 502 && strpos($c['error'] ?? '', 'Could not find') === 0);
t('redirect: an empty Location is dropped', gm_redirect_target('https://93.184.216.34/a', '') === null && gm_redirect_target('https://93.184.216.34/a', " \t ") === null);
t('redirect: a Location with a control character is dropped', gm_redirect_target('https://93.184.216.34/a', "/b\r\nX: y") === null);
t('redirect: a relative Location on a base with no path uses /', gm_redirect_target('https://93.184.216.34', 'c.ics') === 'https://93.184.216.34/c.ics');
t('redirect: a relative Location keeps the base port and directory', gm_redirect_target('https://93.184.216.34:8443/a/b', 'c') === 'https://93.184.216.34:8443/a/c');
$r = gm_fetch_following('https://93.184.216.34/a', function ($u, $c) { return ['code' => 302, 'body' => '', 'location' => '', 'toobig' => false, 'error' => '']; });
t('a 3xx with no Location is a plain failure', ($r['status'] ?? 0) === 502 && ($r['error'] ?? '') === 'Could not fetch the calendar URL');
$r = gm_fetch_following('https://93.184.216.34/a', function ($u, $c) { return ['code' => 500, 'body' => 'x', 'location' => '', 'toobig' => false, 'error' => '']; });
t('a 500 from the feed is a 502 here', ($r['status'] ?? 0) === 502 && !isset($r['body']));
$r = gm_fetch_following('https://93.184.216.34/a', function ($u, $c) { return ['code' => 200, 'body' => 'x', 'location' => '', 'toobig' => false, 'error' => 'SSL certificate problem']; });
t('a curl error wins over a 200', ($r['status'] ?? 0) === 502 && strpos($r['error'], 'SSL certificate') !== false);
$r = gm_fetch_following('https://93.184.216.34/a', function ($u, $c) { return ['code' => 200, 'body' => 'BEGIN:VCALENDAR', 'location' => 'https://127.0.0.1/', 'toobig' => false]; });
t('a Location on a 200 is ignored', ($r['body'] ?? '') === 'BEGIN:VCALENDAR');
$r = gm_fetch_following('https://127.0.0.1/a', function ($u, $c) { throw new Exception('must not be fetched'); });
t('the first URL is checked before any request', ($r['status'] ?? 0) === 400);
$seen = null;
gm_fetch_following('https://93.184.216.34:8443/a', function ($u, $c) use (&$seen) { $seen = $c; return ['code' => 200, 'body' => 'b', 'location' => '', 'toobig' => false]; });
t('the fetcher is handed the checked address and port', is_array($seen) && $seen['ip'] === '93.184.216.34' && $seen['port'] === 8443);
$w = gm_make_writer(0, $st);
t('a writer with a zero limit refuses even one byte', $w(null, 'a') === 0 && $st['toobig']);
$w = gm_make_writer(5, $st); $w(null, 'abc');
t('a writer counts the bytes it took and stops exactly at the limit', $w(null, 'de') === 2 && !$st['toobig'] && $w(null, 'f') === 0 && $st['toobig']);

// -- cal-push.php: host rules
t('caldavHostAllowed: an empty host or empty configured host is refused', !caldavHostAllowed('', 'cal.example.org') && !caldavHostAllowed('cal.example.org', ''));
t('caldavHostAllowed: case and a trailing dot are ignored', caldavHostAllowed('CAL.Example.ORG.', 'cal.example.org'));
t('caldavHostAllowed: a bare registrable domain is not a sibling', !caldavHostAllowed('example.org', 'cal.example.org'));
t('caldavHostAllowed: a deeper sibling is allowed, a glued suffix is not', caldavHostAllowed('a.b.example.org', 'cal.example.org') && !caldavHostAllowed('xexample.org', 'cal.example.org'));
try { absoluteUrl('/x', '/no-host'); t('absoluteUrl refuses a base with no host', false); } catch (RuntimeException $e) { t('absoluteUrl refuses a base with no host', true); }
t('absoluteUrl keeps the base port for a rooted href', absoluteUrl('/x', 'https://caldav.example.test:8443/') === 'https://caldav.example.test:8443/x');
t('absoluteUrl: surrounding whitespace is trimmed', absoluteUrl("  /a/ \n", 'https://caldav.example.test/') === 'https://caldav.example.test/a/');

// -- cal-push.php: calendar text
t('icalText escapes backslash, semicolon, comma and newline', icalText("a\\b;c,d\ne") === 'a\\\\b\\;c\\,d\\ne');
$ics = $ical(['time' => '']);
t('an all-day booking has DATE start and the next day as end', strpos($ics, "DTSTART;VALUE=DATE:20261107\r\n") !== false && strpos($ics, "DTEND;VALUE=DATE:20261108\r\n") !== false);
$ics = $ical(['time' => '9am']);
t('a time that is not H:MM makes it all-day too', strpos($ics, 'DTSTART;VALUE=DATE:20261107') !== false);
$ics = $ical(['time' => '9:05']);
t('a one-digit hour is zero-padded and the event lasts two hours', strpos($ics, "DTSTART:20261107T090500\r\n") !== false && strpos($ics, "DTEND:20261107T110500\r\n") !== false);
t('an all-day booking on Feb 28 ends on Mar 1', strpos(makeIcal(['name' => 'A', 'service' => 'S', 'date' => '2027-02-28']), "DTEND;VALUE=DATE:20270301\r\n") !== false);
t('a missing name and service become Client and Booking', strpos(makeIcal(['name' => '', 'service' => '', 'date' => '2026-11-07']), "SUMMARY:Booking $D Client\r\n") !== false);
t('a missing date means today', strpos(makeIcal(['name' => 'A', 'service' => 'S', 'date' => '']), 'DTSTART;VALUE=DATE:' . date('Ymd') . "\r\n") !== false);
$ics = makeIcal(['name' => 'Ann, B;C', 'service' => 'S', 'date' => '2026-11-07', 'email' => 'a@b.test', 'phone' => '555', 'notes' => "line1\nline2"]);
t('the summary and description are escaped', strpos($ics = str_replace("\r\n ", '', $ics), "SUMMARY:S $D Ann\\, B\\;C") !== false && strpos($ics, 'DESCRIPTION:Client: Ann\\, B\\;C\\nEmail: a@b.test\\nPhone: 555\\nNotes: line1\\nline2') !== false);
$ics = makeIcal(['name' => 'Ann', 'service' => 'S', 'date' => '2026-11-07']);
t('the description leaves out email, phone and notes when empty', strpos($ics, "DESCRIPTION:Client: Ann\r\n") !== false);
t('the feed is a CRLF VCALENDAR with one confirmed VEVENT', strpos($ics, "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n") === 0 && substr($ics, -strlen("END:VEVENT\r\nEND:VCALENDAR\r\n")) === "END:VEVENT\r\nEND:VCALENDAR\r\n" && strpos($ics, "STATUS:CONFIRMED\r\n") !== false && substr_count($ics, 'BEGIN:VEVENT') === 1);
t('the UID ends with the mail domain', (bool)preg_match('/UID:hp-[0-9a-f.]+@example\.test\r\n/', $ics));
t('bookingEnd rolls over a month end', bookingEnd('2026-01-31', 23, 0) === ['20260201', '01:00:00']);
t('b64url has no padding, plus or slash', !preg_match('/[+\/=]/', b64url(str_repeat("\xfb\xff", 9) . 'a')) && b64url("\xff\xfe") === '__4');
$ev = googleEventBody(['name' => 'Ann', 'service' => 'S', 'date' => '2026-11-07', 'time' => '', 'email' => 'a@b.test', 'phone' => '555', 'notes' => 'n']);
t('the Google description lists name, email, phone and notes on separate lines', $ev['description'] === "Client: Ann\nEmail: a@b.test\nPhone: 555\nNotes: n");
$ev = googleEventBody(['name' => 'Ann', 'service' => 'S', 'date' => '', 'time' => '']);
t('a Google event with no date is all-day today', $ev['start'] === ['date' => date('Y-m-d')]);
t('a Google time with a one-digit hour is padded', googleEventBody(['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'time' => '9:05', 'timezone' => 'UTC'])['start']['dateTime'] === '2026-11-07T09:05:00');
t('a Google time that is not H:MM is all-day', isset(googleEventBody(['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'time' => 'noon'])['start']['date']));

// -- cal-push.php: CalDAV discovery steps
$davCalls = [];
$noCaldavLogin = 'No CalDAV username or password. Add them in Settings, or in the server calendar file.';
t('discoverCaldav with no username or no password returns the login message', discoverCaldav('https://caldav.icloud.com/', '', 'p') === ['ok' => false, 'error' => $noCaldavLogin] && discoverCaldav('https://caldav.icloud.com/', 'u', '') === ['ok' => false, 'error' => $noCaldavLogin]);
$davReplies = [['body' => '', 'code' => 0, 'error' => 'could not connect']];
t('discovery step 1: a transport error is reported', (discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '') === 'could not connect');
$davReplies = [['body' => '', 'code' => 401, 'error' => '']];
t('discovery step 1: 401 says check your login', strpos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'Unauthorized') === 0);
$davReplies = [['body' => '', 'code' => 503, 'error' => '']];
t('discovery step 1: another HTTP error shows its code', (discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '') === 'Server returned HTTP 503');
$davReplies = [['body' => '', 'code' => 400, 'error' => '']];
t('discovery step 1: a code of 400 is refused', (discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '') === 'Server returned HTTP 400');
$davReplies = [['body' => '<D:multistatus xmlns:D="DAV:"/>', 'code' => 207, 'error' => '']];
t('discovery: no principal in the reply', stripos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'principal') !== false);
$davReplies = [['body' => 'this is <not xml', 'code' => 200, 'error' => '']];
t('discovery: a reply that is not XML is "no principal", not a crash', stripos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'principal') !== false);
$davReplies = [$principal, ['body' => '', 'code' => 401, 'error' => '']];
t('discovery step 2: 401 is reported as unauthorized', strpos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'Unauthorized') === 0);
$davReplies = [$principal, ['body' => '<D:multistatus xmlns:D="DAV:"/>', 'code' => 207, 'error' => '']];
t('discovery step 2: no calendar home in the reply', stripos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'calendar home') !== false);
$davReplies = [$principal, $home, ['body' => '', 'code' => 401, 'error' => '']];
t('discovery step 3: 401 is reported as unauthorized', strpos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'Unauthorized') === 0);
$davReplies = [$principal, $home, ['body' => '', 'code' => 500, 'error' => '']];
t('discovery step 3: an HTTP error shows its code', (discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '') === 'Server returned HTTP 500');
$list = '<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">'
  . '<D:response><D:href>/123/calendars/</D:href><D:propstat><D:prop><D:displayname>Home set</D:displayname><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response>'
  . '<D:response><D:href>/123/calendars/work/</D:href><D:propstat><D:prop><D:displayname> Work </D:displayname><D:resourcetype><D:collection/><C:calendar/></D:resourcetype></D:prop></D:propstat></D:response>'
  . '<D:response><D:href>https://p42-caldav.icloud.com/123/calendars/home/</D:href><D:propstat><D:prop><D:resourcetype><C:calendar/></D:resourcetype></D:prop></D:propstat></D:response>'
  . '</D:multistatus>';
$davReplies = [$principal, $home, ['body' => $list, 'code' => 207, 'error' => '']];
$davCalls = [];
$r = discoverCaldav('https://caldav.icloud.com', 'u', 'p');
t('discovery lists only the calendar collections, trimmed, with absolute URLs', $r === ['ok' => true, 'calendars' => [
    ['name' => 'Work', 'url' => 'https://caldav.icloud.com/123/calendars/work/'],
    ['name' => 'Unnamed', 'url' => 'https://p42-caldav.icloud.com/123/calendars/home/']]]);
t('discovery sends three PROPFINDs with Depth 0, 0 and 1', count($davCalls) === 3 && array_unique(array_column($davCalls, 0)) === ['PROPFIND']
    && $davCalls[1][1] === 'https://caldav.icloud.com/123/principal/' && $davCalls[2][1] === 'https://caldav.icloud.com/123/calendars/'
    && $davCalls[0][2] === ['Depth: 0'] && $davCalls[1][2] === ['Depth: 0'] && $davCalls[2][2] === ['Depth: 1']);
$davReplies = [$principal, $home, ['body' => '<D:multistatus xmlns:D="DAV:"/>', 'code' => 207, 'error' => '']];
t('discovery with no calendars is ok and empty', discoverCaldav('https://caldav.icloud.com/', 'u', 'p') === ['ok' => true, 'calendars' => []]);
$evilPrincipal = ['body' => str_replace('/123/principal/', 'https://evil.example/p/', $principal['body']), 'code' => 207, 'error' => ''];
$davReplies = [$evilPrincipal]; $davCalls = [];
$r = discoverCaldav('https://caldav.icloud.com/', 'u', 'p');
t('a principal on another host is refused and no second request is made', strpos($r['error'] ?? '', 'different host') !== false && count($davCalls) === 1);
$davReplies = [$principal, $home, ['body' => str_replace('https://p42-caldav.icloud.com/', 'https://evil.example/', $list), 'code' => 207, 'error' => '']];
t('a calendar on another host is refused', strpos(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')['error'] ?? '', 'different host') !== false);
t('an unreadable URL value becomes the "could not be read" message', (discoverCaldav(['x'], 'u', 'p')['error'] ?? '') === 'The CalDAV server sent a reply that could not be read.');

// -- cal-push.php: CalDAV push
t('pushCaldav with no username or password returns the login message', pushCaldav('https://dav.example.test/c/', '', 'p', 'ICS') === ['ok' => false, 'error' => $noCaldavLogin] && pushCaldav('https://dav.example.test/c/', 'u', '', 'ICS')['ok'] === false);
$davReplies = [['body' => '', 'code' => 201, 'error' => '']]; $davCalls = [];
t('pushCaldav answers ok on 201', pushCaldav('https://dav.example.test/c//', 'u', 'p', 'ICS') === ['ok' => true]);
t('pushCaldav PUTs a fresh hp-<hex>.ics under the calendar as text/calendar', $davCalls[0][0] === 'PUT' && (bool)preg_match('#^https://dav\.example\.test/c/hp-[0-9a-f]+\.ics$#', $davCalls[0][1]) && stripos(implode(',', $davCalls[0][2]), 'text/calendar') !== false);
$davReplies = [['body' => '', 'code' => 204, 'error' => '']];
t('pushCaldav answers ok on 204', pushCaldav('https://dav.example.test/c', 'u', 'p', 'ICS') === ['ok' => true]);
$davReplies = [['body' => '', 'code' => 299, 'error' => '']];
t('pushCaldav answers ok on 299', pushCaldav('https://dav.example.test/c', 'u', 'p', 'ICS')['ok'] === true);
$davReplies = [['body' => '', 'code' => 300, 'error' => '']];
t('pushCaldav refuses 300', pushCaldav('https://dav.example.test/c', 'u', 'p', 'ICS')['ok'] === false);
$davReplies = [['body' => '', 'code' => 199, 'error' => '']];
t('pushCaldav refuses 199', pushCaldav('https://dav.example.test/c', 'u', 'p', 'ICS')['ok'] === false);
$davReplies = [['body' => '', 'code' => 403, 'error' => '']];
t('pushCaldav reports the HTTP code', strpos(pushCaldav('https://dav.example.test/c', 'u', 'p', 'ICS')['error'] ?? '', '403') !== false);
$davReplies = [['body' => false, 'code' => 0, 'error' => 'timed out']];
t('pushCaldav reports a transport error', (pushCaldav('https://dav.example.test/c', 'u', 'p', 'ICS')['error'] ?? '') === 'timed out');

// -- cal-push.php: Google (the paths that stop before the network)
t('pushGoogle refuses text that is not JSON', (pushGoogle('not json', 'primary', [])['error'] ?? '') === 'Invalid service account JSON');
t('pushGoogle refuses JSON with no private key, and empty text', (pushGoogle('{"client_email":"a"}', 'primary', [])['error'] ?? '') === 'Invalid service account JSON' && pushGoogle('', 'primary', [])['ok'] === false);
$tokenReply = ['body' => '{"error":"invalid_grant","error_description":"Invalid JWT Signature."}', 'code' => 400, 'error' => ''];
$r = pushGoogle(json_encode($sa), 'primary', $bk);
t('pushGoogle wraps a token failure with the reason', $r['ok'] === false && strpos($r['error'], 'Could not obtain Google access token: Invalid JWT Signature.') === 0);
$tokenReply = ['body' => '{}', 'code' => 500, 'error' => ''];
t('a token reply with neither token nor reason gives the HTTP code', (getGoogleToken($sa)['error'] ?? '') === 'HTTP 500');
$tokenReply = ['body' => 'not json', 'code' => 502, 'error' => ''];
t('a token reply that is not JSON gives the HTTP code', (getGoogleToken($sa)['error'] ?? '') === 'HTTP 502');

// -- cal-push.php: the secrets file, more edges
$dir = sys_get_temp_dir() . '/gm-unit-' . bin2hex(random_bytes(4)); mkdir($dir);
file_put_contents("$dir/calendar.php", '<?php return [;');
t('a secrets file with a syntax error is an error, not a crash', isset(loadCalendarSecrets("$dir/calendar.php")['error']));
unlink("$dir/calendar.php"); rmdir($dir);
$cal = applyCalendarSecrets(['googleJson' => '{"a":1}', 'googleCalId' => 'mine', 'caldavUrl' => 'u'], ['caldavUser' => 'x']);
t('with no googleJson in the file the request googleJson is dropped, other fields stay', !isset($cal['googleJson']) && $cal['googleCalId'] === 'mine' && $cal['caldavUrl'] === 'u');
$cal = applyCalendarSecrets([], ['googleJson' => '{"s":1}']);
t('a string googleJson from the file stays as is', $cal['googleJson'] === '{"s":1}');

// -- Phase 4: cal-push.php messages are valid UTF-8 (they held a lone Windows-1252 0x97 dash, so
// json_encode() returned false and the page got an empty body).
$davReplies = [$principal, ['body' => '', 'code' => 401, 'error' => '']];
t('discovery step 2 401 message encodes as JSON', json_encode(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')) !== false);
$davReplies = [$principal, $home, ['body' => '', 'code' => 401, 'error' => '']];
t('discovery step 3 401 message encodes as JSON', json_encode(discoverCaldav('https://caldav.icloud.com/', 'u', 'p')) !== false);
t('googleEventBody encodes as JSON, summary uses an em dash', json_encode(googleEventBody($bk)) !== false && strpos(googleEventBody($bk)['summary'], $D) !== false);


// calpush-2: registrable domain under a country second level
t('registrable domain of dav.example.co.uk is example.co.uk', caldavRegistrableDomain('dav.example.co.uk') === 'example.co.uk');
t('registrable domain of caldav.icloud.com is icloud.com', caldavRegistrableDomain('caldav.icloud.com') === 'icloud.com');
t('co.uk: evil.co.uk is refused for dav.example.co.uk', !caldavHostAllowed('evil.co.uk', 'dav.example.co.uk'));
t('co.uk: x.evil.co.uk is refused for dav.example.co.uk', !caldavHostAllowed('x.evil.co.uk', 'dav.example.co.uk'));
t('co.uk: cal.example.co.uk is allowed for dav.example.co.uk', caldavHostAllowed('cal.example.co.uk', 'dav.example.co.uk'));
t('icloud: p42-caldav.icloud.com is allowed for caldav.icloud.com', caldavHostAllowed('p42-caldav.icloud.com', 'caldav.icloud.com'));

// B41: caldavExactHost allows the configured host only
$caldavExactHost = true;
t('B41: exact host: a sibling is refused', !caldavHostAllowed('you.provider.example', 'me.provider.example'));
t('B41: exact host: the same host is allowed, case and trailing dot ignored', caldavHostAllowed('ME.Provider.example.', 'me.provider.example'));
t('B41: exact host: a deeper host is refused', !caldavHostAllowed('a.me.provider.example', 'me.provider.example'));
try { absoluteUrl('https://you.provider.example/dav/', 'https://me.provider.example/'); t('B41: exact host: absoluteUrl refuses a sibling href', false); }
catch (RuntimeException $e) { t('B41: exact host: absoluteUrl refuses a sibling href', true); }
t('B41: exact host: absoluteUrl keeps a path on the same host', absoluteUrl('/dav/cal/', 'https://me.provider.example/') === 'https://me.provider.example/dav/cal/');
$caldavExactHost = 1;
t('B41: only a real true turns it on', caldavHostAllowed('you.provider.example', 'me.provider.example'));
$caldavExactHost = false;
t('B41: off again: a sibling is allowed', caldavHostAllowed('you.provider.example', 'me.provider.example'));

// calpush-3: CalDAV requests never go to a private address
// the real caldavRequest, loaded under another name (the e2 checks above replace it with a stub)
load("$root/cal-push.php", ['caldavRequest'], ['caldavRequest' => 'caldavRequestReal']);
$r = caldavRequestReal('PROPFIND', 'https://localhost/', 'u', 'p');
t('caldavRequest refuses a name that resolves to loopback', $r['code'] === 0 && strpos($r['error'], 'private or internal') !== false);
$r = caldavRequestReal('PROPFIND', 'https://127.0.0.1:9/', 'u', 'p');
t('caldavRequest refuses a loopback literal', $r['code'] === 0 && strpos($r['error'], 'private or internal') !== false);
$r = caldavRequestReal('PUT', 'https://[::1]:9/x', 'u', 'p', 'body');
t('caldavRequest refuses an IPv6 loopback literal', $r['code'] === 0 && strpos($r['error'], 'private or internal') !== false);
$r = caldavRequestReal('PROPFIND', 'http://93.184.216.34/', 'u', 'p');
t('caldavRequest still refuses http://', strpos($r['error'], 'https://') !== false);

// B42: caldavRequest follows a redirect itself and sends the same method, headers, login
// and body again (caldavHop() stands in for the one curl request; libcurl never follows)
$hops = []; $hopReplies = [];
function caldavHop($method, $url, $p, $ip, $headers, $user, $pass, $body) {
    global $hops, $hopReplies;
    $hops[] = compact('method', 'url', 'ip', 'headers', 'user', 'pass', 'body');
    return array_shift($hopReplies);
}
$hopR = function ($code, $loc = '', $over = []) { return array_merge(['code' => $code, 'body' => '', 'location' => $loc, 'toobig' => false, 'error' => ''], $over); };
$put = function () { return caldavRequestReal('PUT', 'https://93.184.216.34/cal/hp-1.ics', 'u', 'p', 'BEGIN:VCALENDAR', ['Content-Type: text/calendar; charset=utf-8']); };
foreach ([301, 302, 303, 307, 308] as $c) {
    $hops = []; $hopReplies = [$hopR($c, '/cal2/hp-1.ics'), $hopR(201)];
    $r = $put();
    t("B42: a $c on a PUT is followed to a 201", $r['code'] === 201 && $r['error'] === '' && count($hops) === 2);
    t("B42: $c: the second hop is a PUT to the new address", $hops[1]['method'] === 'PUT' && $hops[1]['url'] === 'https://93.184.216.34/cal2/hp-1.ics');
    t("B42: $c: ...with the same body, headers and login", $hops[1]['body'] === 'BEGIN:VCALENDAR' && $hops[1]['headers'] === $hops[0]['headers']
        && in_array('Content-Length: 15', $hops[1]['headers'], true) && $hops[1]['user'] === 'u' && $hops[1]['pass'] === 'p');
}
t('B42: each hop is pinned to the checked address', $hops[0]['ip'] === '93.184.216.34' && $hops[1]['ip'] === '93.184.216.34');
$hops = []; $hopReplies = [$hopR(307, 'https://8.8.8.8/x')];
$r = $put();
t('B42: a redirect to another host is refused before a second hop', strpos($r['error'], 'different host') !== false && count($hops) === 1);
$hops = []; $hopReplies = [$hopR(307, '/a'), $hopR(307, '/b'), $hopR(307, '/c'), $hopR(307, '/d'), $hopR(201)];
$r = $put();
t('B42: a fourth redirect is refused', strpos($r['error'], 'too many') !== false && count($hops) === 4);
$hops = []; $hopReplies = [$hopR(304)];
$r = $put();
t('B42: a 3xx without a Location is the answer', $r['code'] === 304 && count($hops) === 1);
$hops = []; $hopReplies = [$hopR(200, '', ['toobig' => true])];
t('B42: an oversize reply is an error', strpos($put()['error'], 'larger than 1 MB') !== false);
$hops = []; $hopReplies = [$hopR(0, '', ['error' => 'timed out'])];
t('B42: a transport error comes back', $put()['error'] === 'timed out');
$hops = []; $hopReplies = [$hopR(207, '', ['body' => '<x/>'])];
$r = caldavRequestReal('PROPFIND', 'https://93.184.216.34/', 'u', 'p', '<q/>', ['Depth: 0']);
t('B42: a PROPFIND gets the XML content type and its body back', $r['body'] === '<x/>' && in_array('Content-Type: application/xml; charset=utf-8', $hops[0]['headers'], true) && in_array('Depth: 0', $hops[0]['headers'], true));

// B20: the email push recipient never comes from the request
load("$root/cal-push.php", ['calPushRecipient']);
$GLOBALS['fsGet'] = [200, []]; $GLOBALS['fsSettings'] = []; $GLOBALS['fsSeen'] = [];
function hp_fs_get($path, $token = null) { $GLOBALS['fsSeen'][] = [$path, $token]; return $GLOBALS['fsGet']; }
function hp_public_settings() { return $GLOBALS['fsSettings']; }
$GLOBALS['fsGet'] = [200, ['email' => 'saved@example.test']]; $GLOBALS['fsSettings'] = ['email' => 'contact@example.test'];
t('B20: the server file address wins', calPushRecipient(['email' => 'file@example.test'], 'tok') === 'file@example.test');
t('B20: ...without reading Firestore', $GLOBALS['fsSeen'] === []);
t('B20: no file: the address saved in private/calendar', calPushRecipient(null, 'tok') === 'saved@example.test');
t('B20: ...read with the admin token', $GLOBALS['fsSeen'] === [['private/calendar', 'tok']]);
t('B20: an invalid file address falls through to the saved one', calPushRecipient(['email' => 'nope'], 'tok') === 'saved@example.test');
t('B20: a file address that is not a string falls through', calPushRecipient(['email' => ['a@b.test']], 'tok') === 'saved@example.test');
t('B20: spaces around an address are trimmed', calPushRecipient(['email' => ' file@example.test '], 'tok') === 'file@example.test');
$GLOBALS['fsGet'] = [200, ['email' => '']];
t('B20: saved address empty: the contact email', calPushRecipient(null, 'tok') === 'contact@example.test');
$GLOBALS['fsGet'] = [404, null];
t('B20: no private/calendar document: the contact email', calPushRecipient(null, 'tok') === 'contact@example.test');
$GLOBALS['fsGet'] = [0, null];
t('B20: Firestore unreachable is null, not the contact email', calPushRecipient(null, 'tok') === null);
$GLOBALS['fsGet'] = [403, null];
t('B20: a refused read is null', calPushRecipient(null, 'tok') === null);
$GLOBALS['fsGet'] = [404, null]; $GLOBALS['fsSettings'] = null;
t('B20: settings unreadable is null', calPushRecipient(null, 'tok') === null);
$GLOBALS['fsSettings'] = ['email' => 'not an address'];
t('B20: nothing valid anywhere is empty', calPushRecipient(['email' => ''], 'tok') === '');
$GLOBALS['fsSettings'] = [];
t('B20: no contact email is empty', calPushRecipient(null, 'tok') === '');

// -- B21: content lines folded at 75 octets (RFC 5545 3.1)
$unfold = function ($ics) { return str_replace("\r\n ", '', $ics); };
$octetsOk = function ($ics) { foreach (explode("\r\n", rtrim($ics, "\r\n")) as $l) { if (strlen($l) > 75) return false; } return true; };
t('B21: a 75-octet line is not folded', icalFold(str_repeat('a', 75)) === str_repeat('a', 75) . "\r\n");
t('B21: a 76-octet line folds into 75 and a space plus 1', icalFold(str_repeat('a', 76)) === str_repeat('a', 75) . "\r\n a\r\n");
t('B21: continuation lines hold 74 octets after the space', icalFold(str_repeat('b', 75 + 74 + 2)) === str_repeat('b', 75) . "\r\n " . str_repeat('b', 74) . "\r\n bb\r\n");
$f = icalFold('X:' . str_repeat("\u{00e9}", 40));
t('B21: a two-byte character is never split across a fold', $f === 'X:' . str_repeat("\u{00e9}", 36) . "\r\n " . str_repeat("\u{00e9}", 4) . "\r\n");
t('B21: invalid UTF-8 still folds by bytes', icalFold(str_repeat("\xff", 80)) === str_repeat("\xff", 75) . "\r\n " . str_repeat("\xff", 5) . "\r\n");
t('B21: an empty line is just CRLF', icalFold('') === "\r\n");
$long = makeIcal(['name' => str_repeat("Ann \u{1F33F} ", 20), 'service' => 'S', 'date' => '2026-11-07', 'notes' => str_repeat('long note ', 40)]);
t('B21: every line of a long booking is at most 75 octets', $octetsOk($long) && strpos($long, "\r\n ") !== false);
t('B21: unfolding gives back the whole summary and notes', strpos($unfold($long), 'Notes: ' . rtrim(str_repeat('long note ', 40))) !== false && strpos($unfold($long), 'SUMMARY:S ' . $D . ' ' . rtrim(str_repeat("Ann \u{1F33F} ", 20))) !== false);
t('B21: no fold splits a four-byte character', !preg_match('/[\xf0-\xf4][\x80-\xbf]{0,2}\r\n/', $long));

// B31: repeat visits as an RRULE, only from the three allowed values
$rb = ['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'time' => '10:00'];
foreach (['weekly' => 'RRULE:FREQ=WEEKLY', 'fortnightly' => 'RRULE:FREQ=WEEKLY;INTERVAL=2', 'monthly' => 'RRULE:FREQ=MONTHLY'] as $v => $rule) {
    $ics = makeIcal($rb + ['repeat' => $v]);
    t("B31: makeIcal $v gives $rule right after DTEND", preg_match('/\r\nDTEND:[^\r]*\r\n' . preg_quote($rule, '/') . '\r\nSUMMARY:/', $ics) === 1);
    t("B31: googleEventBody $v gives recurrence [$rule]", (googleEventBody($rb + ['repeat' => $v])['recurrence'] ?? null) === [$rule]);
}
t('B31: an all-day weekly booking repeats too', strpos(makeIcal(['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'repeat' => 'weekly']), "RRULE:FREQ=WEEKLY\r\n") !== false);
foreach (['missing' => null, 'empty' => '', 'other' => 'daily', 'upper case' => 'WEEKLY', 'crafted' => "weekly\r\nRRULE:FREQ=DAILY", 'array' => ['weekly'], 'number' => 7] as $label => $v) {
    $b = $v === null ? $rb : $rb + ['repeat' => $v];
    $ics = makeIcal($b);
    t("B31: makeIcal with a $label repeat has no RRULE and no empty line", strpos($ics, 'RRULE') === false && strpos($ics, "\r\n\r\n") === false);
    t("B31: googleEventBody with a $label repeat has no recurrence", !array_key_exists('recurrence', googleEventBody($b)));
}

// ── B32d: part-day bookings become events over the part's hours ────────────────
$dp = gm_day_parts('');
t('B32d: no dayParts gives 09:00-12:00 and 13:00-17:00', $dp === ['am' => ['09:00', '12:00'], 'pm' => ['13:00', '17:00']]);
t('B32d: dayParts overrides both parts', gm_day_parts("dayParts: { am: ['08:00', '12:00'], pm: [\"12:30\", \"17:30\"] },") === ['am' => ['08:00', '12:00'], 'pm' => ['12:30', '17:30']]);
t('B32d: quoted keys, one-digit hours and a trailing comma are read', gm_day_parts("dayParts: { 'am': ['8:00', '11:45',], \"pm\": ['13:15', '16:00'] }") === ['am' => ['08:00', '11:45'], 'pm' => ['13:15', '16:00']]);
t('B32d: one part given keeps the other default', gm_day_parts("dayParts: { pm: ['14:00', '18:00'] }") === ['am' => ['09:00', '12:00'], 'pm' => ['14:00', '18:00']]);
foreach ([
    'end before start'   => "dayParts: { am: ['12:00', '09:00'] }",
    'start equals end'   => "dayParts: { am: ['10:00', '10:00'] }",
    'hour 24'            => "dayParts: { am: ['09:00', '24:00'] }",
    'minute 60'          => "dayParts: { am: ['09:60', '12:00'] }",
    'one time only'      => "dayParts: { am: ['09:00'] }",
    'numbers, no quotes' => "dayParts: { am: [9, 12] }",
    'not a list'         => "dayParts: { am: '09:00-12:00' }",
    'not a time'         => "dayParts: { am: ['nine', 'noon'] }",
] as $label => $js) {
    t("B32d: a bad override ($label) falls back to the default", gm_day_parts($js)['am'] === ['09:00', '12:00']);
}
t('B32d: a key that only ends in "am" is not the morning', gm_day_parts("dayParts: { exam: ['07:00', '08:00'] }")['am'] === ['09:00', '12:00']);
t('B32d: a dayParts that is not a map is ignored', gm_day_parts("dayParts: 'am'") === $dp);

$pb = ['name' => 'A', 'service' => 'S', 'date' => '2026-11-07', 'time' => ''];
$am = $pb + ['part' => 'am', 'partHours' => ['09:00', '12:00']];
$pm = $pb + ['part' => 'pm', 'partHours' => ['13:00', '17:00']];
t('B32d: bookingSpan of a morning booking', bookingSpan($am) === [9, 0, 12, 0]);
t('B32d: bookingSpan with a time ignores the part', bookingSpan(['time' => '10:15'] + $am) === [10, 15, null, null]);
t('B32d: bookingSpan with no time and no part is all day', bookingSpan($pb) === null);
foreach ([
    'reversed'     => ['12:00', '09:00'],
    'one time'     => ['09:00'],
    'not strings'  => [9, 12],
    'bad format'   => ['9:00', '12:00'],
    'hour 24'      => ['09:00', '24:00'],
    'not a list'   => '09:00-12:00',
] as $label => $ph) {
    t("B32d: bookingSpan with bad hours ($label) is all day", bookingSpan(['partHours' => $ph] + $pb) === null);
}

$ics = makeIcal($am);
t('B32d: a floating morning event runs 09:00-12:00', strpos($ics, "DTSTART:20261107T090000\r\n") !== false && strpos($ics, "DTEND:20261107T120000\r\n") !== false);
$ics = makeIcal($pm, 'America/Chicago');
t('B32d: a Chicago afternoon in November runs 19:00-23:00 UTC', strpos($ics, "DTSTART:20261107T190000Z\r\n") !== false && strpos($ics, "DTEND:20261107T230000Z\r\n") !== false);
$ics = makeIcal(['date' => '2027-07-01', 'partHours' => ['12:30', '17:30']] + $pm, 'America/Chicago');
t('B32d: an overridden afternoon in July (CDT) runs 17:30-22:30 UTC', strpos($ics, "DTSTART:20270701T173000Z\r\n") !== false && strpos($ics, "DTEND:20270701T223000Z\r\n") !== false);
t('B32d: a part-day event is not all day', strpos(makeIcal($am), 'VALUE=DATE') === false);
$ics = makeIcal(['time' => '10:00'] + $am);
t('B32d: a booking with a time keeps the two-hour event', strpos($ics, "DTSTART:20261107T100000\r\n") !== false && strpos($ics, "DTEND:20261107T120000\r\n") !== false);
t('B32d: a booking with no time and no part stays all day', strpos(makeIcal($pb), "DTSTART;VALUE=DATE:20261107\r\n") !== false);
$ev = googleEventBody($pm + ['timezone' => 'America/Denver']);
t('B32d: a Google afternoon event runs 13:00-17:00 in the zone', $ev['start'] === ['dateTime' => '2026-11-07T13:00:00', 'timeZone' => 'America/Denver']
    && $ev['end'] === ['dateTime' => '2026-11-07T17:00:00', 'timeZone' => 'America/Denver']);
t('B32d: a Google event with a time keeps two hours', googleEventBody(['time' => '15:00', 'timezone' => 'UTC'] + $pm)['end']['dateTime'] === '2026-11-07T17:00:00');
t('B32d: a Google event with bad hours is all day', googleEventBody(['partHours' => ['17:00', '13:00']] + $pm)['start'] === ['date' => '2026-11-07']);

// B45 (php-10): hp_curl() is https only and reports curl's reason; hp_http() keeps its [code, body] reply
$r = hp_curl('GET', 'http://127.0.0.1:9/');
t('B45: hp_curl refuses http:// with code 0, an empty body and a reason', $r['code'] === 0 && $r['body'] === '' && is_string($r['error']) && $r['error'] !== '');
t('B45: hp_http gives [0, \'\'] for the same request', hp_http('GET', 'http://127.0.0.1:9/') === [0, '']);

echo "unit pass $pass fail $fail\n";
exit($fail ? 1 : 0);
