<?php
// ─────────────────────────────────────────────────────────────────────────────
// mailer.php — sends the emails for a form submission.
//
// The browser only says which form was sent and what the visitor typed. The
// server picks the recipients and builds each message from the saved templates,
// so this can't be used to send arbitrary mail to arbitrary people:
//   • "…_admin" messages go only to the contact email saved in Settings
//   • "…_visitor" messages go only to the address the visitor typed, using a
//     template with none of the visitor's own words in it, and are rate limited
//     (their own quotas, apart from the admin notifications')
//   • confirm/decline and review-request messages require a signed-in admin
//
// It is also the timer's entry (B14): the day-before reminders queued on Confirm
// go out from here, run by a host cron line or a keyed POST (see gm_cron_run()), and
// the same run refreshes the busy calendar (B30, busy_feed and busy_dates below).
// ─────────────────────────────────────────────────────────────────────────────

require __DIR__ . '/hp-lib.php';

// The timer, from a host cron line: php /path/to/site/mailer.php cron
// Command line only, so it runs before any request checks. It prints the counts.
if (PHP_SAPI === 'cli' && ($_SERVER['argv'][1] ?? '') === 'cron') {
    $run = gm_cron_run(gm_now());
    echo json_encode($run), "\n";
    exit(empty($run['ok']) ? 1 : 0);
}

hp_require_post();
$in = hp_input();

const FORMS = [
    'booking'           => ['visitor' => 'booking_visitor',   'admin' => 'booking_admin'],
    'question'          => ['visitor' => 'question_visitor',  'admin' => 'question_admin'],
    'rates'             => ['visitor' => 'rates_visitor',     'admin' => 'rates_admin'],
    'reference'         => ['visitor' => 'reference_visitor'],
    'booking_confirmed' => ['visitor' => 'booking_confirmed', 'adminOnly' => true],
    'booking_declined'  => ['visitor' => 'booking_declined',  'adminOnly' => true],
    'review_request'    => ['visitor' => 'review_request',    'adminOnly' => true],
    'quote_offer'       => ['visitor' => 'quote_offer',       'adminOnly' => true],
    'quote_accepted'    => ['visitor' => 'quote_accepted_visitor', 'admin' => 'quote_accepted_admin'],
];

$form = is_string($in['form'] ?? null) ? $in['form'] : '';

// The timer, for hosts whose cron can only call a URL: POST {"form":"cron"} with the
// X-Cron-Key header. The key lives in ../groveminder-secrets/cron.php (never in a URL,
// so never in an access log). No file, or a key under 32 characters: there is no such page.
if ($form === 'cron') {
    $key = gm_cron_key(gm_cron_secrets_file());
    if ($key === '') hp_json(['ok' => false, 'error' => 'Not found'], 404);
    $given = $_SERVER['HTTP_X_CRON_KEY'] ?? '';
    if (!is_string($given) || !hash_equals($key, $given)) hp_json(['ok' => false, 'error' => 'Not authorized.'], 403);
    if (!hp_rate_limit('cron', 12, 3600, false)) hp_json(['ok' => false, 'error' => 'Too many runs, try again later.'], 429);
    $run = gm_cron_run(gm_now());
    hp_json($run, empty($run['ok']) ? 500 : 200);
}
// The admin's status line: when the timer last ran, and what it did.
if ($form === 'cron_status') {
    hp_require_admin();
    hp_json(gm_cron_status());
}
// B30, the busy calendar. busy_feed (admin): save {url} and import it at once, or remove it
// with an empty url. busy_dates (anyone): the busy days from today on, and nothing else.
// It sends no mail and reads one small file, so it comes before the bot checks and limits.
if ($form === 'busy_feed') {
    hp_require_admin();
    $url = is_string($in['url'] ?? null) ? trim($in['url']) : null;
    if ($url === null) hp_json(['ok' => false, 'error' => 'Missing url'], 400);
    // B50: an import fetches a URL, so it shares ical-proxy.php's daily cap. Removing the feed costs nothing.
    if ($url !== '' && !hp_rate_limit('ical', 60, 86400, false)) hp_json(['ok' => false, 'error' => 'Too many calendar imports today. Try again tomorrow.'], 429);
    [$code, $reply] = gm_busy_save($url, gm_now());
    hp_json($reply, $code);
}
if ($form === 'busy_dates') {
    $paths = gm_reminder_paths();
    $state = !empty($paths['busy']) ? gm_read_json($paths['busy']) : [];
    hp_json(['ok' => true, 'dates' => gm_busy_upcoming($state['dates'] ?? [], gm_now()->format('Y-m-d'))]);
}

if (!isset(FORMS[$form])) hp_json(['ok' => false, 'error' => 'Unknown form'], 400);
$spec = FORMS[$form];

$public = empty($spec['adminOnly']);

if (!$public) {
    hp_require_admin();
    // B50: a ceiling for a stolen admin token, which could otherwise mail any address without
    // limit. Shared and fails closed, like cal-push.php's.
    if (!hp_rate_limit('mail-admin', 200, 86400, false)) hp_json(['ok' => false, 'error' => 'Too many emails sent today. Try again tomorrow.'], 429);
} else {
    // B51: the pages send JSON. Another site can post text/plain from its visitors' browsers
    // with no preflight; a JSON body needs one, which fails, since this sends no CORS headers.
    $type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if ($type !== 'application/json') hp_json(['ok' => false, 'error' => 'Send the form as JSON.'], 415);

    // Bot checks, repeated here because a script can skip the page: the hidden
    // "website" field must be empty, and the page must have been open for 3 seconds
    // (elapsed, in ms). Pretend it worked, so a bot learns nothing.
    $elapsed = $in['elapsed'] ?? null;
    if (!empty($in['website']) || !is_numeric($elapsed) || $elapsed < 3000) hp_json(['ok' => true]);

    // Generous for a real person, useless for a spammer. The operator's own
    // notifications have a daily quota of their own ('mail-all', spent below, once the
    // settings have been read); the visitor copies are limited separately further down,
    // so spending one can't block the other.
    // B48: and 15 a day, so one address (or IPv6 /64) can take at most 15 of the daily 100.
    if (!hp_rate_limit('mail', 5, 3600) || !hp_rate_limit('mail-day', 15, 86400)) {
        hp_json(['ok' => false, 'error' => 'Too many messages — please try again later.'], 429);
    }
}

// The review link comes only from googleReviewUrl in site-config.js, never from the page:
// one https:// address, no spaces or control characters, at most 500 characters.
$reviewUrl = '';
if ($form === 'review_request') {
    $reviewUrl = hp_site_config()['googleReviewUrl'];
    if (strlen($reviewUrl) > 500 || !preg_match('~^https://[^\s\x00-\x1f\x7f]+$~', $reviewUrl)) {
        hp_json(['ok' => false, 'error' => 'Review link not set'], 400);
    }
}

// ── Template variables ────────────────────────────────────────────────────────
$raw  = is_array($in['vars'] ?? null) ? $in['vars'] : [];
// B33c: a visitor accepted a quote on the public page. The page sends only the quote's id;
// every value in both mails comes from quotes/<id>, read here like config/settings (a public
// get, no token). It must be accepted, within the last 30 minutes, and is mailed once.
$accepted = null;
if ($form === 'quote_accepted') {
    $accepted = gm_accepted_quote($in['quote'] ?? null, gm_now());
    if ($accepted === null) hp_json(['ok' => false, 'error' => 'No accepted quote to send.'], 404);
    $raw = ['name' => $accepted['name'] ?? '', 'email' => $accepted['email'] ?? '',
            'service' => $accepted['service'] ?? '', 'date' => $accepted['acceptedDate'] ?? ''];
}
$vars = [];
foreach (['name', 'email', 'phone', 'service', 'date'] as $k) $vars[$k] = hp_one_line($raw[$k] ?? '', 100);
foreach (['notes', 'question', 'details'] as $k)          $vars[$k] = hp_multi_line($raw[$k] ?? '', 2000);
$time = hp_one_line($raw['time'] ?? '', 20);
$vars['time']     = $time !== '' ? " at {$time}" : '';
$vars['siteName'] = hp_site_config()['siteName'];
// The reply promise in the visitor copies: copy.replyWindow in site-config.js, or the default.
$vars['replyWindow'] = hp_one_line(hp_site_config()['replyWindow'], 60) ?: 'within 24 hours';
$vars['reviewUrl']   = $reviewUrl;
// Intake answers on a booking (B29): a list of { q, a } from the page. At most five, each on
// one line (q 100, a 300 characters), empty ones skipped. The operator's copy only: a blank
// line, then "label: answer" per line; visitor_copy_vars() sets it to ''.
$answerLines = [];
if ($form === 'booking' && is_array($raw['answers'] ?? null)) {
    foreach (array_slice(array_values($raw['answers']), 0, 5) as $item) {
        if (!is_array($item)) continue;
        $q = hp_one_line($item['q'] ?? '', 100);
        $a = hp_one_line($item['a'] ?? '', 300);
        if ($q !== '' && $a !== '') $answerLines[] = "{$q}: {$a}";
    }
}
$vars['answers'] = $answerLines ? "\n\n" . implode("\n", $answerLines) : '';
// Repeat visits (B31): fixed wording for one of the three allowed values, '' for anything
// else (a one-off, or a crafted value). Never the visitor's text, so visitor copies keep it.
const REPEAT_WORDING = ['weekly' => 'every week', 'fortnightly' => 'every two weeks', 'monthly' => 'every month'];
$repeat = is_string($raw['repeat'] ?? null) ? $raw['repeat'] : '';
$vars['repeat'] = isset(REPEAT_WORDING[$repeat]) ? "\nRepeats: " . REPEAT_WORDING[$repeat] : '';
// Part of the day (B32c): the same, fixed wording for "am" or "pm" only, '' for any time
const PART_WORDING = ['am' => 'morning', 'pm' => 'afternoon'];
$part = is_string($raw['part'] ?? null) ? $raw['part'] : '';
$vars['part'] = isset(PART_WORDING[$part]) ? "\nTime of day: " . PART_WORDING[$part] : '';
// Text reminder opt-in (B46c): fixed wording on the booking form only, for true and nothing else
$vars['sms'] = $form === 'booking' && ($raw['smsOptIn'] ?? null) === true ? "\nText reminder: yes" : '';

$visitorEmail = filter_var($vars['email'], FILTER_VALIDATE_EMAIL) ?: '';
// FILTER_VALIDATE_EMAIL accepts quoted local parts such as "a,b@evil.test"@x.test, which a
// mail transport that splits To on commas turns into extra recipients. Refuse them.
if (preg_match('/[\s"(),:;<>\[\]\\\\]/', $visitorEmail)) $visitorEmail = '';

// ── Templates: saved in Settings, falling back to the defaults ────────────────
$settings  = hp_public_settings();
if ($settings === null) {
    // Settings (and so the operator's address) could not be read. Say so, rather than
    // answering ok for a question or rate request that would exist nowhere.
    error_log('GroveMinder mailer: could not read config/settings from Firestore; message not sent');
    hp_json(['ok' => false, 'error' => 'Settings unavailable, please try again later.'], 503);
}
// The site-wide notification quota is spent only by a request that got this far: one the
// settings read refused (no App Check token once it is enforced, B9) costs it nothing.
if ($public && !empty($spec['admin']) && !hp_rate_limit('mail-all', 100, 86400, false)) {
    hp_json(['ok' => false, 'error' => 'Too many messages — please try again later.'], 429);
}
$saved     = is_array($settings['emailTemplates'] ?? null) ? $settings['emailTemplates'] : [];
$defaults  = json_decode(@file_get_contents(__DIR__ . '/email-templates.json'), true) ?: [];
$adminEmail = filter_var($settings['email'] ?? '', FILTER_VALIDATE_EMAIL) ?: '';

// The cancellation policy and deposit note for the confirmation copy, from site-config.js.
// Each placeholder brings its own blank line, so a template reads the same when it is unset.
// The deposit line lists the saved payment handles, kept to handle characters only.
$policy  = hp_one_line(hp_site_config()['cancellationPolicy'], 500);
$deposit = hp_one_line(hp_site_config()['depositNote'], 300);
if ($deposit !== '') {
    $pay = [];
    foreach (['venmoHandle' => 'Venmo @', 'cashappHandle' => 'Cash App $', 'zelleHandle' => 'Zelle '] as $k => $label) {
        $h = hp_one_line($settings[$k] ?? '', 100);
        if (preg_match('/^[A-Za-z0-9_.@+\-]+$/', $h)) $pay[] = $label . $h;
    }
    if ($pay) $deposit .= "\nPay by: " . implode(', ', $pay);
}
$vars['policy']  = $policy  !== '' ? "\n\n" . $policy  : '';
$vars['deposit'] = $deposit !== '' ? "\n\n" . $deposit : '';

// The deep link in the operator's booking mail: siteUrl from site-config.js (never the request's
// Host) plus the booking's Firestore id. Only the admin's own copy gets it: visitor_copy_vars()
// sets it to '' and every other copy builds from that. No valid id or no siteUrl: no line.
$bookingId = is_string($in['id'] ?? null) ? $in['id'] : '';
$siteUrl   = hp_site_config()['siteUrl'];
$vars['bookingLink'] = $form === 'booking' ? gm_link_line('Review it', $siteUrl, 'admin.html#booking=', $bookingId) : '';
// B33: the same for a rate request, whose id is the quote's (a 20-character token). The
// operator's copy only; visitor_copy_vars() clears it.
$vars['requestLink'] = $form === 'rates' ? gm_link_line('Answer it with a quote', $siteUrl, 'admin.html#quote=', $bookingId) : '';
// B33: the quote the admin sends (quote_offer). The admin typed the price and the note, so
// admin_copy_vars() passes them on; every other copy gets ''. The link is the quote's id on
// the public page; without siteUrl or a valid id there is none, and the text says to reply.
$quote = ['price' => '', 'quoteNote' => '', 'validUntil' => '', 'quoteLink' => ''];
if ($form === 'quote_offer') {
    $quote['price'] = hp_one_line($raw['price'] ?? '', 40);
    $note = hp_multi_line($raw['quoteNote'] ?? '', 1000);
    $quote['quoteNote'] = $note !== '' ? "\n\n" . $note : '';
    $until = is_string($raw['validUntil'] ?? null) ? $raw['validUntil'] : '';
    $quote['validUntil'] = gm_valid_date($until) ? $until : '';
    $quote['quoteLink'] = gm_link_line('See and accept it here', $siteUrl, '#quote=', $bookingId);
}
if ($accepted !== null) {
    $quote['price'] = hp_one_line($accepted['price'] ?? '', 40);
    $bid = $accepted['bookingId'] ?? '';
    $vars['bookingLink'] = gm_link_line('Review it', $siteUrl, 'admin.html#booking=', $bid);
}
$vars += $quote;

// What a visitor copy may say. Anyone can enter any address as "their" email, so
// nothing the visitor typed goes into the message, except a service name that is
// one of the saved services and a date that is a real YYYY-MM-DD date.
function visitor_copy_vars($vars, $settings) {
    $out = array_fill_keys(['name', 'email', 'phone', 'notes', 'question', 'details', 'time', 'service', 'date'], '');
    $out['siteName'] = $vars['siteName'];
    $out['replyWindow'] = $vars['replyWindow'];
    $out['policy']      = $vars['policy'];
    $out['deposit']     = $vars['deposit'];
    $out['bookingLink'] = '';   // the operator's copy only, whatever a saved template says
    $out['requestLink'] = '';   // likewise (B33)
    $out['answers']     = '';   // likewise: the visitor typed them
    $out['repeat']      = $vars['repeat'];   // fixed wording from three values (B31)
    $out['part']        = $vars['part'];     // fixed wording from two values (B32c)
    $names = [];
    foreach (is_array($settings['services'] ?? null) ? $settings['services'] : [] as $s) {
        if (is_array($s) && is_string($s['name'] ?? null) && $s['name'] !== '') $names[] = $s['name'];
    }
    if ($vars['service'] !== '' && in_array($vars['service'], $names, true)) $out['service'] = $vars['service'];
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $vars['date'], $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1])) $out['date'] = $vars['date'];
    return $out;
}

// What Confirm, Decline and the review request may say. The booking they answer was written to Firestore by
// anyone, so they get the visitor-copy rules, plus a name only if it looks like a name
// (letters, spaces, ' and -: no digits, dots or slashes, so no links) and a clock time.
function admin_copy_vars($vars, $settings, $time) {
    $out = visitor_copy_vars($vars, $settings);
    $out['name'] = preg_match("/^\\p{L}[\\p{L} '\\-]{0,49}$/u", $vars['name']) ? $vars['name'] : 'there';
    if (preg_match('/^([01]?\d|2[0-3]):[0-5]\d$/', $time)) $out['time'] = " at {$time}";
    $out['reviewUrl'] = $vars['reviewUrl'];   // from site-config.js, checked above
    // The quote's price, note and date come from the admin, the link from siteUrl (B33)
    foreach (['price', 'quoteNote', 'validUntil', 'quoteLink'] as $k) $out[$k] = $vars[$k] ?? '';
    return $out;
}

// The booked service's payment link, for the confirmation only. It comes from the saved
// service (never the page), found by a name already checked against the saved list, and
// must be one plain https:// address. Anything else is dropped without a word.
function pay_link_line($service, $settings) {
    if ($service === '') return '';
    foreach (is_array($settings['services'] ?? null) ? $settings['services'] : [] as $s) {
        if (!is_array($s) || ($s['name'] ?? null) !== $service) continue;
        $url = is_string($s['payLink'] ?? null) ? trim($s['payLink']) : '';
        $ok  = strlen($url) <= 500 && preg_match('~^https://[^\s"\'<>\\\\\x00-\x1f\x7f]+$~', $url)
            && filter_var($url, FILTER_VALIDATE_URL);
        return $ok ? "\n\nPay online: " . $url : '';
    }
    return '';
}

// The per-recipient quota key: one mailbox, however the address is spelled. Lower case,
// no +tag, and for Gmail no dots. Delivery still uses the address as typed.
function recipient_key($email) {
    [$local, $domain] = explode('@', strtolower($email), 2) + ['', ''];
    $local = explode('+', $local, 2)[0];
    if ($domain === 'gmail.com' || $domain === 'googlemail.com') { $domain = 'gmail.com'; $local = str_replace('.', '', $local); }
    return hash('sha256', $local . '@' . $domain);
}

function fill($str, $vars) {
    return preg_replace_callback('/\{(\w+)\}/', function ($m) use ($vars) { return $vars[$m[1]] ?? ''; }, (string)$str);
}

// [subject, body] from the saved template, or the default; null when there is neither.
function render_template($type, $vars, $saved, $defaults) {
    $tmpl = (!empty($saved[$type]['subject']) || !empty($saved[$type]['body'])) ? $saved[$type] : ($defaults[$type] ?? null);
    if (!$tmpl) return null;
    return [hp_one_line(fill($tmpl['subject'] ?? '', $vars), 200), fill($tmpl['body'] ?? '', $vars)];
}

function send_template($type, $to, $vars, $replyTo, $saved, $defaults) {
    $msg = render_template($type, $vars, $saved, $defaults);
    if (!$msg || !$to) return true;
    return gm_send_mail($to, $msg[0], $msg[1], $replyTo);
}

// One plain-text message. $from is the address saved with a queued reminder; '' means hp_mail_from().
function gm_send_mail($to, $subject, $body, $replyTo = '', $from = '') {
    $subject = hp_one_line($subject, 200);
    $replyTo = hp_one_line($replyTo, 200);
    $from    = preg_match('/^noreply@[a-z0-9.-]+$/', (string)$from) ? $from : hp_mail_from();
    $headers = 'From: ' . $from . "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8";
    if ($replyTo) $headers .= "\r\nReply-To: {$replyTo}";
    $encodedSubject = mb_encode_mimeheader($subject, 'UTF-8', 'B', "\r\n", 9);   // folded encoded-words, each <= 75 chars
    // Wrap each line on its own, so existing line breaks reset the count
    $lines = array_map(function ($l) { return wordwrap($l, 76, "\r\n", false); }, explode("\n", str_replace("\r\n", "\n", $body)));
    return @mail($to, $encodedSubject, implode("\r\n", $lines), $headers);
}

// ── Reminders and the timer (B14) ─────────────────────────────────────────────
// The queue holds one rendered reminder per booking id, so the timer needs no Firestore
// read (it has no admin token and no App Check token). It lives in the private data folder.

// The clock, in SITE_CONFIG.timezone when that is set (B19), else in the server's zone.
// GM_NOW (for example "2027-01-09 09:30", read in that zone) stands in for it in the tests,
// and is honoured only on the command line (PHP_SAPI 'cli'), never in a web request.
function gm_now($zone = null) {
    if ($zone === null) $zone = function_exists('hp_site_config') ? hp_site_config()['timezone'] : '';
    $tz   = is_string($zone) && in_array($zone, timezone_identifiers_list(), true) ? new DateTimeZone($zone) : null;
    $fake = PHP_SAPI === 'cli' ? getenv('GM_NOW') : false;
    try { return new DateTimeImmutable($fake ?: 'now', $tz); } catch (Exception $e) { return new DateTimeImmutable('now', $tz); }
}

function gm_valid_id($id) {
    return is_string($id) && preg_match('/^[A-Za-z0-9]{20}$/D', $id) === 1;
}

// B45: one link line for the operator's mails, "\n\n<label>: <siteUrl><path><id>", or ''
// without a siteUrl or a valid 20-character id (bookingLink, requestLink, quoteLink).
function gm_link_line($label, $siteUrl, $path, $id) {
    return ($siteUrl !== '' && gm_valid_id($id)) ? "\n\n{$label}: " . $siteUrl . $path . $id : '';
}

// B33c: quotes/<id> read with no token (the rules let anyone get one quote by its id).
// Returns [httpCode, fields|null]; the PHP tests swap it for a file read.
function gm_read_quote($id) {
    return hp_fs_get('quotes/' . $id);
}

// The quote when it is accepted and acceptedAt is at most 30 minutes old (a minute ahead
// is allowed for clock skew); null for a bad id, a failed read or anything else.
function gm_accepted_quote($id, $now) {
    if (!gm_valid_id($id)) return null;
    [$code, $doc] = gm_read_quote($id);
    if ($code !== 200 || !is_array($doc) || ($doc['status'] ?? '') !== 'accepted') return null;
    $at = is_string($doc['acceptedAt'] ?? null) ? strtotime($doc['acceptedAt']) : false;
    if ($at === false) return null;
    $age = $now->getTimestamp() - $at;
    return ($age >= -60 && $age <= 1800) ? $doc : null;
}

function gm_valid_date($d) {
    return is_string($d) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $d, $m) === 1 && checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
}

// The queue, its lock, the heartbeat and the busy calendar (B30). Named per site, like the rate-limit files, since
// two sites in one parent folder share groveminder-data. null when there is no data folder.
function gm_reminder_paths() {
    $dir = hp_data_dir();
    if ($dir === '') return null;
    $site  = hp_site_tag($dir);
    $paths = ['queue' => "{$dir}/reminders-{$site}.json", 'lock' => "{$dir}/reminders-{$site}.lock", 'beat' => "{$dir}/cron-last-{$site}.json",
              'busy' => "{$dir}/busy-{$site}.json"];
    // B53: files named before the install secret (from the site path alone) move to the new names once.
    $old = substr(md5(__DIR__), 0, 12);
    foreach (['queue' => "reminders-{$old}.json", 'beat' => "cron-last-{$old}.json", 'busy' => "busy-{$old}.json"] as $k => $name) {
        if (is_file("{$dir}/{$name}") && !is_file($paths[$k])) @rename("{$dir}/{$name}", $paths[$k]);
    }
    return $paths;
}

function gm_read_json($file) {
    $d = is_file($file) ? json_decode((string)@file_get_contents($file), true) : null;
    return is_array($d) ? $d : [];
}

// Written whole to a temporary file, then renamed over the old one, so a reader never sees half.
function gm_write_json($file, $data) {
    $tmp = $file . '.' . getmypid() . '.tmp';
    if (@file_put_contents($tmp, json_encode((object)$data)) === false) return false;
    if (@rename($tmp, $file)) return true;
    @unlink($tmp);
    return false;
}

// Runs $fn(&$queue) under an exclusive lock and saves the queue. Returns [saved, what $fn returned].
function gm_with_queue($fn, $paths) {
    $lock = $paths ? @fopen($paths['lock'], 'c') : false;
    if (!$lock) { error_log('GroveMinder reminders: the data folder is not usable; queue unchanged'); return [false, null]; }
    if (!flock($lock, LOCK_EX)) { fclose($lock); return [false, null]; }
    $queue  = gm_read_json($paths['queue']);
    $result = $fn($queue);
    $saved  = gm_write_json($paths['queue'], $queue);
    flock($lock, LOCK_UN);
    fclose($lock);
    return [$saved, $result];
}

// Confirming again replaces the entry (new date, new text, tries back to 0).
function gm_queue_reminder($id, $entry, $paths = null) {
    [$saved] = gm_with_queue(function (&$q) use ($id, $entry) { $q[$id] = $entry; }, $paths ?? gm_reminder_paths());
    return $saved;
}

function gm_drop_reminder($id, $paths = null) {
    [$saved] = gm_with_queue(function (&$q) use ($id) { unset($q[$id]); }, $paths ?? gm_reminder_paths());
    return $saved;
}

// The timer's job, under the queue lock:
//   • drop every entry dated before today, so the visitor's address (and number, B46) is kept no
//     longer than needed
//   • from 09:00 local time (gm_now()'s zone), send each unsent entry dated tomorrow; never a
//     past or same-day booking. sentAt marks a send mail() accepted; a refusal is tried again on
//     the next run, three tries at most. At most 50 tries a run.
//   • B46: an entry's text (sms: {to, body}) follows the same rules on its own sentAt and tries,
//     and the 50 a run counts emails and texts together. The email part is there only with a to.
// Then it refreshes the busy calendar (B30) and writes the heartbeat that cron_status reads.
// $send is the mail function, $fetch the one-request fetch and $sms the text sender (tests stub them).
function gm_cron_run($now, $paths = null, $send = 'gm_send_mail', $fetch = 'gm_curl_fetch', $sms = 'gm_send_sms') {
    $paths = $paths ?? gm_reminder_paths();
    if (!$paths) return ['ok' => false, 'error' => 'No writable data folder'];
    $today    = $now->format('Y-m-d');
    $tomorrow = $now->modify('+1 day')->format('Y-m-d');
    $due      = $now->format('H:i') >= '09:00';
    $counts   = ['sent' => 0, 'failed' => 0, 'purged' => 0, 'waiting' => 0];
    $texts    = ['sent' => 0, 'failed' => 0, 'waiting' => 0];
    [$saved] = gm_with_queue(function (&$q) use ($now, $today, $tomorrow, $due, $send, $sms, &$counts, &$texts) {
        $room = function () use (&$counts, &$texts) { return $counts['sent'] + $counts['failed'] + $texts['sent'] + $texts['failed'] < 50; };
        foreach (array_keys($q) as $id) {
            $e = $q[$id];
            if (!is_array($e) || !gm_valid_date($e['date'] ?? null) || $e['date'] < $today) {
                unset($q[$id]); $counts['purged']++; continue;
            }
            $go = $due && $e['date'] === $tomorrow;
            if (array_key_exists('to', $e) && empty($e['sentAt'])) {
                $tries = (int)($e['tries'] ?? 0);
                $to    = is_string($e['to']) ? $e['to'] : '';
                $ok    = false;
                if ($go && $tries < 3 && $room()) {
                    $q[$id]['tries'] = ++$tries;
                    $ok = filter_var($to, FILTER_VALIDATE_EMAIL) && !preg_match('/[\s"(),:;<>\[\]\\\\]/', $to)
                        && $send($to, (string)($e['subject'] ?? ''), (string)($e['body'] ?? ''), (string)($e['replyTo'] ?? ''), (string)($e['from'] ?? ''));
                    if ($ok) { $q[$id]['sentAt'] = $now->format(DATE_ATOM); $counts['sent']++; }
                    else $counts['failed']++;
                }
                if (!$ok && $tries < 3) $counts['waiting']++;
            }
            $t = $e['sms'] ?? null;
            if (is_array($t) && empty($t['sentAt'])) {
                $tries = (int)($t['tries'] ?? 0);
                $ok    = false;
                if ($go && $tries < 3 && $room()) {
                    $q[$id]['sms']['tries'] = ++$tries;
                    $ok = is_string($t['to'] ?? null) && is_string($t['body'] ?? null) && $sms($t['to'], $t['body']);
                    if ($ok) { $q[$id]['sms']['sentAt'] = $now->format(DATE_ATOM); $texts['sent']++; }
                    else $texts['failed']++;
                }
                if (!$ok && $tries < 3) $texts['waiting']++;
            }
        }
    }, $paths);
    $busy = gm_busy_import($now, $paths, $fetch);
    $beat = ['ranAt' => $now->getTimestamp(), 'ok' => $saved, 'reminders' => $counts, 'sms' => $texts, 'busy' => $busy];
    gm_write_json($paths['beat'], $beat);
    return $saved ? ['ok' => true, 'reminders' => $counts, 'sms' => $texts, 'busy' => $busy]
                  : ['ok' => false, 'error' => 'The reminder queue could not be saved', 'reminders' => $counts, 'sms' => $texts, 'busy' => $busy];
}

// For the admin's status line. ranAt is a Unix time and ago the seconds since, both null
// when the timer has never run (no cron line yet). busy is read from the busy file itself,
// so a feed saved a minute ago shows before the timer next runs. sms (B46): whether the
// provider file is usable, and the last run's text counts; never a value from the file.
function gm_cron_status($paths = null, $smsFile = null) {
    $paths = $paths ?? gm_reminder_paths();
    $beat  = $paths ? gm_read_json($paths['beat']) : [];
    $ranAt = is_int($beat['ranAt'] ?? null) ? $beat['ranAt'] : null;
    $texts = is_array($beat['sms'] ?? null) ? $beat['sms'] : [];
    return ['ok' => true, 'ranAt' => $ranAt, 'ago' => $ranAt === null ? null : max(0, time() - $ranAt),
            'reminders' => is_array($beat['reminders'] ?? null) ? $beat['reminders'] : null,
            'busy' => gm_busy_summary(!empty($paths['busy']) ? gm_read_json($paths['busy']) : [], gm_now()->format('Y-m-d')),
            'sms' => ['configured' => gm_sms_settings($smsFile ?? gm_sms_secrets_file()) !== null,
                      'sent' => (int)($texts['sent'] ?? 0), 'failed' => (int)($texts['failed'] ?? 0), 'waiting' => (int)($texts['waiting'] ?? 0)]];
}

// ── Text reminders (B46) ──────────────────────────────────────────────────────
// Through the operator's own Twilio account, behind two switches: the provider file on the
// server (../groveminder-secrets/sms.php) and smsReminders in Settings. The visitor opts in on
// the booking form; Confirm renders the text into the reminder's queue entry. Nothing from the
// provider file is ever logged, returned or stored in Firestore.

function gm_sms_secrets_file() {
    return dirname(__DIR__) . '/groveminder-secrets/sms.php';
}

// The provider settings, or null when the file is missing or broken, the provider is not
// twilio, the account SID is not AC + 32 hex, the token is empty, or from is neither an E.164
// number nor a Messaging Service id (MG + 32 hex). countryCode (1-3 digits) is optional; any
// other value counts as none.
function gm_sms_settings($file) {
    if (!is_string($file) || !is_file($file)) return null;
    try {
        $s = (static function ($f) { return include $f; })($file);
    } catch (Throwable $e) {
        return null;
    }
    if (!is_array($s) || ($s['provider'] ?? null) !== 'twilio') return null;
    $sid = $s['accountSid'] ?? null; $token = $s['authToken'] ?? null; $from = $s['from'] ?? null;
    if (!is_string($sid) || !preg_match('/^AC[0-9a-fA-F]{32}$/D', $sid)) return null;
    if (!is_string($token) || $token === '') return null;
    if (!is_string($from) || !preg_match('/^(\+[1-9][0-9]{7,14}|MG[0-9a-fA-F]{32})$/D', $from)) return null;
    $cc = is_int($s['countryCode'] ?? null) ? (string)$s['countryCode'] : ($s['countryCode'] ?? '');
    $cc = is_string($cc) && preg_match('/^[0-9]{1,3}$/D', $cc) ? $cc : '';
    return ['provider' => 'twilio', 'accountSid' => $sid, 'authToken' => $token, 'from' => $from, 'countryCode' => $cc];
}

// The visitor's phone as +digits, or '' for no usable number. Spaces, dots, dashes and brackets
// go; + and 8-15 digits is used as is; ten digits get + and the country code, and ten digits
// after that code (eleven for code 1) get the +. Without a country code only + numbers work.
function gm_sms_number($phone, $countryCode) {
    if (!is_string($phone)) return '';
    $p = preg_replace('/[\s.\-()]/', '', $phone);
    if (preg_match('/^\+[0-9]{8,15}$/D', $p)) return $p;
    $cc = is_string($countryCode) && preg_match('/^[0-9]{1,3}$/D', $countryCode) ? $countryCode : '';
    if ($cc === '' || !preg_match('/^[0-9]+$/D', $p)) return '';
    if (strlen($p) === 10) return '+' . $cc . $p;
    if (strlen($p) === 10 + strlen($cc) && strpos($p, $cc) === 0) return '+' . $p;
    return '';
}

// The text for a confirmed booking: booking_reminder_sms (saved body, or the default), filled
// from the confirmation's visitor-safe vars, one line, at most 320 characters. '' when empty.
function gm_sms_text($vars, $saved, $defaults) {
    $body = is_string($saved['booking_reminder_sms']['body'] ?? null) && trim($saved['booking_reminder_sms']['body']) !== ''
        ? $saved['booking_reminder_sms']['body'] : ($defaults['booking_reminder_sms']['body'] ?? '');
    return hp_one_line(fill($body, $vars), 320);
}

// One text through the provider. The file is read now, so removing it stops every text at once.
// GM_SMS_LOG_FILE (command line only, as GM_NOW) appends {to, body} to that file instead of the
// request, after the file has been checked. Twilio answers 201 when it accepts the message.
// The host is fixed; the token goes only in the Authorization header and is never logged.
function gm_send_sms($to, $body, $file = null) {
    $s = gm_sms_settings($file ?? gm_sms_secrets_file());
    if ($s === null || !is_string($to) || !preg_match('/^\+[0-9]{8,15}$/D', $to) || !is_string($body) || $body === '') return false;
    $log = PHP_SAPI === 'cli' ? getenv('GM_SMS_LOG_FILE') : false;
    if ($log) return @file_put_contents($log, json_encode(['to' => $to, 'body' => $body]) . "\n", FILE_APPEND | LOCK_EX) !== false;
    $fields = ['To' => $to, 'Body' => $body];
    if (strpos($s['from'], 'MG') === 0) $fields['MessagingServiceSid'] = $s['from'];
    else $fields['From'] = $s['from'];
    $r = hp_curl('POST', 'https://api.twilio.com/2010-04-01/Accounts/' . $s['accountSid'] . '/Messages.json',
        ['Authorization: Basic ' . base64_encode($s['accountSid'] . ':' . $s['authToken']),
         'Content-Type: application/x-www-form-urlencoded'], http_build_query($fields), 15);
    if (($r['code'] ?? 0) === 201) return true;
    error_log('GroveMinder reminders: the text provider answered HTTP ' . (int)($r['code'] ?? 0) . '; it will be tried again');
    return false;
}

// ── Busy calendar (B30) ───────────────────────────────────────────────────────
// The operator's own busy calendar, fetched by the timer; the public page hides its days.
// Nothing goes to Firestore (the timer cannot write it): one file per site in the data
// folder, {url, savedAt, dates, importedAt, error, notExpanded}. The address never leaves
// the server; the admin sees only its host, visitors only the dates.

// The saved dates from $today on, valid dates only.
function gm_busy_upcoming($dates, $today) {
    $out = array_values(array_filter(is_array($dates) ? $dates : [], function ($d) use ($today) { return gm_valid_date($d) && $d >= $today; }));
    sort($out);
    return $out;
}

function gm_busy_host($url) {
    $h = is_string($url) ? parse_url($url, PHP_URL_HOST) : null;
    return is_string($h) ? trim($h, '[]') : '';
}

// What the admin may see: never the address itself.
function gm_busy_summary($state, $today) {
    $set = is_string($state['url'] ?? null) && $state['url'] !== '';
    return ['set' => $set, 'host' => $set ? gm_busy_host($state['url']) : '',
            'count' => $set ? count(gm_busy_upcoming($state['dates'] ?? [], $today)) : 0,
            'importedAt' => is_int($state['importedAt'] ?? null) ? $state['importedAt'] : null,
            'error' => $set && is_string($state['error'] ?? null) ? $state['error'] : ''];
}

// The feed's body or an error. GM_BUSY_FEED_FILE (a local file) stands in for the fetch in
// the tests, and is honoured only on the command line, never in a web request.
function gm_busy_fetch($url, $fetch = 'gm_curl_fetch') {
    $file = PHP_SAPI === 'cli' ? getenv('GM_BUSY_FEED_FILE') : false;
    if ($file) {
        $r = @file_get_contents($file);
        $r = $r === false ? ['error' => 'Could not read GM_BUSY_FEED_FILE'] : ['body' => $r];
    } else {
        $r = gm_fetch_following($url, $fetch);
    }
    if (!isset($r['body'])) return ['error' => (string)($r['error'] ?? 'Could not fetch the calendar.')];
    if (strpos($r['body'], 'BEGIN:VCALENDAR') === false) return ['error' => 'That address did not return a calendar feed.'];
    return ['body' => $r['body']];
}

// One import: a good feed replaces the dates; a failure keeps the last good ones (past days
// dropped) and records the error.
function gm_busy_refresh($state, $now, $fetch = 'gm_curl_fetch') {
    $today = $now->format('Y-m-d');
    $r = gm_busy_fetch((string)($state['url'] ?? ''), $fetch);
    if (isset($r['body'])) {
        $busy = gm_ical_busy_days($r['body'], $today);
        $state['dates'] = $busy['dates'];
        $state['notExpanded'] = $busy['notExpanded'];
        $state['importedAt'] = $now->getTimestamp();
        $state['error'] = '';
    } else {
        $state['dates'] = gm_busy_upcoming($state['dates'] ?? [], $today);
        $state['error'] = $r['error'];
    }
    return $state;
}

// The timer's job: refresh the saved feed. null when no feed is saved.
function gm_busy_import($now, $paths = null, $fetch = 'gm_curl_fetch') {
    $paths = $paths ?? gm_reminder_paths();
    if (empty($paths['busy']) || !is_file($paths['busy'])) return null;
    $state = gm_read_json($paths['busy']);
    if (!is_string($state['url'] ?? null) || $state['url'] === '') return null;
    $state = gm_busy_refresh($state, $now, $fetch);
    if (!gm_write_json($paths['busy'], $state)) $state['error'] = 'The busy dates could not be saved';
    return gm_busy_summary($state, $now->format('Y-m-d'));
}

// The admin's Save (an https address, checked like ical-proxy.php, then imported at once)
// and Remove (an empty address deletes the file, so nothing is blocked any more).
// Returns [HTTP status, reply].
function gm_busy_save($url, $now, $paths = null, $fetch = 'gm_curl_fetch') {
    $paths = $paths ?? gm_reminder_paths();
    if (empty($paths['busy'])) return [500, ['ok' => false, 'error' => 'No writable data folder']];
    if ($url === '') {
        if (is_file($paths['busy']) && !@unlink($paths['busy'])) return [500, ['ok' => false, 'error' => 'The busy calendar could not be removed']];
        return [200, ['ok' => true, 'host' => '', 'count' => 0, 'importedAt' => null, 'error' => '']];
    }
    if (strlen($url) > 2000) return [400, ['ok' => false, 'error' => 'That calendar link is too long.']];
    $check = gm_check_url($url);
    if (!$check['ok']) return [$check['status'], ['ok' => false, 'error' => $check['error']]];
    $state = gm_busy_refresh(['url' => $url, 'savedAt' => $now->getTimestamp(), 'dates' => [], 'importedAt' => null, 'error' => '', 'notExpanded' => 0], $now, $fetch);
    if (!gm_write_json($paths['busy'], $state)) return [500, ['ok' => false, 'error' => 'The busy calendar could not be saved']];
    $sum = gm_busy_summary($state, $now->format('Y-m-d'));
    unset($sum['set']);
    return [200, ['ok' => true] + $sum];
}

// ../groveminder-secrets/cron.php, next to calendar.php: return ['key' => '...'];
function gm_cron_secrets_file() {
    return dirname(__DIR__) . '/groveminder-secrets/cron.php';
}

// The key, or '' when the file is missing, unreadable, or its key is shorter than 32 characters.
function gm_cron_key($file) {
    if (!is_file($file)) return '';
    try {
        $s = (static function ($f) { return include $f; })($file);
    } catch (Throwable $e) {
        return '';
    }
    $key = is_array($s) && is_string($s['key'] ?? null) ? $s['key'] : '';
    return strlen($key) >= 32 ? $key : '';
}

// B33c: the quote's two mails. Once per quote (a site-wide bucket per id, fails closed), spent
// only here, so a refused read or missing settings do not use it up. Both copies follow the
// Confirm rules (admin_copy_vars()); the operator's adds the address and the booking link.
if ($accepted !== null) {
    if (!hp_rate_limit('quote-' . $in['quote'], 1, 3600, false)) hp_json(['ok' => false, 'error' => 'Already sent.'], 429);
    $copy = admin_copy_vars($vars, $settings, '');
    $ok = true;
    if ($visitorEmail && hp_rate_limit('mail-visitor-to', 2, 86400, false, recipient_key($visitorEmail))
        && hp_rate_limit('mail-visitor', 50, 86400, false)) {
        $ok = send_template($spec['visitor'], $visitorEmail, $copy, $adminEmail, $saved, $defaults) && $ok;
    }
    if ($adminEmail) {
        $mine = ['email' => $visitorEmail, 'bookingLink' => $vars['bookingLink']] + $copy;
        $ok = send_template($spec['admin'], $adminEmail, $mine, $visitorEmail, $saved, $defaults) && $ok;
    }
    hp_json($ok ? ['ok' => true] : ['ok' => false, 'error' => 'mail() failed — check server mail configuration']);
}

$ok = true;
if (!empty($spec['visitor']) && $visitorEmail) {
    if (!$public) {
        $copy = admin_copy_vars($vars, $settings, $time);
        $copy['payLink'] = $form === 'booking_confirmed' ? pay_link_line($copy['service'], $settings) : '';
        $ok = send_template($spec['visitor'], $visitorEmail, $copy, $adminEmail, $saved, $defaults) && $ok;
    } elseif (hp_rate_limit('mail-visitor-to', 2, 86400, false, recipient_key($visitorEmail))
           && hp_rate_limit('mail-visitor', 50, 86400, false)) {
        // At most 2 copies a day to one address, 50 a day in all. Over the limit the
        // copy is skipped without a word (the operator's notification still goes).
        $ok = send_template($spec['visitor'], $visitorEmail, visitor_copy_vars($vars, $settings), $adminEmail, $saved, $defaults) && $ok;
    }
}
if (!empty($spec['admin']) && $adminEmail) {
    $ok = send_template($spec['admin'], $adminEmail, $vars, $visitorEmail, $saved, $defaults) && $ok;
}

// B14: the day-before reminder. On Confirm, with the reminders switch on in Settings and the
// booking's id sent by the page, it is rendered now from the confirmation's visitor-safe vars
// and queued for the timer; a date that is not after today is not queued. Decline drops it.
// No id (an older page): nothing is queued or dropped, and the reply says reminderQueued: false.
// B46: the same entry may carry a text (sms: {to, body}) when the page sends sms: true (the
// visitor opted in), the smsReminders switch is on, the provider file is usable and the phone
// gives a number. With the email switch off the entry holds only date, queuedAt and sms.
// The reply gains smsQueued; an older page sends no sms, so nothing changes for it.
$reminderId = gm_valid_id($in['id'] ?? null) ? $in['id'] : '';
$extra = [];
if ($form === 'booking_confirmed') {
    $copy  = $copy ?? admin_copy_vars($vars, $settings, $time);
    $later = $reminderId !== '' && gm_valid_date($copy['date']) && $copy['date'] > gm_now()->format('Y-m-d');
    $mail  = null;
    if ($later && ($settings['reminders'] ?? false) === true && $visitorEmail) {
        $mail = render_template('booking_reminder', $copy, $saved, $defaults);
    }
    $text = [];
    if ($later && ($in['sms'] ?? null) === true && ($settings['smsReminders'] ?? false) === true) {
        $smsCfg = gm_sms_settings(gm_sms_secrets_file());
        $to     = $smsCfg !== null ? gm_sms_number($vars['phone'], $smsCfg['countryCode']) : '';
        $body   = $to !== '' ? gm_sms_text($copy, $saved, $defaults) : '';
        if ($body !== '') $text = ['to' => $to, 'body' => $body];
    }
    $stored = false;
    if ($mail || $text) {
        $entry = ['date' => $copy['date']];
        if ($mail) $entry += ['time' => $copy['time'] !== '' ? $time : '', 'to' => $visitorEmail, 'subject' => $mail[0],
                              'body' => $mail[1], 'replyTo' => $adminEmail, 'from' => hp_mail_from()];
        $entry['queuedAt'] = gm_now()->format(DATE_ATOM);
        if ($text) $entry['sms'] = $text;
        $stored = gm_queue_reminder($reminderId, $entry);
    }
    $extra['reminderQueued'] = $stored && $mail;
    $extra['smsQueued'] = $stored && $text;
} elseif ($form === 'booking_declined' && $reminderId !== '') {
    gm_drop_reminder($reminderId);
}

hp_json(($ok ? ['ok' => true] : ['ok' => false, 'error' => 'mail() failed — check server mail configuration']) + $extra);
