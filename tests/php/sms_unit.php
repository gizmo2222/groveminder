<?php
// Unit checks for the text reminders (B46b): the provider file, the phone number, the text,
// the timer's rules for the sms part of a queue entry, the status line and the request sent to
// Twilio. It loads the helpers out of mailer.php by name (mailer.php runs a request when
// included), works on scratch files in a temporary folder, and stubs hp_curl(), so nothing is sent.
// Usage: php sms_unit.php <repo root>
$root = $argv[1] ?? dirname(__DIR__, 2);
$pass = 0; $fail = 0;

function t($name, $ok) {
    global $pass, $fail;
    if ($ok) { $pass++; echo "ok   $name\n"; } else { $fail++; echo "FAIL $name\n"; }
}

// Evaluates the named top-level functions from a source file (same as reminders_unit.php).
function load($file, $names) {
    $src = str_replace("\r\n", "\n", file_get_contents($file));
    foreach ($names as $n) {
        if (!preg_match('/^(function ' . preg_quote($n, '/') . '\(.*?^\})/ms', $src, $m)) { echo "FAIL could not find $n in $file\n"; exit(1); }
        eval($m[1]);
    }
}

load("$root/mailer.php", ['fill', 'gm_now', 'gm_valid_date', 'gm_read_json', 'gm_write_json', 'gm_with_queue',
    'gm_queue_reminder', 'gm_cron_run', 'gm_cron_status', 'gm_busy_import', 'gm_busy_summary', 'gm_busy_upcoming',
    'gm_busy_host', 'gm_sms_settings', 'gm_sms_number', 'gm_sms_text', 'gm_send_sms']);
load("$root/hp-lib.php", ['hp_one_line']);
function gm_reminder_paths() { return null; }
function gm_sms_secrets_file() { return $GLOBALS['SMS_FILE']; }
// The request stub: records every call and answers with $CURL_REPLY.
$CURLS = []; $CURL_REPLY = ['code' => 201, 'body' => '{}', 'error' => ''];
function hp_curl($method, $url, $headers = [], $body = null, $timeout = 10) {
    $GLOBALS['CURLS'][] = [$method, $url, $headers, $body];
    return $GLOBALS['CURL_REPLY'];
}

$dir = sys_get_temp_dir() . '/gm-sms-' . getmypid() . '-' . mt_rand();
mkdir($dir);
ini_set('error_log', "$dir/errors.log");
$P = ['queue' => "$dir/q.json", 'lock' => "$dir/q.lock", 'beat' => "$dir/beat.json"];
$F = "$dir/sms.php";
$SMS_FILE = $F;
$SID = 'AC' . str_repeat('0a1B', 8);
$TOKEN = 'zz-secret-token-zz';
$MG = 'MG' . str_repeat('c3D4', 8);
$cfg = function ($over = []) use ($F, $SID, $TOKEN) {
    $s = $over + ['provider' => 'twilio', 'accountSid' => $SID, 'authToken' => $TOKEN, 'from' => '+15550001111', 'countryCode' => '1'];
    foreach ($over as $k => $v) if ($v === null) unset($s[$k]);
    file_put_contents($F, '<?php return ' . var_export($s, true) . ';');
    if (function_exists('opcache_invalidate')) @opcache_invalidate($F, true);
};
$at = function ($s) { return new DateTimeImmutable($s); };

// ── The provider file ──────────────────────────────────────────────────────────
@unlink($F);
t('settings: no file is not configured', gm_sms_settings($F) === null);
t('settings: not a string path is not configured', gm_sms_settings(null) === null);
$cfg();
$s = gm_sms_settings($F);
t('settings: a valid file is used', is_array($s) && $s['accountSid'] === $SID && $s['authToken'] === $TOKEN && $s['from'] === '+15550001111' && $s['countryCode'] === '1');
$cfg(['from' => $MG]);
t('settings: a Messaging Service id is a valid from', (gm_sms_settings($F)['from'] ?? '') === $MG);
$cfg(['provider' => 'vonage']);
t('settings: another provider is not configured', gm_sms_settings($F) === null);
$cfg(['provider' => null]);
t('settings: no provider is not configured', gm_sms_settings($F) === null);
$cfg(['provider' => 'Twilio']);
t('settings: the provider name is exact', gm_sms_settings($F) === null);
foreach (['AC' . str_repeat('a', 31), 'AC' . str_repeat('a', 33), 'AB' . str_repeat('a', 32), 'AC' . str_repeat('g', 32), "$SID\n", ''] as $i => $bad) {
    $cfg(['accountSid' => $bad]);
    t("settings: a bad account SID is refused ($i)", gm_sms_settings($F) === null);
}
$cfg(['accountSid' => 12345]);
t('settings: an account SID that is not a string is refused', gm_sms_settings($F) === null);
$cfg(['authToken' => '']);
t('settings: an empty token is refused', gm_sms_settings($F) === null);
$cfg(['authToken' => null]);
t('settings: no token is refused', gm_sms_settings($F) === null);
$cfg(['authToken' => 1234]);
t('settings: a token that is not a string is refused', gm_sms_settings($F) === null);
foreach (['15550001111', '+05550001111', '+1555000', '+1555000111122223', '+1 555 000 1111', 'MG' . str_repeat('a', 31), "+15550001111\n", ''] as $i => $bad) {
    $cfg(['from' => $bad]);
    t("settings: a bad from is refused ($i)", gm_sms_settings($F) === null);
}
$cfg(['from' => null]);
t('settings: no from is refused', gm_sms_settings($F) === null);
$cfg(['countryCode' => '44']);
t('settings: a two-digit country code is kept', gm_sms_settings($F)['countryCode'] === '44');
$cfg(['countryCode' => 1]);
t('settings: a country code given as a number is kept', gm_sms_settings($F)['countryCode'] === '1');
$cfg(['countryCode' => '1234']);
t('settings: a four-digit country code counts as none', gm_sms_settings($F)['countryCode'] === '');
$cfg(['countryCode' => '+1']);
t('settings: a country code with + counts as none', gm_sms_settings($F)['countryCode'] === '');
$cfg(['countryCode' => null]);
t('settings: no country code is fine', gm_sms_settings($F)['countryCode'] === '');
file_put_contents($F, '<?php return "twilio";');
t('settings: a file that returns a string is refused', gm_sms_settings($F) === null);
file_put_contents($F, '<?php return [ "provider" => ');
t('settings: a broken file is refused', gm_sms_settings($F) === null);
t('settings: the example file is not configured', gm_sms_settings("$root/groveminder-secrets/sms.php.example") === null);

// ── The phone number ───────────────────────────────────────────────────────────
t('number: + and digits is used as is, separators dropped', gm_sms_number('+44 (20) 7946-0958', '1') === '+442079460958');
t('number: ...also without a country code', gm_sms_number('+44.20.7946.0958', '') === '+442079460958');
t('number: ten digits get + and the country code', gm_sms_number('(555) 010-0199', '1') === '+15550100199');
t('number: eleven starting with the code get the +', gm_sms_number('1-555-010-0199', '1') === '+15550100199');
t('number: ten digits after a two-digit code', gm_sms_number('44 2079 460958', '44') === '+442079460958');
t('number: eleven not starting with the code is no number', gm_sms_number('25550100199', '1') === '');
t('number: ten digits without a country code is no number', gm_sms_number('555 010 0199', '') === '');
t('number: a bad country code is no code', gm_sms_number('555 010 0199', '1x') === '');
t('number: + and 7 digits is too short', gm_sms_number('+1234567', '1') === '');
t('number: + and 8 digits is enough', gm_sms_number('+12345678', '') === '+12345678');
t('number: + and 16 digits is too long', gm_sms_number('+' . str_repeat('1', 16), '1') === '');
t('number: a short local number is no number', gm_sms_number('010 0199', '1') === '');
t('number: words are no number', gm_sms_number('call me', '1') === '' && gm_sms_number('555 010 0199 ext 2', '1') === '');
t('number: a + in the middle is no number', gm_sms_number('555+0100199', '1') === '');
t('number: empty or not a string is no number', gm_sms_number('', '1') === '' && gm_sms_number(5550100199, '1') === '');

// ── The text ───────────────────────────────────────────────────────────────────
$defaults = json_decode(file_get_contents("$root/email-templates.json"), true);
$vars = ['name' => 'Rue', 'service' => 'Garden Tidy', 'date' => '2030-06-10', 'time' => ' at 9:30', 'siteName' => "Wren's Garden Care", 'notes' => 'zed-notes'];
$txt = gm_sms_text($vars, [], $defaults);
t('text: the default names the site, service, date and time',
    $txt === "Reminder from Wren's Garden Care: your Garden Tidy is tomorrow, 2030-06-10 at 9:30. To change it, reply to our email. Reply STOP to opt out.");
t('text: the default has no subject and no visitor notes', ($defaults['booking_reminder_sms']['subject'] ?? null) === ''
    && strpos($defaults['booking_reminder_sms']['body'], '{notes}') === false && strpos($defaults['booking_reminder_sms']['body'], '{bookingLink}') === false);
t('text: a saved body wins', gm_sms_text($vars, ['booking_reminder_sms' => ['subject' => '', 'body' => 'Hi {name}, see you {date}']], $defaults) === 'Hi Rue, see you 2030-06-10');
t('text: an empty saved body falls back to the default', gm_sms_text($vars, ['booking_reminder_sms' => ['body' => '  ']], $defaults) === $txt);
t('text: kept to one line', gm_sms_text($vars, ['booking_reminder_sms' => ['body' => "One\r\ntwo\nthree"]], $defaults) === 'One two three');
t('text: at most 320 characters', mb_strlen(gm_sms_text($vars, ['booking_reminder_sms' => ['body' => str_repeat('é', 400)]], $defaults)) === 320);
t('text: no template at all gives no text', gm_sms_text($vars, [], []) === '');

// ── The timer ──────────────────────────────────────────────────────────────────
$mails = []; $texts = [];
$okMail = function ($to, $s, $b, $r, $f) use (&$mails) { $mails[] = $to; return true; };
$okText = function ($to, $body) use (&$texts) { $texts[] = [$to, $body]; return true; };
$noText = function ($to, $body) use (&$texts) { $texts[] = [$to, $body]; return false; };
$reset = function ($q = []) use ($P, &$mails, &$texts) { $mails = []; $texts = []; @unlink($P['beat']); file_put_contents($P['queue'], json_encode((object)$q)); };
$queue = function () use ($P) { return json_decode(file_get_contents($P['queue']), true); };
$textOnly = function ($date, $extra = []) { return ['date' => $date, 'queuedAt' => '2030-06-01T10:00:00+00:00', 'sms' => $extra + ['to' => '+15550100199', 'body' => 'See you tomorrow']]; };
$both = function ($date) use ($textOnly) {
    return ['date' => $date, 'time' => '', 'to' => 'rue@example.test', 'subject' => 'Reminder', 'body' => 'Mail body',
            'replyTo' => 'admin@example.test', 'from' => 'noreply@example.test'] + $textOnly($date);
};
$ID = 'Sm12Sm34Sm56Sm78Sm90';

$reset([$ID => $textOnly('2030-06-10')]);
$r = gm_cron_run($at('2030-06-09 08:59'), $P, $okMail, 'gm_curl_fetch', $okText);
t('09:00: no text at 08:59', $r['ok'] && $texts === [] && $r['sms'] === ['sent' => 0, 'failed' => 0, 'waiting' => 1]);
$r = gm_cron_run($at('2030-06-09 09:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('09:00: the text goes at 09:00', $texts === [['+15550100199', 'See you tomorrow']] && $r['sms']['sent'] === 1);
t('email-less entry: no mail is tried and none is counted', $mails === [] && $r['reminders'] === ['sent' => 0, 'failed' => 0, 'purged' => 0, 'waiting' => 0]);
t('send: sms.sentAt is set and sms.tries is 1', ($queue()[$ID]['sms']['sentAt'] ?? '') === $at('2030-06-09 09:00')->format(DATE_ATOM) && $queue()[$ID]['sms']['tries'] === 1);
t('send: the entry gains no email sentAt', !isset($queue()[$ID]['sentAt']) && !isset($queue()[$ID]['tries']));
$texts = [];
$r = gm_cron_run($at('2030-06-09 18:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('once only: a second run sends no text', $texts === [] && $r['sms'] === ['sent' => 0, 'failed' => 0, 'waiting' => 0]);
$s = gm_cron_status($P, "$dir/none.php");
t('status: the last run\'s text counts', $s['sms'] === ['configured' => false, 'sent' => 0, 'failed' => 0, 'waiting' => 0]);

$reset(['A' . substr($ID, 1) => $textOnly('2030-06-11'), 'B' . substr($ID, 1) => $textOnly('2030-06-09')]);
$r = gm_cron_run($at('2030-06-09 10:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('tomorrow only: no text for the day after tomorrow or today', $texts === [] && $r['sms']['waiting'] === 2 && count($queue()) === 2);

$reset([$ID => $both('2030-06-10')]);
$r = gm_cron_run($at('2030-06-09 09:30'), $P, $okMail, 'gm_curl_fetch', $okText);
t('both: the email and the text both go', $mails === ['rue@example.test'] && count($texts) === 1 && $r['reminders']['sent'] === 1 && $r['sms']['sent'] === 1);
t('both: each part has its own sentAt', !empty($queue()[$ID]['sentAt']) && !empty($queue()[$ID]['sms']['sentAt']));
$s = gm_cron_status($P, "$dir/none.php");
t('status: the heartbeat keeps the text counts', $s['sms'] === ['configured' => false, 'sent' => 1, 'failed' => 0, 'waiting' => 0]);

$reset([$ID => $textOnly('2030-06-10')]);
for ($i = 1; $i <= 4; $i++) $r = gm_cron_run($at("2030-06-09 1{$i}:00"), $P, $okMail, 'gm_curl_fetch', $noText);
t('tries: a refused text is tried three times, no more', count($texts) === 3 && $queue()[$ID]['sms']['tries'] === 3 && empty($queue()[$ID]['sms']['sentAt']));
t('tries: ...then it is no longer waiting', $r['sms'] === ['sent' => 0, 'failed' => 0, 'waiting' => 0]);
$reset([$ID => $textOnly('2030-06-10', ['to' => ['+15550100199']])]);
$r = gm_cron_run($at('2030-06-09 10:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('send: a number that is not a string is never sent to', $texts === [] && $r['sms']['failed'] === 1);
$reset([$ID => ['date' => '2030-06-10', 'sms' => 'junk']]);
$r = gm_cron_run($at('2030-06-09 10:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('send: an sms part that is not a map is ignored', $texts === [] && $mails === [] && $r['sms']['failed'] === 0 && isset($queue()[$ID]));

$many = [];
for ($i = 0; $i < 30; $i++) $many[sprintf('Mm%018d', $i)] = $both('2030-06-10');
$reset($many);
$r = gm_cron_run($at('2030-06-09 10:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('cap: 50 a run counts emails and texts together', count($mails) + count($texts) === 50 && $r['reminders']['sent'] + $r['sms']['sent'] === 50);
t('cap: ...the rest are waiting', $r['reminders']['waiting'] + $r['sms']['waiting'] === 10);
$r = gm_cron_run($at('2030-06-09 10:05'), $P, $okMail, 'gm_curl_fetch', $okText);
t('cap: the rest go on the next run', count($mails) === 30 && count($texts) === 30);

$reset(['A' . substr($ID, 1) => $textOnly('2030-06-08'), 'B' . substr($ID, 1) => $textOnly('2030-06-10', ['sentAt' => '2030-06-09T09:00:00+00:00'])]);
$r = gm_cron_run($at('2030-06-09 07:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('purge: a past entry with a text is dropped whole', $r['reminders']['purged'] === 1 && array_keys($queue()) === ['B' . substr($ID, 1)]);
gm_cron_run($at('2030-06-11 00:00'), $P, $okMail, 'gm_curl_fetch', $okText);
t('purge: ...and the number is gone from the queue file', strpos(file_get_contents($P['queue']), '5550100199') === false);

// ── The status line ────────────────────────────────────────────────────────────
$reset();
@unlink($P['beat']);
$cfg();
$s = gm_cron_status($P, $F);
t('status: configured with a valid file, zero counts before any run', $s['sms'] === ['configured' => true, 'sent' => 0, 'failed' => 0, 'waiting' => 0]);
$out = json_encode($s);
t('status: never the token, the SID or the from number', strpos($out, $TOKEN) === false && strpos($out, $SID) === false && strpos($out, '5550001111') === false);
$cfg(['authToken' => '']);
t('status: not configured with a broken file', gm_cron_status($P, $F)['sms']['configured'] === false);

// ── The request to Twilio ──────────────────────────────────────────────────────
$cfg();
$CURLS = [];
t('send: HTTP 201 is success', gm_send_sms('+15550100199', 'Hello & bye', $F) === true);
[$method, $url, $headers, $body] = $CURLS[0] + [null, '', [], ''];
t('send: one POST to the fixed Twilio host and the account\'s Messages', count($CURLS) === 1 && $method === 'POST'
    && $url === "https://api.twilio.com/2010-04-01/Accounts/$SID/Messages.json");
t('send: Basic auth from the SID and token', in_array('Authorization: Basic ' . base64_encode("$SID:$TOKEN"), $headers, true));
parse_str((string)$body, $fields);
t('send: form fields To, From and Body', $fields == ['To' => '+15550100199', 'Body' => 'Hello & bye', 'From' => '+15550001111']
    && in_array('Content-Type: application/x-www-form-urlencoded', $headers, true));
t('send: the token is not in the URL or the body', strpos($url . $body, $TOKEN) === false);
$cfg(['from' => $MG]); $CURLS = [];
gm_send_sms('+15550100199', 'Hi', $F);
parse_str((string)($CURLS[0][3] ?? ''), $fields);
t('send: a Messaging Service id goes as MessagingServiceSid, no From', ($fields['MessagingServiceSid'] ?? '') === $MG && !isset($fields['From']));
$cfg(); $CURL_REPLY = ['code' => 400, 'body' => '{"message":"bad"}', 'error' => ''];
t('send: another answer is a failure', gm_send_sms('+15550100199', 'Hi', $F) === false);
$CURL_REPLY = ['code' => 200, 'body' => '{}', 'error' => ''];
t('send: 200 is not 201, a failure', gm_send_sms('+15550100199', 'Hi', $F) === false);
$CURL_REPLY = ['code' => 0, 'body' => '', 'error' => 'timeout'];
t('send: no answer is a failure', gm_send_sms('+15550100199', 'Hi', $F) === false);
t('send: the error log never has the token', strpos((string)@file_get_contents("$dir/errors.log"), $TOKEN) === false);
$CURL_REPLY = ['code' => 201, 'body' => '{}', 'error' => '']; $CURLS = [];
@unlink($F);
t('send: no provider file, no request', gm_send_sms('+15550100199', 'Hi', $F) === false && $CURLS === []);
$cfg();
t('send: a bad number or an empty text, no request', gm_send_sms('5550100199', 'Hi', $F) === false && gm_send_sms('+15550100199', '', $F) === false && $CURLS === []);
t('send: the default file is gm_sms_secrets_file()', gm_send_sms('+15550100199', 'Hi') === true && count($CURLS) === 1);

// GM_SMS_LOG_FILE: {to, body} in a file instead of the request, after the file is checked
$L = "$dir/sms.log"; $CURLS = [];
putenv("GM_SMS_LOG_FILE=$L");
t('log file: the text is written, not sent', gm_send_sms('+15550100199', 'Hi there', $F) === true && $CURLS === []);
t('log file: one {to, body} line', json_decode(trim((string)@file_get_contents($L)), true) === ['to' => '+15550100199', 'body' => 'Hi there']);
@unlink($F);
t('log file: without the provider file nothing is written', gm_send_sms('+15550100199', 'Again', $F) === false && count(file($L)) === 1);
putenv('GM_SMS_LOG_FILE');
$src = str_replace("\r\n", "\n", file_get_contents("$root/mailer.php"));
t('log file: honoured on the command line only', strpos($src, "\$log = PHP_SAPI === 'cli' ? getenv('GM_SMS_LOG_FILE') : false;") !== false);

array_map('unlink', glob("$dir/*"));
rmdir($dir);
echo "sms unit pass $pass fail $fail\n";
exit($fail ? 1 : 0);
