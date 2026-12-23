<?php
// ─────────────────────────────────────────────────────────────────────────────
// hp-lib.php — shared helpers for the PHP endpoints. Not an endpoint itself.
// ─────────────────────────────────────────────────────────────────────────────

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) { http_response_code(404); exit; }

// ── Site config ───────────────────────────────────────────────────────────────
// Reads the few values the server needs straight out of site-config.js, so that
// file stays the only one to edit for a new site.
function hp_site_config() {
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $js  = @file_get_contents(__DIR__ . '/site-config.js') ?: '';
    $js  = preg_replace('~^\s*//.*$~m', '', $js);   // a commented-out line must not win
    $get = function ($key) use ($js) {
        return preg_match('/\b' . $key . ':\s*(["\'])((?:\\\\.|(?!\1).)*)\1/', $js, $m) ? stripslashes($m[2]) : '';
    };
    // siteUrl: the public address, for links in the operator's mail. One https:// address,
    // no spaces, control characters, quotes or angle brackets, at most 300 characters,
    // and a trailing slash. Anything else is '' (no link). Never taken from the request.
    $siteUrl = $get('siteUrl');
    if (strlen($siteUrl) > 300 || !preg_match('~^https://[^\s\x00-\x1f\x7f"\'<>\\\\]+$~', $siteUrl)
        || !filter_var($siteUrl, FILTER_VALIDATE_URL)) $siteUrl = '';
    elseif (substr($siteUrl, -1) !== '/') $siteUrl .= '/';
    // timezone: the operator's IANA zone (e.g. "America/Chicago") for calendar events and the
    // reminder timer's 09:00. Only a name PHP knows; anything else is '' (each caller's fallback).
    $timezone = $get('timezone');
    if (!in_array($timezone, timezone_identifiers_list(), true)) $timezone = '';
    return $cfg = [
        'siteUrl'   => $siteUrl,
        'projectId' => $get('projectId'),
        'siteName'  => $get('siteName'),
        'mailDomain' => $get('mailDomain'),
        'replyWindow' => $get('replyWindow'),
        'cancellationPolicy' => $get('cancellationPolicy'),
        'depositNote' => $get('depositNote'),
        'googleReviewUrl' => $get('googleReviewUrl'),
        'timezone' => $timezone,
        'dayParts' => gm_day_parts($js),
    ];
}

// B32: SITE_CONFIG.dayParts, the hours of a morning and an afternoon booking, e.g.
// dayParts: { am: ['08:00', '12:00'], pm: ['12:30', '17:30'] }. Each part is two 'H:MM' or
// 'HH:MM' times, start before end, within one day; a part that is missing or malformed keeps
// its default (09:00-12:00, 13:00-17:00). Returns ['am' => [start, end], 'pm' => [start, end]].
function gm_day_parts($js) {
    $out = ['am' => ['09:00', '12:00'], 'pm' => ['13:00', '17:00']];
    if (!is_string($js) || !preg_match('/\bdayParts\s*:\s*\{([^{}]*)\}/', $js, $m)) return $out;
    foreach (['am', 'pm'] as $p) {
        if (!preg_match('/(?<![\w$])(["\']?)' . $p . '\1\s*:\s*\[\s*(["\'])(\d{1,2}):(\d{2})\2\s*,\s*(["\'])(\d{1,2}):(\d{2})\5\s*,?\s*\]/', $m[1], $x)) continue;
        [$sh, $sm, $eh, $em] = [(int)$x[3], (int)$x[4], (int)$x[6], (int)$x[7]];
        if ($sh > 23 || $sm > 59 || $eh > 23 || $em > 59 || $sh * 60 + $sm >= $eh * 60 + $em) continue;
        $out[$p] = [sprintf('%02d:%02d', $sh, $sm), sprintf('%02d:%02d', $eh, $em)];
    }
    return $out;
}

// ── Responses / requests ──────────────────────────────────────────────────────
function hp_json($data, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    echo json_encode($data);
    exit;
}

function hp_require_post() {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') hp_json(['ok' => false, 'error' => 'Method not allowed'], 405);
}

function hp_input() {
    $raw = file_get_contents('php://input', false, null, 0, 65536);
    $in  = json_decode($raw, true);
    if (!is_array($in)) hp_json(['ok' => false, 'error' => 'Invalid JSON'], 400);
    return $in;
}

// Strip CR/LF so a value can't add extra headers to an email
function hp_one_line($s, $max = 200) {
    $s = preg_replace('/[\r\n\t\x00-\x1F\x7F]+/', ' ', is_scalar($s) ? (string)$s : '');
    return mb_substr(trim($s), 0, $max);
}

// Keep newlines, drop other control characters
function hp_multi_line($s, $max = 2000) {
    $s = preg_replace('/[\x00-\x09\x0B-\x1F\x7F]+/', '', str_replace("\r\n", "\n", is_scalar($s) ? (string)$s : ''));
    return mb_substr(trim($s), 0, $max);
}

// The mail domain comes from mailDomain in site-config.js. SERVER_NAME is only a
// fallback: with Apache's default UseCanonicalName Off it is the client's Host header.
function hp_mail_from() {
    $host = hp_site_config()['mailDomain'];
    if (!preg_match('/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i', $host)) {
        $host = preg_replace('/[^a-z0-9.-]/i', '', $_SERVER['SERVER_NAME'] ?? '');
        $host = preg_replace('/^www\./i', '', $host) ?: 'localhost';
    }
    return 'noreply@' . strtolower($host);
}

// ── HTTP ──────────────────────────────────────────────────────────────────────
// One https request (B45: shared by hp_http() and the Google calls in cal-push.php).
// Returns ['code' => HTTP status or 0, 'body' => text ('' on failure), 'error' => curl's reason or ''].
// Not for the IP-pinned fetches (gm_curl_fetch, caldavHop), which set their own options.
function hp_curl($method, $url, $headers = [], $body = null, $timeout = 10) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => $timeout,
        CURLOPT_PROTOCOLS      => CURLPROTO_HTTPS,
    ]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    $resp = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);
    return ['code' => $code, 'body' => $resp === false ? '' : $resp, 'error' => $err];
}

function hp_http($method, $url, $headers = [], $body = null, $timeout = 10) {
    $r = hp_curl($method, $url, $headers, $body, $timeout);
    return [$r['code'], $r['body']];
}

// ── Firestore (REST) ──────────────────────────────────────────────────────────
// Turns Firestore's typed JSON ({"stringValue": "x"}, ...) into plain PHP values
function hp_fs_value($v) {
    if (!is_array($v)) return null;
    if (array_key_exists('stringValue',  $v)) return $v['stringValue'];
    if (array_key_exists('integerValue', $v)) return (int)$v['integerValue'];
    if (array_key_exists('doubleValue',  $v)) return (float)$v['doubleValue'];
    if (array_key_exists('booleanValue', $v)) return (bool)$v['booleanValue'];
    if (array_key_exists('nullValue',    $v)) return null;
    if (array_key_exists('timestampValue', $v)) return $v['timestampValue'];
    if (array_key_exists('arrayValue',   $v)) return array_map('hp_fs_value', $v['arrayValue']['values'] ?? []);
    if (array_key_exists('mapValue',     $v)) return hp_fs_fields($v['mapValue']['fields'] ?? []);
    return null;
}

function hp_fs_fields($fields) {
    $out = [];
    foreach ($fields as $k => $v) $out[$k] = hp_fs_value($v);
    return $out;
}

// Reads one document. $idToken is the signed-in user's Firebase ID token, if any.
// Returns [httpCode, fieldsArray|null].
function hp_fs_get($path, $idToken = null) {
    $pid = hp_site_config()['projectId'];
    $url = "https://firestore.googleapis.com/v1/projects/{$pid}/databases/(default)/documents/{$path}";
    $headers = $idToken ? ["Authorization: Bearer {$idToken}"] : [];
    // Pass on the page's App Check token (site-core.js adds it to .php requests),
    // so these reads still work once App Check is enforced for Firestore.
    $appCheck = $_SERVER['HTTP_X_FIREBASE_APPCHECK'] ?? '';
    if (preg_match('/^[A-Za-z0-9._-]{1,4096}$/', $appCheck)) $headers[] = "X-Firebase-AppCheck: {$appCheck}";
    [$code, $body] = hp_http('GET', $url, $headers);
    if ($code !== 200) return [$code, null];
    $doc = json_decode($body, true);
    return [$code, hp_fs_fields($doc['fields'] ?? [])];
}

// Public site settings (contact email, email templates)
function hp_public_settings() {
    [$code, $fields] = hp_fs_get('config/settings');
    if ($code !== 200) return null;   // unreachable or refused: callers must not treat it as "no settings"
    return $fields ?: [];
}

// ── Admin check ───────────────────────────────────────────────────────────────
// The admin page sends the signed-in user's Firebase ID token in X-Firebase-Token
// (a custom header, because some hosts strip Authorization before PHP sees it).
// Firestore itself verifies the token's signature when we read admins/{uid} with
// it, and the security rules only let a user read their own admins entry — so a
// 200 means "valid token, and this user is on the admin list".
function hp_require_admin() {
    $token = trim($_SERVER['HTTP_X_FIREBASE_TOKEN'] ?? '');
    if (!$token || substr_count($token, '.') !== 2) hp_json(['ok' => false, 'error' => 'Please sign in again.'], 401);

    $payload = json_decode(base64_decode(strtr(explode('.', $token)[1], '-_', '+/')), true);
    $uid = is_array($payload) ? ($payload['user_id'] ?? $payload['sub'] ?? '') : '';
    if (!is_string($uid) || !preg_match('/^[A-Za-z0-9]{1,128}$/', $uid)) hp_json(['ok' => false, 'error' => 'Please sign in again.'], 401);

    [$code] = hp_fs_get('admins/' . $uid, $token);
    if ($code !== 200) hp_json(['ok' => false, 'error' => 'Not authorized.'], 403);
    return $token;
}

// ── Rate limiting ─────────────────────────────────────────────────────────────
// The rate-limit files live in a private folder: groveminder-data next to the
// site's folder when it can be created and written, or else a data/ folder inside
// the site. Both get an .htaccess that refuses downloads, because in a subfolder
// install the folder next to the site is inside the parent site's web root.
function hp_data_dir() {
    static $dir = null;
    if ($dir !== null) return $dir;
    $try = function ($path) {
        if (!is_dir($path)) @mkdir($path, 0700, true);
        if (!is_dir($path) || !is_writable($path)) return false;
        if (!is_file($path . '/.htaccess')) @file_put_contents($path . '/.htaccess', "Require all denied\n");
        return is_file($path . '/.htaccess');
    };
    foreach ([dirname(__DIR__) . '/groveminder-data', __DIR__ . '/data'] as $path) {
        if ($try($path)) return $dir = $path;
    }
    error_log('GroveMinder: no writable data folder (tried ' . dirname(__DIR__) . '/groveminder-data and ' . __DIR__ . '/data); shared rate limits will refuse requests');
    return $dir = '';
}

// B53: a random secret made once per data folder and mixed into every data file name, so a
// name can't be worked out from the site's path. It sits in a .php file that prints nothing
// if a server that ignores .htaccess serves it. '' (old-style names) if it can't be kept.
function hp_data_secret($dir) {
    static $cache = [];
    if (isset($cache[$dir])) return $cache[$dir];
    $file = $dir . '/install-secret.php';
    $read = function () use ($file) {
        return is_file($file) && preg_match("/'([0-9a-f]{32})'/", (string)@file_get_contents($file), $m) ? $m[1] : '';
    };
    $s = $read();
    if ($s === '') {
        $tmp = $file . '.' . getmypid() . '.tmp';
        if (@file_put_contents($tmp, "<?php return '" . bin2hex(random_bytes(16)) . "';\n") !== false) @rename($tmp, $file);
        @unlink($tmp);
        $s = $read();
        if ($s === '') error_log("GroveMinder: could not keep {$file}; data file names fall back to the site path alone");
        $root = realpath((string)($_SERVER['DOCUMENT_ROOT'] ?? ''));
        $real = realpath($dir);
        if ($root && $real && strpos($real . DIRECTORY_SEPARATOR, rtrim($root, '/\\') . DIRECTORY_SEPARATOR) === 0) {
            error_log("GroveMinder: the data folder {$real} is inside the web root; only .htaccess keeps it private, so check that this server honours it, or make a writable groveminder-data folder outside the web root");
        }
    }
    return $cache[$dir] = $s;
}

// The part of a data file name that is this site's own: two sites in one parent folder share groveminder-data.
function hp_site_tag($dir) {
    return substr(md5(hp_data_secret($dir) . '|' . __DIR__), 0, 16);
}

function hp_rl_path($dir, $bucket, $who) {
    return $dir . '/rl-' . md5(hp_data_secret($dir) . '|' . __DIR__ . '|' . $bucket . '|' . $who);
}

// Who a per-IP bucket belongs to (B48). An IPv6 address counts as its /64, the block one
// host is usually given, so one host can't take a fresh bucket per address. IPv4 (also
// when written as ::ffff:a.b.c.d) is the address itself.
function hp_client_key() {
    $ip  = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    $bin = strpos($ip, ':') !== false ? @inet_pton($ip) : false;
    if ($bin === false || strlen($bin) !== 16) return $ip;
    if (substr($bin, 0, 12) === str_repeat("\0", 10) . "\xff\xff") return inet_ntop(substr($bin, 12));
    return inet_ntop(substr($bin, 0, 8) . str_repeat("\0", 8)) . '/64';
}

// Sliding window kept in a small file per bucket. $perIp = false makes one
// shared bucket for everyone (a ceiling on total volume); $key picks another
// shared bucket, such as one per recipient. A per-IP bucket fails open if its
// file can't be used (rather than break the site). A shared bucket fails closed.
function hp_rate_limit($bucket, $max, $windowSec, $perIp = true, $key = null) {
    $who  = $key !== null ? (string)$key : ($perIp ? hp_client_key() : '*');
    $fail = $perIp && $key === null;
    $dir  = hp_data_dir();
    $fp   = $dir === '' ? false : @fopen(hp_rl_path($dir, $bucket, $who), 'c+');
    if (!$fp) {
        if ($fail === false) error_log("GroveMinder: shared rate-limit bucket '{$bucket}' failed closed (data folder '{$dir}' not usable)");
        return $fail;
    }
    if (!flock($fp, LOCK_EX)) { fclose($fp); return $fail; }
    $now  = time();
    $hits = array_filter(json_decode(stream_get_contents($fp), true) ?: [], function ($t) use ($now, $windowSec) {
        return $t > $now - $windowSec;
    });
    $allowed = count($hits) < $max;
    if ($allowed) $hits[] = $now;
    $saved = ftruncate($fp, 0) && rewind($fp) && fwrite($fp, json_encode(array_values($hits))) !== false;
    flock($fp, LOCK_UN);
    fclose($fp);
    return $saved ? $allowed : $fail;
}

// True when $ip is a public address. Refuses private, loopback, link-local,
// reserved and "this network" ranges, for IPv4 and IPv6, including IPv4 hidden
// inside an IPv6 address (::ffff:a.b.c.d, 64:ff9b::/96 and 2002::/16).
function gm_ip_is_public($ip) {
    $bin = @inet_pton((string)$ip);
    if ($bin === false) return false;
    if (strlen($bin) === 4) {
        $o = array_values(unpack('C4', $bin));
        if ($o[0] === 0 || $o[0] === 127) return false;                          // 0/8, 127/8
        if ($o[0] === 169 && $o[1] === 254) return false;                         // 169.254/16
        if ($o[0] === 100 && $o[1] >= 64 && $o[1] <= 127) return false;           // 100.64/10 shared
        if ($o[0] >= 224) return false;                                           // multicast, reserved, broadcast
        $n32 = ($o[0] << 24) | ($o[1] << 16) | ($o[2] << 8) | $o[3];
        foreach ([['192.0.0.0', 24], ['192.0.2.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['192.88.99.0', 24]] as $r) {   // IETF, documentation, benchmarking, 6to4 relay
            $mask = (0xffffffff << (32 - $r[1])) & 0xffffffff;
            if (($n32 & $mask) === (ip2long($r[0]) & $mask)) return false;
        }
        return (bool)filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
    }
    $b = array_values(unpack('C16', $bin));
    if ($bin === str_repeat("\0", 16) || $bin === str_repeat("\0", 15) . "\1") return false;   // ::, ::1
    if ($b[0] === 0xfe && ($b[1] & 0xc0) >= 0x80) return false;                 // fe80::/10 link-local, fec0::/10 site-local
    if (($b[0] & 0xfe) === 0xfc) return false;                                  // fc00::/7 unique local
    if ($b[0] === 0xff) return false;                                           // multicast
    $hx = bin2hex($bin);
    if (strncmp($hx, '0064ff9b0001', 12) === 0) return false;                     // 64:ff9b:1::/48 local-use NAT64
    if (strncmp($hx, '0100000000000000', 16) === 0) return false;                 // 100::/64 discard
    if (strncmp($hx, '200100', 6) === 0 || strncmp($hx, '200101', 6) === 0) return false;   // 2001::/23 IETF protocol assignments
    if (strncmp($hx, '20010db8', 8) === 0) return false;                          // 2001:db8::/32 documentation
    if (strncmp($hx, '3fff', 4) === 0 && hexdec($hx[4]) <= 0) return false;       // 3fff::/20 documentation
    $v4 = null;
    if (substr($bin, 0, 12) === str_repeat("\0", 10) . "\xff\xff") $v4 = substr($bin, 12);           // ::ffff:a.b.c.d
    elseif (substr($bin, 0, 12) === "\0\x64\xff\x9b" . str_repeat("\0", 8)) $v4 = substr($bin, 12);   // 64:ff9b::/96
    elseif ($b[0] === 0x20 && $b[1] === 0x02) $v4 = substr($bin, 2, 4);                                // 2002::/16
    elseif (substr($bin, 0, 12) === str_repeat("\0", 12)) return false;                                 // ::a.b.c.d (deprecated)
    if ($v4 !== null) return gm_ip_is_public(inet_ntop($v4));
    return (bool)filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
}

// Every A and AAAA address of $host (IPv4 first). A literal address returns itself.
function gm_resolve_host($host) {
    $host = trim($host, '[]');
    if (filter_var($host, FILTER_VALIDATE_IP)) return [$host];
    $v4 = []; $v6 = [];
    foreach ((@dns_get_record($host, DNS_A | DNS_AAAA) ?: []) as $r) {
        if (!empty($r['ip']))   $v4[] = $r['ip'];
        if (!empty($r['ipv6'])) $v6[] = $r['ipv6'];
    }
    foreach ((@gethostbynamel($host) ?: []) as $ip) $v4[] = $ip;
    return array_values(array_unique(array_merge($v4, $v6)));
}

// ── iCal fetch (moved from ical-proxy.php in B30, unchanged) ───────────────────
// Used by ical-proxy.php (the admin's Sync from Calendar) and the busy-calendar import.

const GM_ICAL_MAX_BYTES     = 5 * 1024 * 1024;
const GM_ICAL_MAX_REDIRECTS = 3;

// Checks one URL (the first request, or a redirect hop). Returns the address to
// pin the request to, or an error. Every resolved address must be public.
function gm_check_url($url) {
    $p = parse_url($url);
    if (!filter_var($url, FILTER_VALIDATE_URL) || !$p || strtolower($p['scheme'] ?? '') !== 'https' || empty($p['host'])
        || isset($p['user']) || isset($p['pass'])) {
        return ['ok' => false, 'status' => 400, 'error' => 'Please use an https:// calendar link.'];
    }
    $ips = gm_resolve_host($p['host']);
    if (!$ips) return ['ok' => false, 'status' => 502, 'error' => 'Could not find that calendar address.'];
    foreach ($ips as $ip) {
        if (!gm_ip_is_public($ip)) {
            return ['ok' => false, 'status' => 400, 'error' => 'That calendar address points to a private or internal network, so it can\'t be used.'];
        }
    }
    $host = trim($p['host'], '[]');
    return ['ok' => true, 'host' => $host, 'port' => $p['port'] ?? 443, 'ip' => $ips[0], 'literal' => (bool)filter_var($host, FILTER_VALIDATE_IP)];
}

// Turns a Location header into an absolute https URL, or null.
function gm_redirect_target($base, $location) {
    $location = trim($location);
    if ($location === '' || preg_match('/[\x00-\x20\x7f]/', $location)) return null;
    $p = parse_url($base);
    if (!$p || empty($p['host'])) return null;
    $origin = 'https://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '');
    if (preg_match('#^[a-z][a-z0-9+.-]*:#i', $location)) return preg_match('#^https://#i', $location) ? $location : null;
    if (strpos($location, '//') === 0) return 'https:' . $location;
    if ($location[0] === '/') return $origin . $location;
    $dir = preg_replace('#[^/]*$#', '', $p['path'] ?? '/');
    return $origin . ($dir === '' ? '/' : $dir) . $location;
}

// Collects the body, and stops the transfer as soon as it passes $limit bytes.
function gm_make_writer($limit, &$state) {
    $state = ['bytes' => 0, 'body' => '', 'toobig' => false];
    return function ($ch, $chunk) use ($limit, &$state) {
        $state['bytes'] += strlen($chunk);
        if ($state['bytes'] > $limit) { $state['toobig'] = true; $state['body'] = ''; return 0; }
        $state['body'] .= $chunk;
        return strlen($chunk);
    };
}

// One request with no redirects, pinned to the address that gm_check_url approved.
function gm_curl_fetch($url, $check) {
    $location = '';
    $writer = gm_make_writer(GM_ICAL_MAX_BYTES, $state);
    $ch = curl_init($url);
    $opts = [
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROXY          => '',
        CURLOPT_PROTOCOLS      => CURLPROTO_HTTPS,
        CURLOPT_TIMEOUT        => 10,
        CURLOPT_USERAGENT      => 'GroveMinder/1.0 iCal-Proxy',
        CURLOPT_WRITEFUNCTION  => $writer,
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$location) {
            if (stripos($line, 'location:') === 0) $location = trim(substr($line, 9));
            return strlen($line);
        },
    ];
    if (empty($check['literal'])) {
        $ip = strpos($check['ip'], ':') !== false ? '[' . $check['ip'] . ']' : $check['ip'];
        $opts[CURLOPT_RESOLVE] = [$check['host'] . ':' . $check['port'] . ':' . $ip];
    }
    curl_setopt_array($ch, $opts);
    curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);
    return ['code' => $code, 'body' => $state['body'], 'location' => $location, 'toobig' => $state['toobig'], 'error' => $err];
}

// Fetches $url, following at most GM_ICAL_MAX_REDIRECTS redirects by hand and
// checking every hop. $fetch(url, check) does one request. Returns ['body' => ...]
// or ['status' => the HTTP code to answer with, 'error' => message].
function gm_fetch_following($url, $fetch = 'gm_curl_fetch') {
    for ($hop = 0; $hop <= GM_ICAL_MAX_REDIRECTS; $hop++) {
        $check = gm_check_url($url);
        if (!$check['ok']) return ['status' => $check['status'], 'error' => $check['error']];
        $r = $fetch($url, $check);
        if (!empty($r['toobig'])) return ['status' => 502, 'error' => 'The calendar feed is larger than 5 MB, so it was not read.'];
        if ($r['code'] >= 300 && $r['code'] < 400 && $r['location'] !== '') {
            $url = gm_redirect_target($url, $r['location']);
            if ($url === null) return ['status' => 502, 'error' => 'The calendar address redirected somewhere that can\'t be used.'];
            continue;
        }
        if (!empty($r['error'])) return ['status' => 502, 'error' => 'Could not fetch the calendar URL: ' . $r['error']];
        if ($r['code'] < 200 || $r['code'] >= 300) return ['status' => 502, 'error' => 'Could not fetch the calendar URL'];
        return ['body' => $r['body']];
    }
    return ['status' => 502, 'error' => 'The calendar address redirected too many times.'];
}

// ── Busy calendar parser (B30) ────────────────────────────────────────────────
// A port of admin.html parseIcal() and its helpers, for the timer's busy-calendar import:
// which days from $today on have an event. Same rules as the admin page (DTEND exclusive
// for all-day events, a timed event past midnight covers its last day, the B28 RRULE subset
// with EXDATE from today to 366 days ahead, 366 days and 500 occurrences per event), plus
// two for a busy calendar: TRANSP:TRANSPARENT ("show as free") and STATUS:CANCELLED block
// nothing. A trailing Z is read in $zone (SITE_CONFIG.timezone, else the server's zone);
// TZID and floating times are read as written. Dates are Y-m-d strings, counted at UTC noon.

const GM_BUSY_MAX_EVENT_DAYS  = 366;
const GM_BUSY_MAX_OCCURRENCES = 500;

function gm_iso_add($iso, $n) {
    return gmdate('Y-m-d', strtotime($iso . 'T12:00:00Z') + 86400 * $n);
}

function gm_iso_diff($a, $b) {
    return (int)round((strtotime($b . 'T12:00:00Z') - strtotime($a . 'T12:00:00Z')) / 86400);
}

function gm_iso_wd($iso) {
    return (int)gmdate('w', strtotime($iso . 'T12:00:00Z'));
}

// Year and month may overflow (month 13 is next January); the day must fit the month.
function gm_iso_ymd($y, $m, $d) {
    $t = $y * 12 + $m - 1;
    return sprintf('%04d-%02d-%02d', intdiv($t, 12), $t % 12 + 1, $d);
}

function gm_days_in_month($y, $m) {
    $t = $y * 12 + $m - 1;
    return (int)gmdate('t', gmmktime(12, 0, 0, $t % 12 + 1, 1, intdiv($t, 12)));
}

// An iCal date or date-time: ['iso' => Y-m-d, 'timed' => bool, 'hms' => 'HHMMSS'], or null.
function gm_ical_dt($val, $tz) {
    if (!preg_match('/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?/', (string)$val, $m)) return null;
    $y = (int)$m[1]; $mo = (int)$m[2]; $d = (int)$m[3];
    if (!checkdate($mo, $d, $y)) return null;
    $timed = isset($m[4]) && $m[4] !== '';
    if ($timed && ((int)$m[4] > 23 || (int)$m[5] > 59 || (int)$m[6] > 60)) return null;
    $iso = sprintf('%04d-%02d-%02d', $y, $mo, $d);
    $hms = $timed ? $m[4] . $m[5] . $m[6] : '000000';
    if ($timed && ($m[7] ?? '') === 'Z') {
        $dt  = (new DateTimeImmutable(sprintf('%sT%s:%s:%02d', $iso, $m[4], $m[5], min(59, (int)$m[6])), new DateTimeZone('UTC')))->setTimezone($tz);
        $iso = $dt->format('Y-m-d');
        $hms = $dt->format('His');
    }
    return ['iso' => $iso, 'timed' => $timed, 'hms' => $hms];
}

// Days an event covers from its start date (eventDays() in admin.html).
function gm_ical_event_days($start, $endDT) {
    $end = $endDT ? $endDT['iso'] : null;
    if (!$end || $end <= $start) return 1;
    if ($endDT['timed'] && $endDT['hms'] !== '000000') $end = gm_iso_add($end, 1);
    return gm_iso_diff($start, $end);
}

// Adds an event's days from today on, at most 366 of them (addSpan() in admin.html).
function gm_ical_add_span(&$dates, $start, $days, $today) {
    if ($days <= 1) { $dates[$start] = true; return; }
    $cur = $start < $today ? $today : $start;
    $fin = gm_iso_add($start, $days);
    $cap = gm_iso_add($cur, GM_BUSY_MAX_EVENT_DAYS);
    if ($fin > $cap) $fin = $cap;
    for (; $cur < $fin; $cur = gm_iso_add($cur, 1)) $dates[$cur] = true;
}

// EXDATE values (any number of lines, comma lists, dates or date-times), as a set of dates.
function gm_ical_exdates($block, $tz) {
    $out = [];
    preg_match_all('/^EXDATE[^\n:]*:(.*)$/m', $block, $all);
    foreach ($all[1] as $line) {
        foreach (explode(',', $line) as $v) { $dt = gm_ical_dt(trim($v), $tz); if ($dt) $out[$dt['iso']] = true; }
    }
    return $out;
}

// The RRULE parts the import can expand (parseRrule() in admin.html), or null.
function gm_rrule_parse($str, $tz) {
    $rule = ['freq' => null, 'interval' => 1, 'count' => null, 'until' => null, 'byday' => [], 'bymonthday' => [], 'bymonth' => []];
    $num  = function ($v, $lo, $hi) { return preg_match('/^[+-]?\d+$/D', $v) && (int)$v >= $lo && (int)$v <= $hi && (int)$v !== 0; };
    $wds  = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    foreach (explode(';', $str) as $part) {
        $kv = explode('=', $part); $k = $kv[0]; $v = $kv[1] ?? '';
        $list = explode(',', $v);
        $every = function ($test) use ($list) { foreach ($list as $x) if (!$test($x)) return false; return true; };
        if ($k === 'FREQ' && in_array($v, ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'], true)) $rule['freq'] = $v;
        elseif ($k === 'INTERVAL' && $num($v, 1, 9999)) $rule['interval'] = (int)$v;
        elseif ($k === 'COUNT' && $num($v, 1, 99999)) $rule['count'] = (int)$v;
        elseif ($k === 'UNTIL' && ($u = gm_ical_dt($v, $tz))) $rule['until'] = $u['iso'];
        elseif ($k === 'BYDAY' && $every(function ($x) { return preg_match('/^([+-]?[1-5])?(SU|MO|TU|WE|TH|FR|SA)$/D', $x); })) {
            $rule['byday'] = array_map(function ($x) use ($wds) { return ['n' => (int)$x, 'wd' => array_search(substr($x, -2), $wds, true)]; }, $list);
        }
        elseif ($k === 'BYMONTHDAY' && $every(function ($x) use ($num) { return $num($x, -31, 31); })) $rule['bymonthday'] = array_map('intval', $list);
        elseif ($k === 'BYMONTH' && $every(function ($x) use ($num) { return $num($x, 1, 12); })) $rule['bymonth'] = array_map('intval', $list);
        elseif ($k !== 'WKST') return null;
    }
    $f = $rule['freq'];
    if (!$f) return null;
    if ($rule['byday'] && $f !== 'WEEKLY' && $f !== 'MONTHLY') return null;
    if ($f === 'WEEKLY') foreach ($rule['byday'] as $b) if ($b['n']) return null;
    if ($rule['bymonthday'] && $f !== 'MONTHLY') return null;
    if ($rule['bymonth'] && $f !== 'YEARLY') return null;
    return $rule;
}

// Start dates of a recurring event's occurrences in [$from, $horizon), EXDATEs removed
// (expandRrule() in admin.html). COUNT counts from DTSTART; UNTIL is inclusive.
function gm_rrule_expand($start, $rule, $exdates, $from, $horizon) {
    $out  = [];
    $seen = 0;
    for ($k = $rule['count'] ? 0 : gm_rrule_periods_before($start, $rule, $from); ; $k += $rule['interval']) {
        $period = gm_rrule_period($start, $rule, $k);
        if ($period['first'] >= $horizon || ($rule['until'] && $period['first'] > $rule['until'])) return $out;
        foreach ($period['days'] as $day) {
            if ($day < $start) continue;
            if ($rule['until'] && $day > $rule['until']) return $out;
            if ($rule['count'] && ++$seen > $rule['count']) return $out;
            if ($day >= $horizon) return $out;
            if ($day >= $from && !isset($exdates[$day])) {
                $out[] = $day;
                if (count($out) >= GM_BUSY_MAX_OCCURRENCES) return $out;
            }
        }
    }
}

// Whole periods that can be skipped before $from (only without COUNT).
function gm_rrule_periods_before($start, $rule, $from) {
    if ($from <= $start) return 0;
    [$sy, $sm] = array_map('intval', explode('-', $start));
    [$fy, $fm] = array_map('intval', explode('-', $from));
    $gap = gm_iso_diff($start, $from);
    $f = $rule['freq'];
    $units = $f === 'DAILY' ? $gap : ($f === 'WEEKLY' ? intdiv($gap, 7) : ($f === 'MONTHLY' ? ($fy - $sy) * 12 + $fm - $sm : $fy - $sy));
    return max(0, intdiv($units, $rule['interval']) - 1) * $rule['interval'];
}

// Period $k in FREQ units from DTSTART's period: its first day and its candidate dates, sorted.
function gm_rrule_period($start, $rule, $k) {
    [$y, $m, $d] = array_map('intval', explode('-', $start));
    if ($rule['freq'] === 'DAILY') {
        $day = gm_iso_add($start, $k);
        return ['first' => $day, 'days' => [$day]];
    }
    if ($rule['freq'] === 'WEEKLY') {
        $monday = gm_iso_add($start, $k * 7 - (gm_iso_wd($start) + 6) % 7);
        if (!$rule['byday']) return ['first' => $monday, 'days' => [gm_iso_add($start, $k * 7)]];
        $offs = array_map(function ($b) { return ($b['wd'] + 6) % 7; }, $rule['byday']);
        sort($offs);
        return ['first' => $monday, 'days' => array_map(function ($o) use ($monday) { return gm_iso_add($monday, $o); }, $offs)];
    }
    if ($rule['freq'] === 'MONTHLY') {
        $first = gm_iso_ymd($y, $m + $k, 1);
        return ['first' => $first, 'days' => gm_rrule_month_days($first, $rule, $d)];
    }
    // YEARLY: DTSTART's day in DTSTART's month or each BYMONTH; skipped where the month lacks it
    $yr = $y + $k;
    $months = $rule['bymonth'] ?: [$m];
    sort($months);
    $days = [];
    foreach ($months as $mo) if ($d <= gm_days_in_month($yr, $mo)) $days[] = gm_iso_ymd($yr, $mo, $d);
    return ['first' => gm_iso_ymd($yr, 1, 1), 'days' => $days];
}

// The days of one month a MONTHLY rule picks (monthDays() in admin.html).
function gm_rrule_month_days($first, $rule, $dtDay) {
    [$y, $m] = array_map('intval', explode('-', $first));
    $dim = gm_days_in_month($y, $m);
    $picked = array_map(function ($n) use ($dim) { return $n > 0 ? $n : $dim + 1 + $n; }, $rule['bymonthday']);
    if ($rule['byday']) {
        $fwd = gm_iso_wd($first);
        $byday = [];
        foreach ($rule['byday'] as $b) {
            $all = [];
            for ($day = 1 + ($b['wd'] - $fwd + 7) % 7; $day <= $dim; $day += 7) $all[] = $day;
            if (!$b['n']) { $byday = array_merge($byday, $all); continue; }
            $i = $b['n'] > 0 ? $b['n'] - 1 : count($all) + $b['n'];
            if (isset($all[$i])) $byday[] = $all[$i];
        }
        $picked = $rule['bymonthday'] ? array_values(array_intersect($picked, $byday)) : $byday;
    } elseif (!$rule['bymonthday']) {
        $picked = [$dtDay];
    }
    $picked = array_filter(array_unique($picked), function ($day) use ($dim) { return $day >= 1 && $day <= $dim; });
    sort($picked);
    return array_map(function ($day) use ($y, $m) { return gm_iso_ymd($y, $m, $day); }, $picked);
}

// The busy days of a feed from $today on: ['dates' => sorted Y-m-d list, 'notExpanded' => the
// recurring events whose rule could not be read (each keeps its first occurrence only)].
function gm_ical_busy_days($text, $today, $zone = null) {
    if ($zone === null) $zone = function_exists('hp_site_config') ? hp_site_config()['timezone'] : '';
    $tz = new DateTimeZone(is_string($zone) && in_array($zone, timezone_identifiers_list(), true) ? $zone : date_default_timezone_get());
    $horizon = gm_iso_add($today, GM_BUSY_MAX_EVENT_DAYS);
    $text = preg_replace('/\n[ \t]/', '', str_replace(["\r\n", "\r"], "\n", (string)$text));
    $dates = [];
    $notExpanded = 0;
    foreach (array_slice(explode('BEGIN:VEVENT', $text), 1) as $block) {
        $endAt = strpos($block, 'END:VEVENT');
        if ($endAt !== false) $block = substr($block, 0, $endAt);
        if (preg_match('/^TRANSP[^\n:]*:\s*TRANSPARENT\s*$/mi', $block)) continue;   // "show as free"
        if (preg_match('/^STATUS[^\n:]*:\s*CANCELLED\s*$/mi', $block)) continue;
        if (!preg_match('/^DTSTART[^\n:]*:([\dTZ ]+)/m', $block, $s)) continue;
        $startDT = gm_ical_dt(trim($s[1]), $tz);
        if (!$startDT) continue;
        $start = $startDT['iso'];
        $endDT = preg_match('/^DTEND[^\n:]*:([\dTZ ]+)/m', $block, $e) ? gm_ical_dt(trim($e[1]), $tz) : null;
        $days  = gm_ical_event_days($start, $endDT);
        $rule  = null;
        if (preg_match('/^RRULE[^\n:]*:(.*)$/m', $block, $r)) {
            $rule = gm_rrule_parse(trim($r[1]), $tz);
            if (!$rule) $notExpanded++;
        }
        if ($rule) {
            $from = gm_iso_add($today, 1 - $days);   // an occurrence that began earlier but still runs today
            foreach (gm_rrule_expand($start, $rule, gm_ical_exdates($block, $tz), $from, $horizon) as $day) gm_ical_add_span($dates, $day, $days, $today);
        } else {
            gm_ical_add_span($dates, $start, $days, $today);
        }
    }
    $out = array_values(array_filter(array_map('strval', array_keys($dates)), function ($d) use ($today) { return $d >= $today; }));
    sort($out);
    return ['dates' => $out, 'notExpanded' => $notExpanded];
}

