<?php
// ─────────────────────────────────────────────────────────────────────────────
// cal-push.php — adds a confirmed booking to the admin's calendar (email .ics,
// Google Calendar or CalDAV). Admin only.
// ─────────────────────────────────────────────────────────────────────────────

require __DIR__ . '/hp-lib.php';

hp_require_post();
hp_require_admin();
if (!hp_rate_limit('cal-push', 60, 86400, false)) hp_json(['ok'=>false,'error'=>'Too many calendar pushes today.'], 429);
header('Content-Type: application/json');
$input = hp_input();

$method  = $input['method']  ?? 'none';
$booking = is_array($input['booking'] ?? null) ? $input['booking'] : [];
foreach (['name', 'email', 'phone', 'service', 'date', 'time'] as $k) $booking[$k] = hp_one_line($booking[$k] ?? '', 100);
$booking['notes'] = hp_multi_line($booking['notes'] ?? '', 2000);
$booking['repeat'] = repeatRule($booking['repeat'] ?? '') !== '' ? $booking['repeat'] : '';   // B31: one of three values, else a one-off
// B32: "am" or "pm", else none; the part's hours come from SITE_CONFIG.dayParts, never from the request
$booking['part'] = in_array($booking['part'] ?? '', ['am', 'pm'], true) ? $booking['part'] : '';
$booking['partHours'] = $booking['part'] !== '' ? hp_site_config()['dayParts'][$booking['part']] : null;
$cal     = $input['cal']     ?? [];

// ── Helpers ────────────────────────────────────────────────────────────────────

function b64url($data) {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

// Escape text for an iCal property value (RFC 5545 §3.3.11)
function icalText($s) {
    return str_replace(['\\', ';', ',', "\n"], ['\\\\', '\;', '\,', '\n'], (string)$s);
}

// Fold one content line at 75 octets (RFC 5545 §3.1): each continuation starts with a space,
// which counts toward its 75, and a UTF-8 character is never split. Returns the line with CRLF.
function icalFold($line) {
    $out = ''; $cur = '';
    $chars = preg_split('//u', $line, -1, PREG_SPLIT_NO_EMPTY);
    foreach ($chars === false ? str_split($line) : $chars as $ch) {
        if (strlen($cur) + strlen($ch) > 75) { $out .= $cur . "\r\n"; $cur = ' '; }
        $cur .= $ch;
    }
    return $out . $cur . "\r\n";
}

// When a booking that starts at $h:$mi on $date (digits, dashes optional) ends: two hours
// later, rolling over midnight. Returns [Ymd, H:i:s].
function bookingEnd($date, $h, $mi) {
    $d  = preg_replace('/[^0-9]/', '', $date);
    $ts = gmmktime($h + 2, $mi, 0, (int)substr($d, 4, 2), (int)substr($d, 6, 2), (int)substr($d, 0, 4));
    return [gmdate('Ymd', $ts), gmdate('H:i:s', $ts)];
}

// $zone is SITE_CONFIG.timezone (B19). Known, a timed booking is written in UTC, which every
// calendar places correctly; unknown (''), it is a floating time the calendar reads as its own.
// Repeat visits (B31): the RRULE for one of the three allowed values, '' for anything else.
// The series is open-ended; the operator ends it in their calendar.
function repeatRule($repeat) {
    $rules = ['weekly' => 'FREQ=WEEKLY', 'fortnightly' => 'FREQ=WEEKLY;INTERVAL=2', 'monthly' => 'FREQ=MONTHLY'];
    return is_string($repeat) && isset($rules[$repeat]) ? 'RRULE:' . $rules[$repeat] : '';
}

// When a booking takes place, as [start hour, start minute, end hour, end minute], or null for an
// all-day event. A valid 'time' wins (the end is null: two hours later); else a part-day booking
// (B32) runs over its 'partHours' (['HH:MM', 'HH:MM'], set from the site config, start before end).
function bookingSpan($booking) {
    $time = trim((string)($booking['time'] ?? ''));
    if ($time && preg_match('/^(\d{1,2}):(\d{2})$/', $time, $m)) return [(int)$m[1], (int)$m[2], null, null];
    $ph = $booking['partHours'] ?? null;
    if (is_array($ph) && count($ph) === 2 && is_string($ph[0] ?? null) && is_string($ph[1] ?? null)
        && preg_match('/^(\d{2}):(\d{2})$/', $ph[0], $a) && preg_match('/^(\d{2}):(\d{2})$/', $ph[1], $b)
        && (int)$a[1] * 60 + (int)$a[2] < (int)$b[1] * 60 + (int)$b[2] && (int)$b[1] < 24) {
        return [(int)$a[1], (int)$a[2], (int)$b[1], (int)$b[2]];
    }
    return null;
}

function makeIcal($booking, $zone = '') {
    $uid  = uniqid('hp-', true) . '@' . substr(hp_mail_from(), strlen('noreply@'));
    $now  = gmdate('Ymd\THis\Z');
    $date = preg_replace('/[^0-9]/', '', $booking['date'] ?: date('Y-m-d'));
    $name = icalText($booking['name']    ?: 'Client');
    $svc  = icalText($booking['service'] ?: 'Booking');

    $span = bookingSpan($booking);
    if ($span) {
        [$h, $mi, $eh, $emi] = $span;
        $known = is_string($zone) && in_array($zone, timezone_identifiers_list(), true);
        $local = $known ? DateTimeImmutable::createFromFormat('!YmdHi', $date . sprintf('%02d%02d', $h, $mi), new DateTimeZone($zone)) : false;
        if ($local) {
            $utc     = $local->setTimezone(new DateTimeZone('UTC'));
            $dtstart = 'DTSTART:' . $utc->format('Ymd\THis\Z');
            $end     = $eh === null ? $utc->modify('+2 hours')
                : DateTimeImmutable::createFromFormat('!YmdHi', $date . sprintf('%02d%02d', $eh, $emi), new DateTimeZone($zone))->setTimezone(new DateTimeZone('UTC'));
            $dtend   = 'DTEND:' . $end->format('Ymd\THis\Z');
        } else {
            $dtstart = "DTSTART:{$date}T" . sprintf('%02d%02d00', $h, $mi);
            if ($eh === null) {
                [$endDate, $endTime] = bookingEnd($date, $h, $mi);
                $dtend = "DTEND:{$endDate}T" . str_replace(':', '', $endTime);
            } else {
                $dtend = "DTEND:{$date}T" . sprintf('%02d%02d00', $eh, $emi);
            }
        }
    } else {
        $nextDay = date('Ymd', strtotime(($booking['date'] ?: 'today') . ' +1 day'));
        $dtstart = "DTSTART;VALUE=DATE:{$date}";
        $dtend   = "DTEND;VALUE=DATE:{$nextDay}";
    }

    $lines = ["Client: {$booking['name']}"];
    if (!empty($booking['email'])) $lines[] = "Email: {$booking['email']}";
    if (!empty($booking['phone'])) $lines[] = "Phone: {$booking['phone']}";
    if (!empty($booking['notes'])) $lines[] = "Notes: {$booking['notes']}";
    $desc = icalText(implode("\n", $lines));

    $props = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GroveMinder//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
              'BEGIN:VEVENT', "UID:{$uid}", "DTSTAMP:{$now}", $dtstart, $dtend, repeatRule($booking['repeat'] ?? ''), "SUMMARY:{$svc} — {$name}",
              "DESCRIPTION:{$desc}", 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR'];
    $props = array_values(array_filter($props, 'strlen'));   // no RRULE line for a one-off
    return implode('', array_map('icalFold', $props));
}

// ── Email ──────────────────────────────────────────────────────────────────────

function pushEmail($to, $booking, $ical) {
    $to = filter_var($to, FILTER_VALIDATE_EMAIL) ?: '';
    if (!$to) return ['ok'=>false,'error'=>'No email address configured'];
    $when    = $booking['date'] . ($booking['time'] ? ' at ' . $booking['time']
        : (($booking['part'] ?? '') === 'am' ? ' (morning)' : (($booking['part'] ?? '') === 'pm' ? ' (afternoon)' : '')));
    $subject = '=?UTF-8?B?' . base64_encode(hp_one_line("Booking confirmed: {$booking['service']} — {$booking['name']} on {$when}")) . '?=';
    $boundary = md5(uniqid());
    $from    = hp_mail_from();

    $plain  = "Booking confirmed.\n\nClient: {$booking['name']}\nService: {$booking['service']}\nDate: {$when}\n";
    if ($booking['email']) $plain .= "Email: {$booking['email']}\n";
    if ($booking['phone']) $plain .= "Phone: {$booking['phone']}\n";
    if ($booking['notes']) $plain .= "Notes: {$booking['notes']}\n";
    $plain .= "\nOpen the attached .ics file to add this to your calendar.";

    $headers = "From: {$from}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"{$boundary}\"";
    $body    = "--{$boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{$plain}\r\n";
    $body   .= "--{$boundary}\r\nContent-Type: text/calendar; charset=utf-8; method=PUBLISH\r\nContent-Disposition: attachment; filename=\"booking.ics\"\r\n\r\n{$ical}\r\n";
    $body   .= "--{$boundary}--";

    $ok = @mail($to, $subject, $body, $headers);
    return $ok ? ['ok'=>true] : ['ok'=>false,'error'=>'mail() failed — check PHP mail configuration on your server'];
}

// The browser never chooses where the .ics goes; a posted cal.email is ignored.
// In order: `email` in the server calendar file, the address saved in Settings
// (private/calendar, read with the admin's own token), then the contact email in
// config/settings. '' when none is set, null when Firestore could not be read.
function calPushRecipient($secrets, $token) {
    $valid = function ($v) { return is_string($v) ? (filter_var(trim($v), FILTER_VALIDATE_EMAIL) ?: '') : ''; };
    if (is_array($secrets) && ($to = $valid($secrets['email'] ?? null)) !== '') return $to;
    [$code, $saved] = hp_fs_get('private/calendar', $token);
    if ($code === 200 && ($to = $valid($saved['email'] ?? null)) !== '') return $to;
    if ($code !== 200 && $code !== 404) return null;
    $settings = hp_public_settings();
    return $settings === null ? null : $valid($settings['email'] ?? null);
}

// ── CalDAV ─────────────────────────────────────────────────────────────────────

$noCaldavLogin = 'No CalDAV username or password. Add them in Settings, or in the server calendar file.';

// B41: true when the password may go only to the exact host of the CalDAV address, never
// to a sibling under its domain (a provider that gives each customer a subdomain). Set
// from caldavExactHost in the server calendar file or the saved settings; it only tightens.
$caldavExactHost = false;

const CALDAV_MAX_BYTES = 1048576;
const CALDAV_MAX_REDIRECTS = 3;

// One CalDAV request. Every address the host resolves to must be public, and the
// request is pinned to the one checked. Redirects are followed by hand (up to 3),
// and each hop must stay on the host of the first URL (or under its registrable
// domain) and pass the same address check, so the password only goes to a host
// the operator named. Replies are capped at 1 MB.
function caldavRequest($method, $url, $user, $pass, $body = null, $extraHeaders = []) {
    $hasType = (bool)preg_grep('/^Content-Type:/i', $extraHeaders);
    $headers = array_merge($hasType ? [] : ['Content-Type: application/xml; charset=utf-8'], $extraHeaders);
    if ($body !== null) $headers[] = 'Content-Length: ' . strlen($body);
    $first = parse_url($url);
    $configuredHost = (string)($first['host'] ?? '');

    for ($hop = 0; $hop <= CALDAV_MAX_REDIRECTS; $hop++) {
        $p = parse_url($url);
        if (!preg_match('#^https://#i', $url) || !$p || empty($p['host']) || isset($p['user']) || isset($p['pass'])) {
            return ['body'=>'', 'code'=>0, 'error'=>'The calendar address must start with https://'];
        }
        if (!caldavHostAllowed($p['host'], $configuredHost)) {
            return ['body'=>'', 'code'=>0, 'error'=>'The CalDAV server redirected to a different host, so your password was not sent there.'];
        }
        $ips = gm_resolve_host($p['host']);
        if (!$ips) return ['body'=>'', 'code'=>0, 'error'=>'Could not find that calendar address.'];
        foreach ($ips as $ip) {
            if (!gm_ip_is_public($ip)) return ['body'=>'', 'code'=>0, 'error'=>'That calendar address points to a private or internal network, so it cannot be used.'];
        }
        $r = caldavHop($method, $url, $p, $ips[0], $headers, $user, $pass, $body);
        if ($r['toobig']) return ['body'=>'', 'code'=>$r['code'], 'error'=>'The CalDAV reply was larger than 1 MB, so it was not read.'];
        if ($r['code'] >= 300 && $r['code'] < 400 && $r['location'] !== '') {
            try { $url = absoluteUrl($r['location'], $url); }
            catch (RuntimeException $e) { return ['body'=>'', 'code'=>0, 'error'=>'The CalDAV server redirected to a different host, so your password was not sent there.']; }
            continue;   // the next hop sends the same method, headers and body again
        }
        return ['body'=>$r['body'], 'code'=>$r['code'], 'error'=>$r['error']];
    }
    return ['body'=>'', 'code'=>0, 'error'=>'The CalDAV server redirected too many times.'];
}

// One hop of caldavRequest(): HTTPS only, pinned to $ip (already checked), no proxy,
// reply capped at 1 MB, redirects never followed by libcurl. B42: libcurl's own
// follow drops a PUT body on a redirect but keeps our Content-Length header, so the
// server waits for a body that never comes. caldavRequest() follows by hand and sends
// the body again on every hop instead. Split out so a test can stand in for it.
function caldavHop($method, $url, $p, $ip, $headers, $user, $pass, $body) {
    $host = trim($p['host'], '[]');
    $port = $p['port'] ?? 443;
    $location = '';
    $limit = CALDAV_MAX_BYTES; $got = 0; $toobig = false; $buf = '';
    $ch = curl_init($url);
    $opts = [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_USERPWD        => "{$user}:{$pass}",
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROXY          => '',
        CURLOPT_PROTOCOLS      => CURLPROTO_HTTPS,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_TIMEOUT        => 15,
        CURLOPT_WRITEFUNCTION  => function ($c, $chunk) use (&$got, &$toobig, &$buf, $limit) {
            $got += strlen($chunk);
            if ($got > $limit) { $toobig = true; $buf = ''; return 0; }
            $buf .= $chunk;
            return strlen($chunk);
        },
        CURLOPT_HEADERFUNCTION => function ($c, $line) use (&$location) {
            if (stripos($line, 'location:') === 0) $location = trim(substr($line, 9));
            return strlen($line);
        },
    ];
    if (!filter_var($host, FILTER_VALIDATE_IP)) {
        $opts[CURLOPT_RESOLVE] = ["{$host}:{$port}:" . (strpos($ip, ':') !== false ? "[{$ip}]" : $ip)];
    }
    curl_setopt_array($ch, $opts);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);
    return ['code'=>$code, 'body'=>$buf, 'location'=>$location, 'toobig'=>$toobig, 'error'=>$err];
}

function xpathFor($xml, $ns) {
    libxml_use_internal_errors(true);
    $dom = new DOMDocument();
    $dom->loadXML((string)$xml !== '' ? $xml : '<x/>');   // a failed request has no body
    $xpath = new DOMXPath($dom);
    foreach ($ns as $prefix => $uri) $xpath->registerNamespace($prefix, $uri);
    return $xpath;
}

function xpathQuery($xml, $ns, $query) {
    return xpathFor($xml, $ns)->query($query);
}

// Checks a PROPFIND response; returns an error result, or null when it is fine.
function caldavStepError($resp) {
    if ($resp['error'])    return ['ok'=>false,'error'=>$resp['error']];
    if ($resp['code']==401) return ['ok'=>false,'error'=>'Unauthorized — check your username and password'];
    if ($resp['code'] < 200 || $resp['code'] >= 400) return ['ok'=>false,'error'=>"Server returned HTTP {$resp['code']}"];
    return null;
}

// The last two labels of a host name (caldav.icloud.com → icloud.com).
function caldavRegistrableDomain($host) {
    $labels = explode('.', strtolower(rtrim((string)$host, '.')));
    // co.uk, com.au and the like: a two-letter country code under a generic second level
    $n = count($labels);
    $three = $n >= 3 && strlen($labels[$n - 1]) === 2 && in_array($labels[$n - 2], ['co', 'com', 'net', 'org', 'gov', 'edu', 'ac'], true);
    return implode('.', array_slice($labels, $three ? -3 : -2));
}

// Credentials may go to the configured CalDAV host, or to a host under its
// registrable domain (iCloud moves from caldav.icloud.com to pNN-caldav.icloud.com),
// unless $caldavExactHost asks for the exact host only (B41).
function caldavHostAllowed($host, $configuredHost) {
    $host = strtolower(rtrim((string)$host, '.'));
    $conf = strtolower(rtrim((string)$configuredHost, '.'));
    if ($host === '' || $conf === '') return false;
    if ($host === $conf) return true;
    if (($GLOBALS['caldavExactHost'] ?? false) === true) return false;
    if (filter_var($conf, FILTER_VALIDATE_IP) || filter_var(trim($conf, '[]'), FILTER_VALIDATE_IP)) return false;
    $suffix = '.' . caldavRegistrableDomain($conf);
    return strlen($host) > strlen($suffix) && substr($host, -strlen($suffix)) === $suffix;
}

// Turns an href from a CalDAV response into an https URL on the configured host
// (or its registrable domain). Anything else throws: the password is never sent there.
function absoluteUrl($href, $baseUrl) {
    $href = trim($href);
    $p = parse_url($baseUrl);
    if (!$p || empty($p['host'])) throw new RuntimeException('The CalDAV address is not valid.');
    $origin = 'https://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '');
    if (preg_match('#^[a-z][a-z0-9+.-]*:#i', $href))  $abs = $href;
    elseif (strpos($href, '//') === 0)                $abs = 'https:' . $href;
    elseif ($href !== '' && $href[0] === '/')         $abs = $origin . $href;
    else                                              $abs = $origin . '/' . $href;

    $q = parse_url($abs);
    $ok = !preg_match('/[\x00-\x20\x7f]/', $abs) && $q && strtolower($q['scheme'] ?? '') === 'https' && !empty($q['host'])
        && !isset($q['user']) && !isset($q['pass']) && caldavHostAllowed($q['host'], $p['host']);
    if (!$ok) throw new RuntimeException('The CalDAV server pointed to an address on a different host, so your password was not sent there.');
    return $abs;
}

function discoverCaldav($url, $user, $pass) {
    if ($user === '' || $pass === '') return ['ok'=>false,'error'=>$GLOBALS['noCaldavLogin']];
    try {
        return discoverCaldavSteps($url, $user, $pass);
    } catch (RuntimeException $e) {
        return ['ok'=>false,'error'=>$e->getMessage()];
    } catch (Throwable $e) {
        return ['ok'=>false,'error'=>'The CalDAV server sent a reply that could not be read.'];
    }
}

function discoverCaldavSteps($url, $user, $pass) {
    $url = rtrim($url, '/') . '/';
    $ns  = ['D'=>'DAV:', 'C'=>'urn:ietf:params:xml:ns:caldav'];

    // Step 1 — find principal
    $xml  = '<?xml version="1.0"?><D:propfind xmlns:D="DAV:"><D:prop><D:current-user-principal/></D:prop></D:propfind>';
    $resp = caldavRequest('PROPFIND', $url, $user, $pass, $xml, ['Depth: 0']);
    if ($e = caldavStepError($resp)) return $e;

    $nodes = xpathQuery($resp['body'], $ns, '//D:current-user-principal/D:href');
    if (!$nodes->length) return ['ok'=>false,'error'=>'Could not find principal in server response'];
    $principalUrl = absoluteUrl(trim($nodes->item(0)->textContent), $url);

    // Step 2 — find calendar home
    $xml  = '<?xml version="1.0"?><D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-home-set/></D:prop></D:propfind>';
    $resp = caldavRequest('PROPFIND', $principalUrl, $user, $pass, $xml, ['Depth: 0']);
    if ($e = caldavStepError($resp)) return $e;
    $nodes = xpathQuery($resp['body'], $ns, '//C:calendar-home-set/D:href');
    if (!$nodes->length) return ['ok'=>false,'error'=>'Could not find calendar home'];
    $homeUrl = absoluteUrl(trim($nodes->item(0)->textContent), $url);

    // Step 3 — list calendars
    $xml  = '<?xml version="1.0"?><D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><D:displayname/><D:resourcetype/></D:prop></D:propfind>';
    $resp = caldavRequest('PROPFIND', $homeUrl, $user, $pass, $xml, ['Depth: 1']);
    if ($e = caldavStepError($resp)) return $e;

    $xpath = xpathFor($resp['body'], $ns);

    $calendars = [];
    foreach ($xpath->query('//D:response') as $r) {
        if (!$xpath->query('D:propstat/D:prop/D:resourcetype/C:calendar', $r)->length) continue;
        $nameNodes = $xpath->query('D:propstat/D:prop/D:displayname', $r);
        $hrefNodes = $xpath->query('D:href', $r);
        $name = $nameNodes->length ? trim($nameNodes->item(0)->textContent) : 'Unnamed';
        $href = $hrefNodes->length ? trim($hrefNodes->item(0)->textContent) : '';
        if ($href) $calendars[] = ['name' => $name, 'url' => absoluteUrl($href, $url)];
    }

    return ['ok'=>true, 'calendars'=>$calendars];
}

function pushCaldav($url, $user, $pass, $ical) {
    if ($user === '' || $pass === '') return ['ok'=>false,'error'=>$GLOBALS['noCaldavLogin']];
    $uid = 'hp-' . bin2hex(random_bytes(8));
    $url = rtrim($url, '/') . "/{$uid}.ics";
    $resp = caldavRequest('PUT', $url, $user, $pass, $ical, ['Content-Type: text/calendar; charset=utf-8']);
    if ($resp['error']) return ['ok'=>false,'error'=>$resp['error']];
    if ($resp['code'] < 200 || $resp['code'] >= 300) return ['ok'=>false,'error'=>"CalDAV returned HTTP {$resp['code']}"];
    return ['ok'=>true];
}

// ── Google Calendar ────────────────────────────────────────────────────────────

// One POST to Google's token endpoint. Split out so a test can stand in for it.
function googleTokenRequest($jwt) {
    $ch = curl_init('https://oauth2.googleapis.com/token');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => http_build_query(['grant_type'=>'urn:ietf:params:oauth:grant-type:jwt-bearer','assertion'=>$jwt]),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
    ]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);
    return ['body'=>$body, 'code'=>$code, 'error'=>$err];
}

// Returns ['token' => ...] or ['error' => the reason Google (or curl) gave].
function getGoogleToken($sa) {
    $now     = time();
    $header  = b64url(json_encode(['alg'=>'RS256','typ'=>'JWT']));
    $payload = b64url(json_encode([
        'iss'   => $sa['client_email'] ?? '',
        'scope' => 'https://www.googleapis.com/auth/calendar',
        'aud'   => 'https://oauth2.googleapis.com/token',
        'iat'   => $now,
        'exp'   => $now + 3600,
    ]));
    $data = "{$header}.{$payload}";
    $key  = openssl_pkey_get_private($sa['private_key'] ?? '');
    if (!$key) return ['error'=>'The service account private key is not valid'];
    openssl_sign($data, $sig, $key, 'SHA256');

    $r = googleTokenRequest("{$data}." . b64url($sig));
    if ($r['error']) return ['error'=>$r['error']];
    $j = json_decode((string)$r['body'], true);
    if (is_array($j) && !empty($j['access_token'])) return ['token'=>$j['access_token']];
    $why = is_array($j) ? ($j['error_description'] ?? $j['error'] ?? '') : '';
    return ['error'=>is_string($why) && $why !== '' ? $why : "HTTP {$r['code']}"];
}

// SITE_CONFIG.timezone ($zone, already checked by hp_site_config), when set, wins over the
// zone the admin's browser sent in $booking['timezone'] (B19).
function withSiteZone($booking, $zone) {
    if ($zone !== '') $booking['timezone'] = $zone;
    return $booking;
}

// The event Google is sent. A timed booking is placed in $booking['timezone'] when that
// is a real zone name (SITE_CONFIG.timezone when set, else the admin browser's), else America/New_York.
function googleEventBody($booking) {
    $date = $booking['date'] ?: date('Y-m-d');

    $span = bookingSpan($booking);
    if ($span) {
        [$h, $mi, $eh, $emi] = $span;
        $tz = $booking['timezone'] ?? '';
        if (!is_string($tz) || !in_array($tz, timezone_identifiers_list(), true)) $tz = 'America/New_York';
        $start = ['dateTime' => "{$date}T" . sprintf('%02d:%02d:00', $h, $mi), 'timeZone' => $tz];
        if ($eh === null) {
            [$ed, $et] = bookingEnd($date, $h, $mi);
            $end = ['dateTime' => substr($ed, 0, 4) . '-' . substr($ed, 4, 2) . '-' . substr($ed, 6, 2) . "T{$et}", 'timeZone' => $tz];
        } else {
            $end = ['dateTime' => "{$date}T" . sprintf('%02d:%02d:00', $eh, $emi), 'timeZone' => $tz];   // B32 part-day
        }
    } else {
        $start = ['date' => $date];
        $end   = ['date' => date('Y-m-d', strtotime("$date +1 day"))];
    }

    $desc  = implode("
", array_filter([
        "Client: {$booking['name']}",
        !empty($booking['email']) ? "Email: {$booking['email']}" : null,
        !empty($booking['phone']) ? "Phone: {$booking['phone']}" : null,
        !empty($booking['notes']) ? "Notes: {$booking['notes']}" : null,
    ]));
    $event = ['summary' => "{$booking['service']} — {$booking['name']}", 'description' => $desc, 'start' => $start, 'end' => $end];
    $rule  = repeatRule($booking['repeat'] ?? '');
    if ($rule !== '') $event['recurrence'] = [$rule];   // B31
    return $event;
}

function pushGoogle($saJson, $calId, $booking) {
    $sa = json_decode($saJson, true);
    if (!$sa || empty($sa['private_key'])) return ['ok'=>false,'error'=>'Invalid service account JSON'];

    $t = getGoogleToken($sa);
    if (empty($t['token'])) return ['ok'=>false,'error'=>'Could not obtain Google access token: ' . ($t['error'] ?? 'unknown error') . ' (check the service account JSON and that the Calendar API is enabled)'];
    $token = $t['token'];

    $event = googleEventBody($booking);

    $url = 'https://www.googleapis.com/calendar/v3/calendars/' . urlencode($calId ?: 'primary') . '/events';
    $ch  = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => json_encode($event),
        CURLOPT_HTTPHEADER     => ["Authorization: Bearer {$token}", 'Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
    ]);
    $resp = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);
    if ($err)  return ['ok'=>false,'error'=>$err];
    if ($code !== 200 && $code !== 201) {
        $msg = json_decode($resp, true)['error']['message'] ?? "HTTP $code";
        return ['ok'=>false,'error'=>$msg];
    }
    return ['ok'=>true];
}

// ── Server-side credentials ────────────────────────────────────────────────────

// Optional file outside the web root, so the browser never holds the calendar
// credentials. It returns an array: googleJson, caldavUser, caldavPass and,
// optionally, caldavUrl. See groveminder-secrets/calendar.php.example.
function calendarSecretsFile() {
    return dirname(__DIR__) . '/groveminder-secrets/calendar.php';
}

// null when there is no file. Otherwise the array it returns, or ['error' => ...].
function loadCalendarSecrets($file) {
    if (!is_file($file)) return null;
    try {
        $s = (static function ($f) { return include $f; })($file);
    } catch (Throwable $e) {
        return ['error' => 'The server calendar file could not be read.'];
    }
    return is_array($s) ? $s : ['error' => 'The server calendar file must return an array.'];
}

// When the file exists it wins: credentials sent in the request are dropped.
function applyCalendarSecrets($cal, $secrets) {
    foreach (['googleJson', 'caldavUser', 'caldavPass'] as $k) {
        unset($cal[$k]);
        if (isset($secrets[$k])) $cal[$k] = is_array($secrets[$k]) ? json_encode($secrets[$k]) : (string)$secrets[$k];
    }
    return $cal;
}

// ── Router ─────────────────────────────────────────────────────────────────────

if (!is_array($cal)) $cal = [];
$caldavExactHost = ($cal['caldavExactHost'] ?? false) === true;
$secrets = loadCalendarSecrets(calendarSecretsFile());
if ($secrets !== null) {
    if (isset($secrets['error'])) { echo json_encode(['ok'=>false,'error'=>$secrets['error']]); exit; }
    $cal = applyCalendarSecrets($cal, $secrets);
    if (($secrets['caldavExactHost'] ?? false) === true) $caldavExactHost = true;   // B41: the file can turn it on, never off
    $noCaldavLogin = 'No CalDAV username or password in the server calendar file. While that file exists, logins typed in Settings are ignored.';
    // A CalDAV address set in the file pins where the password can go: the request
    // may only name a host under the same domain (or leave the address out).
    $fixed = (string)($secrets['caldavUrl'] ?? '');
    // A server-held password never goes to a browser-chosen host.
    if ($fixed === '' && (string)($secrets['caldavPass'] ?? '') !== '' && in_array($method, ['caldav', 'caldav_discover'], true)) {
        hp_json(['ok'=>false,'error'=>'Set caldavUrl in the server calendar file'], 400);
    }
    if ($fixed !== '') {
        $req = (string)($cal['caldavUrl'] ?? '');
        if ($req === '') $cal['caldavUrl'] = $fixed;
        elseif (!caldavHostAllowed(parse_url($req, PHP_URL_HOST), parse_url($fixed, PHP_URL_HOST))) {
            echo json_encode(['ok'=>false,'error'=>'That CalDAV address is not on the host set in the server calendar file.']);
            exit;
        }
    }
}

$siteZone = hp_site_config()['timezone'];
$booking  = withSiteZone($booking, $siteZone);

$ical = makeIcal($booking, $siteZone);

switch ($method) {
    case 'email':
        $to = calPushRecipient($secrets, $adminToken);
        echo json_encode($to === null ? ['ok'=>false,'error'=>'Could not read the saved settings. Try again in a moment.'] : pushEmail($to, $booking, $ical));
        break;

    case 'caldav':
        echo json_encode(pushCaldav($cal['caldavUrl'] ?? '', $cal['caldavUser'] ?? '', $cal['caldavPass'] ?? '', $ical));
        break;

    case 'caldav_discover':
        echo json_encode(discoverCaldav($cal['caldavUrl'] ?? 'https://caldav.icloud.com/', $cal['caldavUser'] ?? '', $cal['caldavPass'] ?? ''));
        break;

    case 'google':
        echo json_encode(pushGoogle($cal['googleJson'] ?? '', $cal['googleCalId'] ?? 'primary', $booking));
        break;

    default:
        echo json_encode(['ok'=>true,'skipped'=>true]);
}
