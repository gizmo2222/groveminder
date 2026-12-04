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
// ─────────────────────────────────────────────────────────────────────────────

require __DIR__ . '/hp-lib.php';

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
];

$form = is_string($in['form'] ?? null) ? $in['form'] : '';
if (!isset(FORMS[$form])) hp_json(['ok' => false, 'error' => 'Unknown form'], 400);
$spec = FORMS[$form];

$public = empty($spec['adminOnly']);

if (!$public) {
    hp_require_admin();
} else {
    // Bot checks, repeated here because a script can skip the page: the hidden
    // "website" field must be empty, and the page must have been open for 3 seconds
    // (elapsed, in ms). Pretend it worked, so a bot learns nothing.
    $elapsed = $in['elapsed'] ?? null;
    if (!empty($in['website']) || !is_numeric($elapsed) || $elapsed < 3000) hp_json(['ok' => true]);

    // Generous for a real person, useless for a spammer. The operator's own
    // notifications have a daily quota of their own ('mail-all'); the visitor copies
    // are limited separately below, so spending one can't block the other.
    $busy = !hp_rate_limit('mail', 5, 3600)
         || (!empty($spec['admin']) && !hp_rate_limit('mail-all', 100, 86400, false));
    if ($busy) hp_json(['ok' => false, 'error' => 'Too many messages — please try again later.'], 429);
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
$vars = [];
foreach (['name', 'email', 'phone', 'service', 'date'] as $k) $vars[$k] = hp_one_line($raw[$k] ?? '', 100);
foreach (['notes', 'question', 'details'] as $k)          $vars[$k] = hp_multi_line($raw[$k] ?? '', 2000);
$time = hp_one_line($raw['time'] ?? '', 20);
$vars['time']     = $time !== '' ? " at {$time}" : '';
$vars['siteName'] = hp_site_config()['siteName'];
// The reply promise in the visitor copies: copy.replyWindow in site-config.js, or the default.
$vars['replyWindow'] = hp_one_line(hp_site_config()['replyWindow'], 60) ?: 'within 24 hours';
$vars['reviewUrl']   = $reviewUrl;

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
$vars['bookingLink'] = ($form === 'booking' && $siteUrl !== '' && preg_match('/^[A-Za-z0-9]{20}$/D', $bookingId))
    ? "\n\nReview it: " . $siteUrl . 'admin.html#booking=' . $bookingId : '';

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

function send_template($type, $to, $vars, $replyTo, $saved, $defaults) {
    $tmpl = (!empty($saved[$type]['subject']) || !empty($saved[$type]['body'])) ? $saved[$type] : ($defaults[$type] ?? null);
    if (!$tmpl || !$to) return true;
    $subject = hp_one_line(fill($tmpl['subject'] ?? '', $vars), 200);
    $body    = fill($tmpl['body'] ?? '', $vars);
    $headers = 'From: ' . hp_mail_from() . "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8";
    if ($replyTo) $headers .= "\r\nReply-To: {$replyTo}";
    $encodedSubject = mb_encode_mimeheader($subject, 'UTF-8', 'B', "\r\n", 9);   // folded encoded-words, each <= 75 chars
    // Wrap each line on its own, so existing line breaks reset the count
    $lines = array_map(function ($l) { return wordwrap($l, 76, "\r\n", false); }, explode("\n", str_replace("\r\n", "\n", $body)));
    return @mail($to, $encodedSubject, implode("\r\n", $lines), $headers);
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

hp_json($ok ? ['ok' => true] : ['ok' => false, 'error' => 'mail() failed — check server mail configuration']);
