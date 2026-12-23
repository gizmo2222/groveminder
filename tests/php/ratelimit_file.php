<?php
// Test helper, run from the command line against a scratch copy of the site.
//   php ratelimit_file.php <site dir> dir                   private folder in use ('' if none)
//   php ratelimit_file.php <site dir> file <bucket> <who>   path of that bucket's file
//   php ratelimit_file.php <site dir> limit <bucket> <perIp 0|1>   prints allowed or refused
//   php ratelimit_file.php <site dir> reminders             that copy's reminder queue file (B14b)
//   php ratelimit_file.php <site dir> busy                  that copy's busy-calendar file (B30)
//   php ratelimit_file.php <site dir> oldtag                the name part used before the install secret (B53)
//   php ratelimit_file.php <site dir> secret                that copy's install secret (B53; DOCUMENT_ROOT from the environment)
//   php ratelimit_file.php <site dir> key <ip>              the per-IP bucket key for that address (B48)
$site = $argv[1]; $mode = $argv[2];
if (getenv('DOCUMENT_ROOT') !== false) $_SERVER['DOCUMENT_ROOT'] = getenv('DOCUMENT_ROOT');
require $site . '/hp-lib.php';
if ($mode === 'dir') { echo hp_data_dir(), "\n"; exit; }
if ($mode === 'reminders') { echo hp_data_dir() . '/reminders-' . hp_site_tag(hp_data_dir()) . ".json\n"; exit; }
if ($mode === 'busy') { echo hp_data_dir() . '/busy-' . hp_site_tag(hp_data_dir()) . ".json\n"; exit; }
if ($mode === 'oldtag') { echo substr(md5(dirname((new ReflectionFunction('hp_data_dir'))->getFileName())), 0, 12), "\n"; exit; }
if ($mode === 'secret') { echo hp_data_secret(hp_data_dir()), "\n"; exit; }
if ($mode === 'key') { $_SERVER['REMOTE_ADDR'] = $argv[3]; echo hp_client_key(), "\n"; exit; }
if ($mode === 'file') { echo hp_rl_path(hp_data_dir(), $argv[3], $argv[4]), "\n"; exit; }
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
echo hp_rate_limit($argv[3], 5, 3600, $argv[4] === '1') ? "allowed\n" : "refused\n";
