<?php
// Unit checks for the day-before reminders (B14b): the queue, the timer's rules and the
// cron key file. It loads the helpers out of mailer.php by name (mailer.php runs a request
// when included) and works on scratch files in a temporary folder; the mail function is a stub.
// Usage: php reminders_unit.php <repo root>
$root = $argv[1] ?? dirname(__DIR__, 2);
$pass = 0; $fail = 0;

function t($name, $ok) {
    global $pass, $fail;
    if ($ok) { $pass++; echo "ok   $name\n"; } else { $fail++; echo "FAIL $name\n"; }
}

// Evaluates the named top-level functions from a source file (same as calendar_unit.php).
function load($file, $names) {
    $src = str_replace("\r\n", "\n", file_get_contents($file));
    foreach ($names as $n) {
        if (!preg_match('/^(function ' . preg_quote($n, '/') . '\(.*?^\})/ms', $src, $m)) { echo "FAIL could not find $n in $file\n"; exit(1); }
        eval($m[1]);
    }
}

load("$root/mailer.php", ['fill', 'render_template', 'gm_now', 'gm_valid_id', 'gm_valid_date', 'gm_read_json',
    'gm_write_json', 'gm_with_queue', 'gm_queue_reminder', 'gm_drop_reminder', 'gm_cron_run', 'gm_cron_status', 'gm_cron_key',
    'gm_busy_import', 'gm_busy_summary', 'gm_busy_upcoming', 'gm_busy_host', 'gm_link_line', 'gm_sms_settings', 'gm_sms_secrets_file']);
load("$root/hp-lib.php", ['hp_one_line']);
function gm_reminder_paths() { return null; }   // as on a host with no writable data folder

$dir = sys_get_temp_dir() . '/gm-rem-' . getmypid() . '-' . mt_rand();
mkdir($dir);
ini_set('error_log', "$dir/errors.log");   // the expected 'not usable' lines stay out of the output
$P = ['queue' => "$dir/q.json", 'lock' => "$dir/q.lock", 'beat' => "$dir/beat.json"];
$at = function ($s) { return new DateTimeImmutable($s); };
$entry = function ($date, $extra = []) {
    return $extra + ['date' => $date, 'time' => '', 'to' => 'rue@example.test', 'subject' => 'Reminder',
        'body' => 'See you tomorrow', 'replyTo' => 'admin@example.test', 'from' => 'noreply@example.test'];
};
$calls = [];
$ok   = function ($to, $s, $b, $r, $f) use (&$calls) { $calls[] = [$to, $s, $b, $r, $f]; return true; };
$nope = function ($to, $s, $b, $r, $f) use (&$calls) { $calls[] = [$to, $s, $b, $r, $f]; return false; };
$reset = function ($q = []) use ($P, &$calls) { $calls = []; @unlink($P['beat']); file_put_contents($P['queue'], json_encode((object)$q)); };
$queue = function () use ($P) { return json_decode(file_get_contents($P['queue']), true); };
$ID = 'Rm12Rm34Rm56Rm78Rm90';

// ids and dates
t('id: 20 letters and digits', gm_valid_id($ID));
t('id: 19 characters refused', !gm_valid_id(substr($ID, 1)));
t('id: 21 characters refused', !gm_valid_id($ID . 'x'));
t('id: a dash refused', !gm_valid_id('Rm12Rm34Rm56Rm78Rm9-'));
t('id: a trailing newline refused', !gm_valid_id($ID . "\n"));
t('id: not a string refused', !gm_valid_id(['x']));
t('date: a real date', gm_valid_date('2030-06-10'));
t('date: 30 February refused', !gm_valid_date('2030-02-30'));
t('date: no leading zeros refused', !gm_valid_date('2030-6-1'));
t('date: a trailing newline refused', !gm_valid_date("2030-06-10\n"));
t('date: not a string refused', !gm_valid_date(20300610));

// queue: add, replace, drop
$reset();
t('queue: an entry is saved', gm_queue_reminder($ID, $entry('2030-06-10'), $P) && isset($queue()[$ID]));
gm_queue_reminder($ID, $entry('2030-06-12', ['tries' => 0]), $P);
t('queue: confirming again replaces the entry', count($queue()) === 1 && $queue()[$ID]['date'] === '2030-06-12');
t('queue: the write leaves no temporary file', glob("$dir/*.tmp") === []);
t('decline: the entry is dropped', gm_drop_reminder($ID, $P) && !isset($queue()[$ID]));
t('decline: dropping an unknown id is harmless', gm_drop_reminder('Zz12Zz34Zz56Zz78Zz90', $P) && $queue() === []);
t('queue: an empty queue is saved as an object', trim(file_get_contents($P['queue'])) === '{}');
$bad = ['queue' => "$dir/no/q.json", 'lock' => "$dir/no/q.lock", 'beat' => "$dir/no/b.json"];
t('queue: an unusable folder reports false', @gm_queue_reminder($ID, $entry('2030-06-10'), $bad) === false);
t('queue: no data folder at all reports false', @gm_queue_reminder($ID, $entry('2030-06-10')) === false);

// the 09:00 rule and tomorrow only
$reset([$ID => $entry('2030-06-10')]);
$r = gm_cron_run($at('2030-06-09 08:59'), $P, $ok);
t('09:00: nothing goes at 08:59', $r['ok'] && $r['reminders']['sent'] === 0 && $calls === []);
t('09:00: ...and the entry is waiting', $r['reminders']['waiting'] === 1 && empty($queue()[$ID]['tries']));
$r = gm_cron_run($at('2030-06-09 09:00'), $P, $ok);
t('09:00: it goes at 09:00', $r['reminders']['sent'] === 1 && count($calls) === 1);
t('send: to, subject, body, Reply-To and From come from the entry',
    $calls[0] === ['rue@example.test', 'Reminder', 'See you tomorrow', 'admin@example.test', 'noreply@example.test']);
t('send: sentAt is set', ($queue()[$ID]['sentAt'] ?? '') === $at('2030-06-09 09:00')->format(DATE_ATOM));
$calls = [];
$r = gm_cron_run($at('2030-06-09 18:00'), $P, $ok);
t('once only: a second run sends nothing', $r['reminders']['sent'] === 0 && $calls === [] && $r['reminders']['waiting'] === 0);
$reset(['A' . substr($ID, 1) => $entry('2030-06-11'), 'B' . substr($ID, 1) => $entry('2030-06-09')]);
$r = gm_cron_run($at('2030-06-09 10:00'), $P, $ok);
t('tomorrow only: not the day after tomorrow', $calls === [] && isset($queue()['A' . substr($ID, 1)]));
t('tomorrow only: not a booking today (kept until it is past)', isset($queue()['B' . substr($ID, 1)]) && $r['reminders']['purged'] === 0);
t('tomorrow only: both are counted as waiting', $r['reminders']['waiting'] === 2);

// purge
$reset(['A' . substr($ID, 1) => $entry('2030-06-08'), 'B' . substr($ID, 1) => $entry('2030-06-09'),
        'C' . substr($ID, 1) => 'junk', 'D' . substr($ID, 1) => $entry('2030-02-30'), 'E' . substr($ID, 1) => ['to' => 'x@example.test']]);
$r = gm_cron_run($at('2030-06-09 07:00'), $P, $ok);
t('purge: yesterday, a junk entry, a bad date and no date are dropped', $r['reminders']['purged'] === 4 && array_keys($queue()) === ['B' . substr($ID, 1)]);
t('purge: it runs before 09:00 too', $calls === []);
$reset([$ID => $entry('2030-06-10', ['sentAt' => '2030-06-09T09:00:00+00:00'])]);
gm_cron_run($at('2030-06-11 00:00'), $P, $ok);
t('purge: a sent reminder goes once its date is past', $queue() === []);

// tries
$reset([$ID => $entry('2030-06-10')]);
for ($i = 1; $i <= 4; $i++) $r = gm_cron_run($at("2030-06-09 1{$i}:00"), $P, $nope);
t('tries: a refused send is tried three times, no more', count($calls) === 3 && $queue()[$ID]['tries'] === 3);
t('tries: ...then it is no longer waiting', $r['reminders']['failed'] === 0 && $r['reminders']['waiting'] === 0 && empty($queue()[$ID]['sentAt']));
$reset([$ID => $entry('2030-06-10', ['to' => '"x,victim@evil.test"@example.test'])]);
$r = gm_cron_run($at('2030-06-09 10:00'), $P, $ok);
t('send: a quoted address with a comma is never sent to', $calls === [] && $r['reminders']['failed'] === 1);

// 50 a run
$many = [];
for ($i = 0; $i < 60; $i++) $many[sprintf('Mm%018d', $i)] = $entry('2030-06-10');
$reset($many);
$r = gm_cron_run($at('2030-06-09 10:00'), $P, $ok);
t('cap: at most 50 sends a run', count($calls) === 50 && $r['reminders']['sent'] === 50 && $r['reminders']['waiting'] === 10);
$r = gm_cron_run($at('2030-06-09 10:05'), $P, $ok);
t('cap: the rest go on the next run', count($calls) === 60 && $r['reminders']['sent'] === 10);

// heartbeat and status
$reset();
$s = gm_cron_status($P);
t('status: never run gives ranAt and ago null', $s['ok'] && $s['ranAt'] === null && $s['ago'] === null && $s['reminders'] === null);
gm_cron_run($at('2030-06-09 10:00'), $P, $ok);
$s = gm_cron_status($P);
t('status: ranAt is the run time', $s['ranAt'] === $at('2030-06-09 10:00')->getTimestamp());
t('status: the counts are kept', $s['reminders'] === ['sent' => 0, 'failed' => 0, 'purged' => 0, 'waiting' => 0]);
t('status: no data folder gives ranAt null', gm_cron_status()['ranAt'] === null);
t('cron: no data folder is an error', gm_cron_run($at('2030-06-09 10:00'))['ok'] === false);

// the clock
putenv('GM_NOW=2030-06-09 09:30');
t('clock: GM_NOW stands in on the command line', gm_now()->format('Y-m-d H:i') === '2030-06-09 09:30');
t('clock: with no site config loaded the zone is the server\'s', gm_now()->getTimezone()->getName() === date_default_timezone_get());
t('B19 clock: a site zone is used', gm_now('Asia/Tokyo')->getTimezone()->getName() === 'Asia/Tokyo');
t('B19 clock: GM_NOW is read in the site zone', gm_now('Asia/Tokyo')->format('H:i') === '09:30' && gm_now('Asia/Tokyo')->getTimestamp() === (new DateTimeImmutable('2030-06-09 00:30', new DateTimeZone('UTC')))->getTimestamp());
t('B19 clock: an unknown zone falls back to the server\'s', gm_now('Mars/Olympus')->getTimezone()->getName() === date_default_timezone_get());
t('B19 clock: an empty zone falls back to the server\'s', gm_now('')->getTimezone()->getName() === date_default_timezone_get());
// 08:30 in Chicago is 13:30 UTC: a Chicago site waits for 09:00 although the server clock has passed it
$reset(['zz' => $entry('2030-06-10')]);
$r = gm_cron_run(new DateTimeImmutable('2030-06-09 08:30', new DateTimeZone('America/Chicago')), $P, $ok);
t('B19 cron: 08:30 site time sends nothing yet', $r['reminders']['sent'] === 0 && $calls === []);
$r = gm_cron_run(new DateTimeImmutable('2030-06-09 09:00', new DateTimeZone('America/Chicago')), $P, $ok);
t('B19 cron: 09:00 site time sends it', $r['reminders']['sent'] === 1);
putenv('GM_NOW=not a date');
t('clock: a bad GM_NOW falls back to now', abs(gm_now()->getTimestamp() - time()) < 5);
putenv('GM_NOW');

// the cron key file
$K = "$dir/cron.php";
t('key: no file gives no key', gm_cron_key($K) === '');
file_put_contents($K, '<?php return ["key" => "' . str_repeat('k', 31) . '"];');
t('key: 31 characters is too short', gm_cron_key($K) === '');
file_put_contents($K, '<?php return ["key" => "' . str_repeat('k', 32) . '"];');
t('key: 32 characters is used', gm_cron_key($K) === str_repeat('k', 32));
file_put_contents($K, '<?php return "' . str_repeat('k', 40) . '";');
t('key: a file that returns a string gives no key', gm_cron_key($K) === '');
file_put_contents($K, '<?php return ["key" => 12345678901234567890123456789012345];');
t('key: a key that is not a string gives no key', gm_cron_key($K) === '');
file_put_contents($K, '<?php return [ "key" => ');
t('key: a broken file gives no key', gm_cron_key($K) === '');
t('key: the example file has no key', gm_cron_key("$root/groveminder-secrets/cron.php.example") === '');

// the template, from the visitor-safe vars
$defaults = json_decode(file_get_contents("$root/email-templates.json"), true);
$vars = ['name' => 'Rue', 'service' => 'Garden Tidy', 'date' => '2030-06-10', 'time' => ' at 9:30', 'policy' => '',
         'siteName' => "Wren's Garden Care", 'bookingLink' => '', 'notes' => 'zed-notes'];
$m = render_template('booking_reminder', $vars, [], $defaults);
t('template: there are fifteen default templates (B46b booking_reminder_sms)', count($defaults) === 15);
t('template: booking_reminder says how to change', strpos($m[1], 'Need to change? Just reply to this email.') !== false);
t('template: it names the date and time', strpos($m[1], '2030-06-10 at 9:30') !== false && strpos($m[0], '2030-06-10') !== false);
t('template: no booking link and no notes placeholder', strpos($defaults['booking_reminder']['body'], '{bookingLink}') === false
    && strpos($defaults['booking_reminder']['body'], '{notes}') === false);
$m = render_template('booking_reminder', $vars, ['booking_reminder' => ['subject' => 'Saved {name}', 'body' => 'x']], $defaults);
t('template: a saved booking_reminder wins', $m[0] === 'Saved Rue');

// the entry points, in mailer.php's own text
$src = str_replace("\r\n", "\n", file_get_contents("$root/mailer.php"));
$cli = strpos($src, "PHP_SAPI === 'cli' && (\$_SERVER['argv'][1] ?? '') === 'cron'");
t('CLI: the cron branch comes before hp_require_post()', $cli !== false && $cli < strpos($src, "\nhp_require_post();"));
t('cron_status: hp_require_admin() comes first', preg_match("/\\\$form === 'cron_status'\\) \\{\n\s*hp_require_admin\\(\\);\n\s*hp_json\\(gm_cron_status\\(\\)\\);/", $src) === 1);
t('cron: the key is compared with hash_equals', strpos($src, 'hash_equals($key, $given)') !== false);

// B45 (php-8): the operator's link lines are built by one helper
$id = 'Ab12Cd34Ef56Gh78Ij90';
t('B45: gm_link_line builds the line', gm_link_line('Review it', 'https://example.test/', 'admin.html#booking=', $id) === "\n\nReview it: https://example.test/admin.html#booking=$id");
t('B45: gm_link_line gives nothing without a siteUrl', gm_link_line('Review it', '', 'admin.html#booking=', $id) === '');
t('B45: gm_link_line gives nothing for a bad id', gm_link_line('Review it', 'https://example.test/', '#quote=', 'short') === ''
    && gm_link_line('Review it', 'https://example.test/', '#quote=', $id . 'x') === '' && gm_link_line('Review it', 'https://example.test/', '#quote=', [$id]) === '');

array_map('unlink', glob("$dir/*"));
rmdir($dir);
echo "reminder unit pass $pass fail $fail\n";
exit($fail ? 1 : 0);
