#!/usr/bin/env bash
# Local PHP checks with php -S. Nothing leaves this machine: the PHP runs from a
# scratch copy whose Firestore URL points at a closed local port, and mail()
# goes to a local SMTP sink. Run from the repo root: bash tests/php/run.sh
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=$(mktemp -d)
SITE="$WORK/site"; MAIL="$WORK/mail.log"; PORT=${PHP_TEST_PORT:-8099}; SMTP=${SMTP_PORT:-2525}
mkdir -p "$SITE"
cp "$ROOT"/{hp-lib.php,mailer.php,ical-proxy.php,cal-push.php,email-templates.json,site-config.js} "$SITE/"
# Point Firestore at a closed local port, so settings and admin checks fail locally.
sed -i 's#https://firestore.googleapis.com#https://127.0.0.1:9#' "$SITE/hp-lib.php"
# A second copy where the admin check is skipped, to test what ical-proxy does after it.
mkdir -p "$WORK/admin"; cp "$SITE"/* "$WORK/admin/"
sed -i 's#^function hp_require_admin() {#function hp_require_admin() { return "test";#' "$WORK/admin/hp-lib.php"

python "$ROOT/tests/php/smtp_sink.py" $SMTP "$MAIL" & SINK=$!
TMPDIR_PHP="$WORK/tmp"; mkdir -p "$TMPDIR_PHP"
PHPOPTS=(-d SMTP=127.0.0.1 -d smtp_port=$SMTP -d sendmail_from=sink@localhost -d sys_temp_dir="$TMPDIR_PHP")
php "${PHPOPTS[@]}" -S 127.0.0.1:$PORT -t "$SITE" >/dev/null 2>&1 & PHPS=$!
php "${PHPOPTS[@]}" -S 127.0.0.1:$((PORT+1)) -t "$WORK/admin" >/dev/null 2>&1 & PHPA=$!
trap 'kill $SINK $PHPS $PHPA ${PHPF:-} ${PHPI:-} 2>/dev/null; rm -rf "$WORK"' EXIT
sleep 2

PASS=0; FAIL=0
check() {  # name, expected substring, actual
  if [[ "$3" == *"$2"* ]]; then PASS=$((PASS+1)); echo "ok   $1"
  else FAIL=$((FAIL+1)); echo "FAIL $1 — expected '$2', got: ${3:0:200}"; fi
}
refute() { # name, forbidden substring, actual
  if [[ "$3" != *"$2"* ]]; then PASS=$((PASS+1)); echo "ok   $1"
  else FAIL=$((FAIL+1)); echo "FAIL $1 — found '$2'"; fi
}
U=http://127.0.0.1:$PORT; A=http://127.0.0.1:$((PORT+1))
post() { curl -s -w ' HTTP%{http_code}' -X POST -H 'Content-Type: application/json' "$@"; }
jwt() { printf 'e30.%s.sig' "$(printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '=')"; }

# hp-lib.php is a library, never an endpoint
check 'hp-lib.php refuses direct access' 'HTTP404' "$(curl -s -w ' HTTP%{http_code}' $U/hp-lib.php)"
# Method and size limits
check 'mailer refuses GET' 'HTTP405' "$(curl -s -w ' HTTP%{http_code}' $U/mailer.php)"
{ printf '{"form":"booking","x":"'; head -c 70000 /dev/zero | tr '\0' 'a'; printf '"}'; } > "$WORK/big.json"
check 'mailer rejects a body over 64KB' 'HTTP400' "$(post --data-binary @"$WORK/big.json" $U/mailer.php)"
check 'mailer rejects an unknown form' 'HTTP400' "$(post -d '{"form":"nope"}' $U/mailer.php)"

# Admin-only forms and endpoints
check 'admin form without a token' 'HTTP401' "$(post -d '{"form":"booking_confirmed"}' $U/mailer.php)"
check 'admin form with a junk token' 'HTTP401' "$(post -H 'X-Firebase-Token: junk' -d '{"form":"booking_confirmed"}' $U/mailer.php)"
check 'admin form with a path in the uid' 'HTTP401' "$(post -H "X-Firebase-Token: $(jwt '{"sub":"../config/settings"}')" -d '{"form":"booking_confirmed"}' $U/mailer.php)"
check 'admin form with a forged token is refused' 'HTTP403' "$(post -H "X-Firebase-Token: $(jwt '{"sub":"boss"}')" -d '{"form":"booking_confirmed"}' $U/mailer.php)"
check 'ical-proxy without a token' 'HTTP401' "$(post -d '{"url":"https://example.test/a.ics"}' "$U/ical-proxy.php")"
check 'cal-push without a token' 'HTTP401' "$(post -d '{}' $U/cal-push.php)"
check 'cal-push refuses GET' 'HTTP405' "$(curl -s -w ' HTTP%{http_code}' $U/cal-push.php)"

# ical-proxy input checks (admin check skipped in this copy)
check 'ical-proxy refuses http://' 'HTTP400' "$(post -d '{"url":"http://127.0.0.1:$PORT/"}' "$A/ical-proxy.php")"
check 'B45: ...and says to use https' 'Please use an https:// calendar link. HTTP400' "$(post -d '{"url":"http://127.0.0.1:9/"}' "$A/ical-proxy.php")"
check 'B45: text that is not a URL gets the same answer' 'Please use an https:// calendar link. HTTP400' "$(post -d '{"url":"not a url"}' "$A/ical-proxy.php")"
check 'B45: a blank url is Missing url' 'Missing url HTTP400' "$(post -d '{"url":"  "}' "$A/ical-proxy.php")"
check 'ical-proxy refuses file://' 'HTTP400' "$(post -d '{"url":"file:///etc/passwd"}' "$A/ical-proxy.php")"
check 'icalproxy-1: ical-proxy refuses GET with 405' 'HTTP405' "$(curl -s -w ' HTTP%{http_code}' "$A/ical-proxy.php?url=https://example.test/a.ics")"
check 'icalproxy-1: ical-proxy ignores a url in the query string' 'HTTP405' "$(curl -s -w ' HTTP%{http_code}' "$A/ical-proxy.php?url=https://93.184.216.34/")"
check 'ical-proxy refuses a non-string url' 'HTTP400' "$(post -d '{"url":["https://example.test/"]}' "$A/ical-proxy.php")"
check 'ical-proxy refuses a missing url' 'HTTP400' "$(post -d '{}' "$A/ical-proxy.php")"
# Private and internal addresses are refused before any request is made (400, not 502 = nothing connected out)
check 'ical-proxy refuses an https loopback URL' 'HTTP400' "$(post -d '{"url":"https://127.0.0.1:9/"}' "$A/ical-proxy.php")"
check 'ical-proxy says why' 'private or internal' "$(post -d '{"url":"https://127.0.0.1:9/"}' "$A/ical-proxy.php")"
check 'ical-proxy refuses a name that resolves to loopback' 'HTTP400' "$(post -d '{"url":"https://localhost:9/"}' "$A/ical-proxy.php")"
check 'ical-proxy refuses the metadata address' 'HTTP400' "$(post -d '{"url":"https://169.254.169.254/latest/"}' "$A/ical-proxy.php")"
check 'ical-proxy refuses an IPv6 loopback URL' 'HTTP400' "$(post -d '{"url":"https://[::1]:9/"}' "$A/ical-proxy.php")"
check 'ical-proxy refuses a private address' 'HTTP400' "$(post -d '{"url":"https://10.0.0.1/"}' "$A/ical-proxy.php")"
# Address ranges, redirect hops (loopback, http, 4th redirect), the 5 MB cap, the CalDAV host check and the secrets file
UNIT=$(php "$ROOT/tests/php/calendar_unit.php" "$ROOT" 2>&1); echo "$UNIT" | grep -v '^ok'
check 'calendar unit checks (L2, L3, L4, L12)' 'fail 0' "$UNIT"

# L12 end to end: the server calendar file (one folder above the web folder) wins over what the browser sends
mkdir -p "$WORK/groveminder-secrets"; SEC="$WORK/groveminder-secrets/calendar.php"
dis() { post -d "{\"method\":\"caldav_discover\",\"cal\":$1}" $A/cal-push.php; }
check 'cal-push without a server file uses the request login' 'must start with https' "$(dis '{"caldavUrl":"http://127.0.0.1:9/","caldavUser":"u","caldavPass":"p"}')"
printf '<?php return ["caldavUser" => "srv"];' > "$SEC"
check 'with a server file, the request login is ignored' 'No CalDAV username or password' "$(dis '{"caldavUrl":"http://127.0.0.1:9/","caldavUser":"u","caldavPass":"p"}')"
# e6: the message must not send the operator back to Settings, where a login can never work now
r=$(dis '{"caldavUrl":"http://127.0.0.1:9/","caldavUser":"u","caldavPass":"p"}')
check 'e6: the no-login message names the server calendar file' 'in the server calendar file' "$r"
refute 'e6: ...and does not say to add a login in Settings' 'Add them in Settings' "$r"
printf '<?php return ["caldavUser" => "srv", "caldavPass" => "pw"];' > "$SEC"
check 'calpush-2: a server password with no caldavUrl is refused (discover)' 'Set caldavUrl in the server calendar file' "$(dis '{"caldavUrl":"https://evil.example/"}')"
check 'calpush-2: ...with HTTP400' 'HTTP400' "$(post -d '{"method":"caldav_discover","cal":{"caldavUrl":"https://evil.example/"}}' $A/cal-push.php)"
check 'calpush-2: ...and for a push' 'Set caldavUrl in the server calendar file' "$(post -d '{"method":"caldav","cal":{"caldavUrl":"https://evil.example/"}}' $A/cal-push.php)"
check 'calpush-2: ...but email pushes still work' 'ok' "$(post -d '{"method":"none","cal":{}}' $A/cal-push.php)"
printf '<?php return ["caldavUser" => "srv", "caldavPass" => "pw", "caldavUrl" => "http://127.0.0.1:9/"];' > "$SEC"
check 'with a server file, its login is used' 'must start with https' "$(dis '{"caldavUrl":"http://127.0.0.1:9/","caldavUser":"u","caldavPass":"p"}')"
printf '<?php return ["caldavUser" => "srv", "caldavPass" => "pw", "caldavUrl" => "https://caldav.icloud.com/"];' > "$SEC"
check 'a CalDAV host outside the file address is refused' 'not on the host set' "$(dis '{"caldavUrl":"https://evil.example/"}')"
# B41: the file's caldavExactHost refuses a sibling under the same domain; the request cannot turn it off
printf '<?php return ["caldavUser" => "srv", "caldavPass" => "pw", "caldavUrl" => "https://127.0.0.1:9/", "caldavExactHost" => true];' > "$SEC"
check 'B41: exact host in the file: the file host itself is still used' 'private or internal' "$(dis '{"caldavUrl":"https://127.0.0.1:9/x/"}')"
printf '<?php return ["caldavUser" => "srv", "caldavPass" => "pw", "caldavUrl" => "https://me.dav.example.test/", "caldavExactHost" => true];' > "$SEC"
check 'B41: exact host in the file: a sibling host is refused' 'not on the host set' "$(dis '{"caldavUrl":"https://you.dav.example.test/","caldavExactHost":false}')"
printf '<?php return ["caldavUser" => "srv", "caldavPass" => "pw", "caldavUrl" => "https://me.dav.example.test/"];' > "$SEC"
refute 'B41: without it, a sibling host passes the file check' 'not on the host set' "$(dis '{"caldavUrl":"https://you.dav.example.test/"}')"
check 'B41: the request alone can turn it on' 'not on the host set' "$(dis '{"caldavUrl":"https://you.dav.example.test/","caldavExactHost":true}')"
printf '<?php return "nope";' > "$SEC"
check 'a broken server file is an error, not a fallback' 'must return an array' "$(dis '{"caldavUser":"u","caldavPass":"p"}')"
rm -rf "$WORK/groveminder-secrets"

# ── Mailer ────────────────────────────────────────────────────────────────────
# The admin copy ($A) is the one with saved settings: its hp_public_settings() reads
# settings.json instead of Firestore, so the admin address, services and custom
# templates can be set. It has its own rate-limit files (its folder differs from $SITE's).
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"},{"name":"Hedge Care"}]}
EOF
sed -i 's#^function hp_public_settings() {#function hp_public_settings() { return json_decode(file_get_contents(__DIR__ . "/settings.json"), true);#' "$WORK/admin/hp-lib.php"
RL() { php "$ROOT/tests/php/ratelimit_file.php" "$@"; }
mail_to() { python -I "$ROOT/tests/php/mail_to.py" "$MAIL" "$1"; }
count() { grep -c '^### MESSAGE' <<< "$1"; }
# A mailer request the way the page sends it: 5 seconds after load, honeypot empty
hdr() { python -I -c "import sys;sys.stdout.reconfigure(newline='\n');print('\n\n'.join(m.split('\n\n',1)[0] for m in open(sys.argv[1],encoding='utf-8').read().split('=====END=====\n')))" "$MAIL"; }
mp() { post -d "{\"form\":\"$2\",\"website\":\"\",\"elapsed\":5000,\"vars\":$3}" "$1/mailer.php"; }
# The per-IP buckets of those copies (hourly and B48's daily), emptied
rmrl() { for c in "$@"; do rm -f "$(RL "$WORK/$c" file mail 127.0.0.1)" "$(RL "$WORK/$c" file mail-day 127.0.0.1)"; done; }
fresh() { rmrl admin site; : > "$MAIL"; }

# L1: bot checks on the server. Each of these answers ok and sends nothing.
for body in \
  '{"form":"booking","website":"x","elapsed":5000,"vars":{"email":"a@b.test"}}' \
  '{"form":"booking","vars":{"email":"a@b.test"}}' \
  '{"form":"booking","elapsed":2999,"vars":{"email":"a@b.test"}}' \
  '{"form":"booking","elapsed":"soon","vars":{"email":"a@b.test"}}'; do
  : > "$MAIL"
  check "bot check answers ok: ${body:0:60}" '"ok":true' "$(post -d "$body" $A/mailer.php)"
  sleep 1; refute '  …and sends nothing' '=====END' "$(cat "$MAIL")"
done
fresh
check 'a real visitor (website empty, elapsed 3000) is let through' '"ok":true' "$(post -d '{"form":"booking","website":"","elapsed":3000,"vars":{"email":"real@example.test"}}' $A/mailer.php)"
sleep 1; check '  …and the admin notification arrives' 'RCPT TO:<admin@example.test>' "$(cat "$MAIL")"
check 'index.html notify() sends the honeypot value' 'website: trap ? trap.value' "$(grep -n 'JSON.stringify({ form, vars' "$ROOT/index.html")"
check 'index.html notify() sends the elapsed time (B37: sinceLoad)' 'elapsed: sinceLoad()' "$(grep -n 'JSON.stringify({ form, vars' "$ROOT/index.html")"
check 'each of the 4 hidden inputs is tied to its form' '4' "$(grep -c 'name="website" data-notify="\(booking\|reference\|question\|rates\)"' "$ROOT/index.html")"

# M2: a visitor copy has none of the visitor's words in it
fresh
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}],"emailTemplates":{"booking_visitor":{"subject":"S[{service}] D[{date}] N[{name}]","body":"service=[{service}]\ndate=[{date}]\nname=[{name}]\nemail=[{email}]\nphone=[{phone}]\ntime=[{time}]\nnotes=[{notes}]\nquestion=[{question}]\ndetails=[{details}]\nsite=[{siteName}]"}}}
EOF
v='{"name":"Click evil-name.test","email":"victim@example.test","phone":"evil-phone","service":"Garden Tidy","date":"2026-12-01","time":"10:00","notes":"evil-notes.test","question":"evil-question","details":"evil-details"}'
mp $A booking "$v" >/dev/null; sleep 1
m=$(mail_to victim@example.test)
check 'a saved service name and a valid date are kept' $'service=[Garden Tidy]\ndate=[2026-12-01]' "$m"
check '  …also in the subject' 'S[Garden Tidy] D[2026-12-01] N[]' "$m"
check 'every other placeholder is blanked' $'name=[]\nemail=[]\nphone=[]\ntime=[]\nnotes=[]\nquestion=[]\ndetails=[]\nsite=[' "$m"
refute 'no visitor text reaches the visitor copy' 'evil' "$m"
check 'the admin notification still has the visitor text' 'evil-notes.test' "$(mail_to admin@example.test)"
fresh
v='{"name":"Eve","email":"victim2@example.test","service":"Free iPhone http://evil-service.test","date":"http://evil-date.test"}'
mp $A booking "$v" >/dev/null; sleep 1; m=$(mail_to victim2@example.test)
check 'a service that is not saved is blanked' $'service=[]\ndate=[]' "$m"
refute '  …nothing from the request survives' 'evil' "$m"
fresh
mp $A booking '{"email":"victim3@example.test","service":"garden tidy","date":"2026-02-30"}' >/dev/null; sleep 1
check 'the service must match exactly, and the date must be real' $'service=[]\ndate=[]' "$(mail_to victim3@example.test)"
fresh
mp $A booking '{"email":"victim4@example.test","service":"Garden Tidy ","date":"2026-12-01 <b>"}' >/dev/null; sleep 1
check 'a date with anything after it is blanked' 'date=[]' "$(mail_to victim4@example.test)"
# The default visitor templates read well without a name
fresh
mp $A question '{"name":"Zed Q","email":"zed@example.test","question":"zed-question"}' >/dev/null; sleep 1
m=$(mail_to zed@example.test)
check 'the default visitor copy opens with Hello,' 'Hello,' "$m"
refute '  …without the visitor name or question' 'Zed' "$m"
refute '  …and without a stray placeholder' '{' "$m"
refute '  …or an empty-name greeting' 'Hi ,' "$m"
check 'B4: the default visitor copy promises a reply within 24 hours' 'email within 24 hours.' "$m"
check '  …all four visitor templates carry {replyWindow} (B33c quote_accepted_visitor)' '4' "$(grep -c '{replyWindow}' "$ROOT/email-templates.json")"
fresh
sed -i 's#// replyWindow:            "within 24 hours",#replyWindow: "within two working days",#' "$WORK/admin/site-config.js"
mp $A question '{"email":"rw@example.test","question":"q"}' >/dev/null
mp $A rates '{"email":"rw2@example.test","service":"Garden Tidy"}' >/dev/null; sleep 1
check '  …copy.replyWindow in site-config.js replaces it in the question copy' 'email within two working days.' "$(mail_to rw@example.test)"
check '  …and in the rates copy' 'details within two working days.' "$(mail_to rw2@example.test)"
sed -i 's#replyWindow: "within two working days",#// replyWindow:            "within 24 hours",#' "$WORK/admin/site-config.js"
check 'the default visitor templates use no free-text placeholder' '0' "$(grep -E '"(booking|question|rates|reference)_visitor"' "$ROOT/email-templates.json" | grep -c -E '\{(name|email|phone|notes|question|details|time)\}')"

# M2: quotas. At most 2 visitor copies a day per address (any letter case), 50 a day in all.
fresh
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test"}
EOF
mp $A booking '{"name":"a","email":"rep@example.test"}' >/dev/null
mp $A booking '{"name":"b","email":"rep@example.test"}' >/dev/null
r=$(mp $A booking '{"name":"c","email":"REP@Example.test"}'); sleep 1
check 'a 3rd request to one address still answers ok' '"ok":true' "$r"
check 'only 2 visitor copies reach one address in a day' '2' "$(count "$(mail_to rep@example.test)")"
check '  …the admin got all 3 notifications' '3' "$(count "$(mail_to admin@example.test)")"
# Phase 4 mailer-2: a +tag or Gmail dots do not make a new address for the quota
fresh
mp $A booking '{"name":"a","email":"rep2@gmail.com"}' >/dev/null
mp $A booking '{"name":"b","email":"r.e.p2+x@gmail.com"}' >/dev/null
mp $A booking '{"name":"c","email":"rep2+y@googlemail.com"}' >/dev/null; sleep 1
check 'mailer-2: spellings of one Gmail mailbox share the 2-a-day quota' '2' "$(grep -ci 'RCPT TO:<[^>]*mail\.com>' "$MAIL")"
# Phase 4 mailer-5: a quoted local part (which can hide a comma) is not used as a recipient
fresh
mp $A booking '{"name":"a","email":"\"x,victim@evil.test\"@example.test"}' >/dev/null; sleep 1
refute 'mailer-5: a quoted local part gets no visitor copy' 'evil.test' "$(grep '^RCPT\|^>>' "$MAIL")"
check '  …the admin notification still goes' '1' "$(count "$(mail_to admin@example.test)")"
# Phase 4 mailer-4: wrong JSON types answer 400/401, never a PHP error
check 'mailer-4: a form that is an array is refused (400)' 'HTTP400' "$(post -d '{"form":[]}' $U/mailer.php)"
check 'mailer-4: a vars name that is an array is ignored' '"ok":true' "$(mp $A booking '{"name":["x"],"email":"arr@example.test"}')"
# Visitor bucket spent: copies stop, notifications go on
fresh
python -I -c "import time,json;print(json.dumps([int(time.time())]*50))" > "$(RL "$WORK/admin" file mail-visitor '*')"
r=$(mp $A booking '{"name":"d","email":"late@example.test"}'); sleep 1
check 'with the visitor quota spent the request still answers ok' '"ok":true' "$r"
check '  …no visitor copy is sent' '0' "$(count "$(mail_to late@example.test)")"
check '  …but the admin notification is' '1' "$(count "$(mail_to admin@example.test)")"
rm -f "$(RL "$WORK/admin" file mail-visitor '*')"
# Admin bucket spent: the request is refused, but a visitor-only form still works
fresh
python -I -c "import time,json;print(json.dumps([int(time.time())]*100))" > "$(RL "$WORK/admin" file mail-all '*')"
check 'with the admin quota spent a notifying form is refused' 'HTTP429' "$(mp $A booking '{"name":"e","email":"x1@example.test"}')"
check '  …a visitor-only form (reference) is not' '"ok":true' "$(mp $A reference '{"name":"e","email":"x2@example.test"}')"
sleep 1; check '  …and its copy is sent' '1' "$(count "$(mail_to x2@example.test)")"
rm -f "$(RL "$WORK/admin" file mail-all '*')"

# M4: the From domain comes from mailDomain, not from the request's Host header
fresh
curl -s -X POST -H 'Content-Type: application/json' -H 'Host: evil.example' -d '{"form":"booking","elapsed":5000,"vars":{"email":"f@example.test"}}' $A/mailer.php >/dev/null; sleep 1
check 'without mailDomain the From falls back to SERVER_NAME (so themes must set it)' 'From: noreply@127.0.0.1' "$(cat "$MAIL")"
fresh
sed -i 's#mailDomain: ""#mailDomain: "Mail.Example.test"#' "$WORK/admin/site-config.js"
curl -s -X POST -H 'Content-Type: application/json' -H 'Host: evil.example' -d '{"form":"booking","elapsed":5000,"vars":{"email":"f@example.test"}}' $A/mailer.php >/dev/null; sleep 1
m=$(cat "$MAIL")
check 'with mailDomain set the From uses it (lower-cased)' 'From: noreply@mail.example.test' "$m"
refute '  …and not the Host header' 'evil.example' "$m"
fresh
sed -i 's#mailDomain: "Mail.Example.test"#mailDomain: "bad domain"#' "$WORK/admin/site-config.js"
curl -s -X POST -H 'Content-Type: application/json' -H 'Host: evil.example' -d '{"form":"booking","elapsed":5000,"vars":{"email":"f@example.test"}}' $A/mailer.php >/dev/null; sleep 1
check 'an invalid mailDomain is ignored (SERVER_NAME fallback)' 'From: noreply@127.0.0.1' "$(cat "$MAIL")"
check 'site-config.js and the demo config both define mailDomain' '2' "$(grep -l '^    mailDomain: ""' "$ROOT/site-config.js" "$ROOT/site-config.demo.js" | wc -l | tr -d ' ')"

# L9: rate-limit files sit in a private folder, and the site-wide buckets fail closed
check 'rate-limit files are kept in groveminder-data beside the site folder' 'groveminder-data/rl-' "$(RL "$WORK/site" file mail 127.0.0.1)"
check '  …and the folder holds them' 'rl-' "$(ls "$WORK/groveminder-data")"
check '  …and an .htaccess that denies everyone (repo-2: in a subfolder install it is in a web root)' 'Require all denied' "$(cat "$WORK/groveminder-data/.htaccess")"
refute '  …and the site folder gets no data/ folder' 'data' "$(ls "$SITE")"
mkdir -p "$WORK/fb/site"; cp "$SITE"/hp-lib.php "$WORK/fb/site/"; : > "$WORK/fb/groveminder-data"
check 'if groveminder-data cannot be made, data/ inside the site is used' '/data' "$(RL "$WORK/fb/site" dir)"
check '  …with an .htaccess that denies everyone' 'Require all denied' "$(cat "$WORK/fb/site/data/.htaccess")"
check '  …and the limiter works there' 'allowed' "$(RL "$WORK/fb/site" limit probe 1)"
mkdir -p "$WORK/fc/site"; cp "$SITE"/hp-lib.php "$WORK/fc/site/"; : > "$WORK/fc/groveminder-data"; : > "$WORK/fc/site/data"
check 'with no usable folder a per-IP bucket fails open' 'allowed' "$(RL "$WORK/fc/site" limit probe 1)"
check '  …and a site-wide bucket fails closed' 'refused' "$(RL "$WORK/fc/site" limit probe 0)"
# d2: the failure is logged (to stderr under the CLI), naming the bucket and the folders tried
check 'd2: a site-wide bucket failing closed is logged with its name' "bucket 'probe' failed closed" "$(RL "$WORK/fc/site" limit probe 0 2>&1)"
check 'd2: ...and the folders tried are named' 'no writable data folder' "$(RL "$WORK/fc/site" limit probe 0 2>&1)"
refute 'd2: a per-IP bucket failing open is not logged as failing closed' 'failed closed' "$(RL "$WORK/fc/site" limit probe 1 2>&1)"
# …the same over HTTP: a bucket file that cannot be opened (a folder stands in its place)
fresh
f=$(RL "$WORK/admin" file mail-all '*'); rm -f "$f"; mkdir "$f"
check 'an unusable site-wide bucket refuses the request (fails closed)' 'HTTP429' "$(mp $A booking '{"name":"g","email":"g@example.test"}')"
rmdir "$f"
fresh
f=$(RL "$WORK/admin" file mail 127.0.0.1); rm -f "$f"; mkdir "$f"
check 'an unusable per-IP bucket lets the request through (fails open)' '"ok":true' "$(mp $A booking '{"name":"g","email":"g@example.test"}')"
rmdir "$f"
check 'tools/deploy.sh never mentions the data folders (so never uploads or deletes them)' '0' "$(grep -c -E 'groveminder-data|/data|rl-' "$ROOT/tools/deploy.sh")"

# ── Security review 2026-12-23: B48, B50, B51, B53, B54 ──
# B48: an IPv6 address counts as its /64; IPv4, also written as ::ffff:a.b.c.d, as itself
check 'B48: an IPv6 address is keyed on its /64' '2001:db8:1:2::/64' "$(RL "$SITE" key 2001:db8:1:2:aaaa:bbbb:cccc:1)"
check '  …so another address in that /64 shares the bucket' '2001:db8:1:2::/64' "$(RL "$SITE" key 2001:db8:1:2::ffff)"
check '  …a mapped IPv4 address is the IPv4 address' '203.0.113.5' "$(RL "$SITE" key ::ffff:203.0.113.5)"
check '  …and IPv4 is unchanged' '203.0.113.5' "$(RL "$SITE" key 203.0.113.5)"
# B48: 15 a day per address, next to 5 an hour
fresh
python -I -c "import time,json;print(json.dumps([int(time.time())]*15))" > "$(RL "$WORK/admin" file mail-day 127.0.0.1)"
check 'B48: with the daily per-address cap spent a booking is refused' 'HTTP429' "$(mp $A booking '{"name":"h","email":"h@example.test"}')"
sleep 1; check '  …and nothing is mailed' '0' "$(count "$(cat "$MAIL")")"
fresh
python -I -c "import time,json;print(json.dumps([int(time.time())]*14))" > "$(RL "$WORK/admin" file mail-day 127.0.0.1)"
check '  …one short of it, the booking goes' '"ok":true' "$(mp $A booking '{"name":"h","email":"h@example.test"}')"
fresh
# B51: the public forms take a JSON body only
check 'B51: a text/plain booking is refused (415)' 'HTTP415' "$(curl -s -w ' HTTP%{http_code}' -X POST -H 'Content-Type: text/plain' -d '{"form":"booking","elapsed":5000,"vars":{"email":"t@example.test"}}' $A/mailer.php)"
check '  …and so is a form-encoded one' 'HTTP415' "$(curl -s -w ' HTTP%{http_code}' -X POST -d '{"form":"question","elapsed":5000,"vars":{"email":"t@example.test"}}' $A/mailer.php)"
sleep 1; check '  …and nothing is mailed' '0' "$(count "$(cat "$MAIL")")"
check '  …JSON with a charset is accepted' '"ok":true' "$(curl -s -X POST -H 'Content-Type: Application/JSON; charset=utf-8' -d '{"form":"booking","website":"","elapsed":5000,"vars":{"email":"t@example.test"}}' $A/mailer.php)"
fresh
# B50: the admin-only mail forms share 200 a day; ical-proxy.php and busy_feed imports share 60 a day
MA="$(RL "$WORK/admin" file mail-admin '*')"
python -I -c "import time,json;print(json.dumps([int(time.time())]*200))" > "$MA"
check 'B50: with the admin mail ceiling spent a confirmation is refused' 'HTTP429' "$(post -d '{"form":"booking_confirmed","vars":{"name":"c","email":"c@example.test","service":"Garden Tidy","date":"2030-06-10"}}' $A/mailer.php)"
sleep 1; check '  …and nothing is mailed' '0' "$(count "$(cat "$MAIL")")"
: > "$MA"
r=$(post -d '{"form":"booking_declined","vars":{"name":"c","email":"c@example.test","service":"Garden Tidy","date":"2030-06-10"}}' $A/mailer.php)
check '  …below it the form is sent and counted' '1' "$(python -I -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$MA")"
rm -f "$MA"; fresh
IB="$(RL "$WORK/admin" file ical '*')"
python -I -c "import time,json;print(json.dumps([int(time.time())]*60))" > "$IB"
check 'B50: with the calendar ceiling spent ical-proxy refuses (429)' 'Too many calendar syncs today. Try again tomorrow. HTTP429' "$(post -d '{"url":"https://93.184.216.34/a.ics"}' $A/ical-proxy.php)"
check '  …and a busy_feed import is refused too' 'HTTP429' "$(post -d '{"form":"busy_feed","url":"https://93.184.216.34/a.ics"}' $A/mailer.php)"
check '  …but removing the busy feed still works' '"ok":true' "$(post -d '{"form":"busy_feed","url":""}' $A/mailer.php)"
: > "$IB"
post -d '{"url":"not a url"}' $A/ical-proxy.php >/dev/null
check '  …below it a sync is counted' '1' "$(python -I -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$IB")"
rm -f "$IB"
# B53: a random install secret, kept once per data folder, is part of every data file name
SEC="$WORK/groveminder-data/install-secret.php"
check 'B53: the data folder holds an install secret in a .php file' "<?php return '" "$(cat "$SEC")"
check '  …32 hex characters long' '32' "$(RL "$SITE" secret | tr -d '\r\n' | grep -E '^[0-9a-f]{32}$' | tr -d '\n' | wc -c | tr -d ' ')"
mkdir -p "$WORK/fd/site"; cp "$SITE"/hp-lib.php "$WORK/fd/site/"
p1=$(RL "$WORK/fd/site" file mail 127.0.0.1); b1=$(RL "$WORK/fd/site" busy)
printf "<?php return '%s';\n" 0123456789abcdef0123456789abcdef > "$WORK/fd/groveminder-data/install-secret.php"
check '  …another secret gives other rate-limit file names' 'differ' "$([ "$p1" != "$(RL "$WORK/fd/site" file mail 127.0.0.1)" ] && echo differ)"
check '  …and other queue and busy file names' 'differ' "$([ "$b1" != "$(RL "$WORK/fd/site" busy)" ] && echo differ)"
refute '  …which do not contain the old path-only name' "$(RL "$WORK/fd/site" oldtag)" "$(RL "$WORK/fd/site" busy)"
printf 'garbage' > "$WORK/fd/groveminder-data/install-secret.php"
check '  …a spoiled secret file is made again' '32' "$(RL "$WORK/fd/site" secret | tr -d '\r\n' | grep -E '^[0-9a-f]{32}$' | tr -d '\n' | wc -c | tr -d ' ')"
mkdir -p "$WORK/fe/site"; cp "$SITE"/hp-lib.php "$WORK/fe/site/"
check 'B53: a data folder inside the web root is logged when the secret is made' 'inside the web root' "$(DOCUMENT_ROOT="$WORK/fe" RL "$WORK/fe/site" secret 2>&1)"
mkdir -p "$WORK/ff/site"; cp "$SITE"/hp-lib.php "$WORK/ff/site/"
refute '  …one outside it is not' 'inside the web root' "$(DOCUMENT_ROOT="$WORK/ff/site" RL "$WORK/ff/site" secret 2>&1)"
# B53: a busy file named the old way moves to the new name on the first read
NB="$(RL "$WORK/site" busy)"; OB="$WORK/groveminder-data/busy-$(RL "$WORK/site" oldtag | tr -d '\r\n').json"
rm -f "$NB"; printf '{"dates":["2099-01-01"]}' > "$OB"
check 'B53: busy dates saved under the old name are still served' '2099-01-01' "$(post -d '{"form":"busy_dates"}' $U/mailer.php)"
check '  …from the new name' '2099-01-01' "$(cat "$NB")"
check '  …and the old file is gone' 'gone' "$([ -e "$OB" ] || echo gone)"
rm -f "$NB"
# B54: deploy.sh refuses theme files that are server code or secrets, before any upload
mkdir -p "$WORK/theme/.github" "$WORK/dhome"; printf 'window.SITE_CONFIG = {};\n' > "$WORK/theme/site-config.js"; : > "$WORK/theme/.github/known_hosts"
dep() { (cd "$ROOT" && HOME="$WORK/dhome" DEPLOY_HOST=deploy.invalid DEPLOY_DEST=/x SFTP_USER=u THEME_DIR="$WORK/theme" THEME_FILES="$1" bash tools/deploy.sh 2>&1; echo " EXIT$?"); }
for f in cron.php sms.php sms.php.example cron.json extra.php calendar.php; do
  : > "$WORK/theme/$f"
  check "B54: deploy refuses a theme file named $f" 'EXIT1' "$(dep "$f")"
done
check '  …saying why' 'looks like server code or secrets' "$(dep extra.php)"

# Header injection through every visitor field (the visitor copy ignores them all; the
# admin notification carries them, so that is where an injected header would show)
sed -i 's#mailDomain: "bad domain"#mailDomain: ""#' "$WORK/admin/site-config.js"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test"}
EOF
fresh
inj='Eve\r\nBcc: victim@evil.test\r\nX-Injected: 1'
r=$(mp $A booking "{\"name\":\"$inj\",\"email\":\"ada@example.test\",\"service\":\"$inj\",\"date\":\"$inj\",\"phone\":\"$inj\",\"time\":\"$inj\",\"notes\":\"$inj\"}")
check 'booking with CRLF in every field is accepted' '"ok":true' "$r"
sleep 1; m=$(cat "$MAIL"); h=$(hdr)
check 'the visitor confirmation reached the local sink' 'RCPT TO:<ada@example.test>' "$m"
check 'the admin notification reached the local sink' 'RCPT TO:<admin@example.test>' "$m"
refute 'no injected Bcc header' $'\nBcc:' "$h"
refute 'no injected X-Injected header' $'\nX-Injected:' "$h"
refute 'no extra recipient' 'victim@evil.test>' "$m"
refute 'the injected text stays out of every header' 'evil.test' "$h"
check 'subject header is present' 'Subject: ' "$m"

fresh
mp $A booking '{"name":"Eve","email":"ada@example.test\r\nBcc: victim@evil.test"}' >/dev/null
sleep 1; refute 'a CRLF email address is not used as a recipient' 'victim@evil.test' "$(hdr; grep '^>>' "$MAIL")"

# d1: settings that cannot be read (Firestore unreachable) are an error, not a silent ok
fresh
check 'd1: unreadable settings answer 503' 'HTTP503' "$(mp $U question '{"name":"Q","email":"q@example.test","question":"lost?"}')"
sleep 1; refute 'd1: ...and nothing is sent' '=====END' "$(cat "$MAIL")"
# SR1 (review 2026-12-23): a request the settings read refuses (as one with no App Check token will
# be once B9 enforces it) must not spend the site-wide notification quota
fresh; rm -f "$(RL "$WORK/site" file mail-all '*')"
for i in 1 2 3; do mp $U booking '{"name":"Q","email":"q@example.test"}' >/dev/null; done
check 'SR1: refused at the settings read, the operator quota is not spent' 'absent' "$([ -s "$(RL "$WORK/site" file mail-all '*')" ] && cat "$(RL "$WORK/site" file mail-all '*')" || echo absent)"
fresh; : > "$(RL "$WORK/admin" file mail-all '*')"
mp $A booking '{"name":"Q","email":"q2@example.test"}' >/dev/null
check 'SR1: ...but a request that reads the settings still spends it' '1' "$(python -I -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$(RL "$WORK/admin" file mail-all '*')")"
rm -f "$(RL "$WORK/admin" file mail-all '*')"; fresh

# d3: site-config.js read with single quotes, an escaped quote, and a commented-out earlier line
mkdir -p "$WORK/sq"; cp "$SITE"/hp-lib.php "$WORK/sq/"
cat > "$WORK/sq/site-config.js" <<'EOF'
// siteName: "Old Name"
    projectId: 'my-proj',
    siteName: 'The \'Best\' Care',
    mailDomain: "mail.example.test",
EOF
cfg=$(php -r 'require $argv[1]; echo json_encode(hp_site_config());' "$WORK/sq/hp-lib.php")
check 'd3: a single-quoted projectId is read' '"projectId":"my-proj"' "$cfg"
check 'd3: an escaped quote is unescaped and a commented line is skipped' '"siteName":"The '"'"'Best'"'"' Care"' "$cfg"
check 'd3: a double-quoted value still works' '"mailDomain":"mail.example.test"' "$cfg"

# d4: a long, non-ASCII subject is folded into encoded-words of at most 75 chars and decodes back
fresh
longname=$(printf 'N%.0s' $(seq 1 60)); longsvc=$(printf 'S%.0s' $(seq 1 60))
mp $A booking "{\"name\":\"Zo\u00eb $longname\",\"service\":\"$longsvc\"}" >/dev/null; sleep 1
cat > "$WORK/subject.py" <<'EOF'
import sys, re, email.header as h
t = sys.stdin.read().replace('\r', '')
raw = re.search(r'^Subject: (.*(?:\n[ \t].*)*)', t, re.M).group(1)
ls = ['Subject: ' + raw.split('\n')[0]] + raw.split('\n')[1:]
print('lines-ok' if all(len(l) <= 76 for l in ls) else 'LINE-TOO-LONG %d' % max(len(l) for l in ls))
d = str(h.make_header(h.decode_header(raw)))
print('nonascii-ok' if chr(0xeb) in d else 'NONASCII-LOST')
print(d)
EOF
sub=$(hdr | python -I "$WORK/subject.py")
check 'd4: every Subject line is at most 76 chars' 'lines-ok' "$sub"
check 'd4: the subject decodes back to the full text' "$longname" "$sub"
check 'd4: ...with the non-ASCII character intact' 'nonascii-ok' "$sub"
check 'd4: ...including the service' "$longsvc" "$sub"

# ── Coverage pass: branches the checks above did not reach ────────────────────
# hp_input: a body that is not a JSON object
check 'hp_input: text that is not JSON is 400' 'HTTP400' "$(post -d 'not json' $A/mailer.php)"
check 'hp_input: a JSON string is 400, not a crash' 'HTTP400' "$(post -d '"just text"' $A/mailer.php)"
check 'hp_input: a JSON number is 400' 'HTTP400' "$(post -d '5' $A/mailer.php)"
check 'hp_input: an empty body is 400' 'Invalid JSON' "$(post -d '' $A/mailer.php)"
check 'cal-push: a body that is not JSON is 400' 'HTTP400' "$(post -d 'nope' $A/cal-push.php)"

# hp_rate_limit: the window. Old hits fall out, a full bucket refuses.
RLF=$(RL "$WORK/admin" file probe 127.0.0.1)
old=$(( $(date +%s) - 4000 )); now=$(date +%s)
printf '[%s,%s,%s,%s,%s]' $old $old $old $old $old > "$RLF"
check 'rate limit: five hits older than the window do not count' 'allowed' "$(RL "$WORK/admin" limit probe 1)"
printf '[%s,%s,%s,%s,%s]' $now $now $now $now $now > "$RLF"
check 'rate limit: five hits inside the window refuse the sixth' 'refused' "$(RL "$WORK/admin" limit probe 1)"
printf '[%s,%s,%s,%s,%s]' $now $now $now $now $old > "$RLF"
check 'rate limit: four current hits and an expired one leave room for one more' 'allowed' "$(RL "$WORK/admin" limit probe 1)"
check 'rate limit: ...and then it is full' 'refused' "$(RL "$WORK/admin" limit probe 1)"
rm -f "$RLF"

# hp-lib helpers that read site-config.js: run against a folder with no config
mkdir -p "$WORK/nc"; cp "$ROOT/hp-lib.php" "$WORK/nc/"
phpnc() { php -r 'require $argv[1] . "/hp-lib.php"; '"$1" "$WORK/nc"; }
check 'hp_mail_from with no site-config.js is noreply@localhost' 'noreply@localhost' "$(phpnc 'echo hp_mail_from();')"
check 'hp_site_config with no site-config.js still gives a site name' 'siteName' "$(phpnc 'echo json_encode(hp_site_config());')"
mf() { printf 'const SITE_CONFIG = { siteName: "T", mailDomain: "%s", firebase: { projectId: "p" } };' "$1" > "$WORK/nc/site-config.js"; phpnc 'echo hp_mail_from();'; }
check 'hp_mail_from: a valid mailDomain is used as written' 'noreply@www.example.org' "$(mf 'www.example.org')"
check 'hp_mail_from: a plain domain is used as is' 'noreply@mail.example.org' "$(mf 'mail.example.org')"
check 'hp_mail_from: an invalid mailDomain falls back (no server name in the CLI: localhost)' 'noreply@localhost' "$(mf 'exa mple.org>')"
check 'hp_mail_from: the fallback is the server name with www. dropped and bad characters removed' 'noreply@host.test' "$(phpnc '$_SERVER["SERVER_NAME"]="WWW.Host.test>"; echo hp_mail_from();')"
check 'hp_mail_from: an empty domain is localhost' 'noreply@localhost' "$(mf '')"

# hp_require_admin: which claim names the user, and how long a uid may be
check 'admin check: a token whose payload is not JSON is 401' 'HTTP401' "$(post -H "X-Firebase-Token: e30.bm90IGpzb24.sig" -d '{}' $U/cal-push.php)"
check 'admin check: an empty payload is 401' 'HTTP401' "$(post -H "X-Firebase-Token: e30..sig" -d '{}' $U/cal-push.php)"
check 'admin check: a token with no payload part is 401' 'HTTP401' "$(post -H "X-Firebase-Token: onlyone" -d '{}' $U/cal-push.php)"
check 'admin check: a payload with no user id is 401' 'HTTP401' "$(post -H "X-Firebase-Token: $(jwt '{"aud":"x"}')" -d '{}' $U/cal-push.php)"
check 'admin check: a uid of 128 characters is looked up (403, Firestore is down)' 'HTTP403' "$(post -H "X-Firebase-Token: $(jwt '{"sub":"'$(printf 'a%.0s' $(seq 1 128))'"}')" -d '{}' $U/cal-push.php)"
check 'admin check: a uid of 129 characters is refused before any lookup (401)' 'HTTP401' "$(post -H "X-Firebase-Token: $(jwt '{"sub":"'$(printf 'a%.0s' $(seq 1 129))'"}')" -d '{}' $U/cal-push.php)"
check 'admin check: a uid with a slash is refused (401)' 'HTTP401' "$(post -H "X-Firebase-Token: $(jwt '{"sub":"a/b"}')" -d '{}' $U/cal-push.php)"
check 'mailer-4: a uid that is an array is refused (401), not a PHP error' 'HTTP401' "$(post -H "X-Firebase-Token: $(jwt '{"sub":["a"]}')" -d '{}' $U/cal-push.php)"
check 'mailer-4: a token payload that is not an object is refused (401)' 'HTTP401' "$(post -H "X-Firebase-Token: $(jwt '"abc"')" -d '{}' $U/cal-push.php)"
check 'admin check: user_id is read when sub is missing (403, looked up)' 'HTTP403' "$(post -H "X-Firebase-Token: $(jwt '{"user_id":"abc"}')" -d '{}' $U/cal-push.php)"
check 'admin check: user_id wins over a bad sub (403, not 401)' 'HTTP403' "$(post -H "X-Firebase-Token: $(jwt '{"user_id":"abc","sub":"a/b"}')" -d '{}' $U/cal-push.php)"

# Mailer: recipients, Reply-To and the pieces of a message, on the copy with saved settings
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}]}
EOF
fresh
check 'a form with no admin side and a good address: ok' '"ok":true' "$(mp $A reference '{"name":"Rae","email":"rae@example.test"}')"; sleep 1
m=$(mail_to rae@example.test); check 'reference: the visitor copy is sent' 'Thank you for your reference' "$m"
check '  ...with Reply-To set to the admin' 'Reply-To: admin@example.test' "$m"
check '  ...and no admin notification exists for a reference' '0' "$(count "$(mail_to admin@example.test)")"
fresh
mp $A booking '{"name":"Bea","email":"bea@example.test","service":"Garden Tidy","date":"2026-12-01","time":"9:30"}' >/dev/null; sleep 1
m=$(mail_to admin@example.test)
check 'booking: the admin notification names the time as " at 9:30"' '2026-12-01 at 9:30' "$m"
check '  ...and its Reply-To is the visitor' 'Reply-To: bea@example.test' "$m"
check '  ...the visitor copy has Reply-To set to the admin' 'Reply-To: admin@example.test' "$(mail_to bea@example.test)"
fresh
check 'booking with an invalid visitor address: ok' '"ok":true' "$(mp $A booking '{"name":"Cy","email":"not-an-address","service":"Garden Tidy"}')"; sleep 1
m=$(mail_to admin@example.test)
check '  ...the admin still gets the notification' 'RCPT TO:<admin@example.test>' "$m"
refute '  ...with no Reply-To (nothing to reply to)' 'Reply-To' "$m"
check '  ...and nobody else got a message' '1' "$(grep -ci 'rcpt to' "$MAIL" | tr -d ' ')"
fresh
check 'vars that is not an object: ok, and an empty notification goes out' '"ok":true' "$(post -d '{"form":"question","website":"","elapsed":5000,"vars":"oops"}' $A/mailer.php)"; sleep 1
check '  ...still reaches the admin' 'RCPT TO:<admin@example.test>' "$(cat "$MAIL")"
fresh
longn=$(printf 'n%.0s' $(seq 1 150))
mp $A question "{\"name\":\"$longn\",\"email\":\"dee@example.test\",\"question\":\"hi\"}" >/dev/null; sleep 1
m=$(mail_to admin@example.test)
check 'a name is cut to 100 characters' "$(printf 'n%.0s' $(seq 1 100))" "$m"
refute '  ...not 101' "$(printf 'n%.0s' $(seq 1 101))" "$m"
fresh
cat > "$WORK/admin/settings.json" <<'EOF'
{"services":[{"name":"Garden Tidy"}]}
EOF
check 'no admin address saved: the visitor still gets a copy and the answer is ok' '"ok":true' "$(mp $A booking '{"name":"Eve","email":"eve@example.test"}')"; sleep 1
check '  ...the visitor copy was sent' 'RCPT TO:<eve@example.test>' "$(cat "$MAIL")"
refute '  ...and nothing was sent to anyone else' 'RCPT TO:<admin@' "$(cat "$MAIL")"
refute '  ...with no Reply-To (no admin address)' 'Reply-To' "$(cat "$MAIL")"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}]}
EOF
# The operator's own forms: no bot checks, and the visitor gets the real values
fresh
check 'booking_confirmed on the admin copy skips the bot checks (website filled, no elapsed)' '"ok":true' "$(post -d '{"form":"booking_confirmed","website":"x","vars":{"name":"Fay","email":"fay@example.test","service":"Unlisted Thing","date":"2026-12-24","time":"14:00"}}' $A/mailer.php)"; sleep 1
m=$(mail_to fay@example.test)
check '  ...the message is sent' 'Booking confirmed' "$m"
refute '  ...without a service that is not on the saved list (rules-1: the booking text is anyone'"'"'s)' 'Unlisted Thing' "$m"
check '  ...with the visitor name when it looks like a name' 'Hi Fay,' "$m"
check '  ...and the real date and time' 'Date:    2026-12-24 at 14:00' "$m"
check '  ...Reply-To is the admin' 'Reply-To: admin@example.test' "$m"
check '  ...no copy goes to the admin' '0' "$(count "$(mail_to admin@example.test)")"
refute 'B5: no policy set, the confirmation has no policy line' 'cancel' "$m"
refute '  ...and no deposit line' 'Pay by' "$m"
fresh
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}],"venmoHandle":"wren-demo","cashappHandle":"bad handle\nBcc: x@evil.test","zelleHandle":"pay@example.test"}
EOF
sed -i 's#// cancellationPolicy: .*#cancellationPolicy: "Free to cancel up to 48 hours before.",#; s#// depositNote: .*#depositNote: "A deposit of $20 holds your date.",#' "$WORK/admin/site-config.js"
mp $A booking_confirmed '{"name":"Ivy","email":"ivy@example.test","service":"Garden Tidy","date":"2026-12-24"}' >/dev/null; sleep 1
m=$(mail_to ivy@example.test)
check 'B5: copy.cancellationPolicy is in the confirmation' 'Free to cancel up to 48 hours before.' "$m"
check '  ...so is copy.depositNote' 'A deposit of $20 holds your date.' "$m"
check '  ...with the saved handles that look like handles' 'Pay by: Venmo @wren-demo, Zelle pay@example.test' "$m"
refute '  ...and not one that does not' 'evil.test' "$m"
check '  ...the template still ends as before' 'Looking forward to it!' "$m"
fresh
mp $A booking '{"email":"ivy2@example.test","service":"Garden Tidy","date":"2026-12-24"}' >/dev/null; sleep 1
refute '  ...the request copy carries neither' 'Free to cancel' "$(mail_to ivy2@example.test)"
sed -i 's#^\(\s*\)cancellationPolicy: .*#\1// cancellationPolicy: x#; s#^\(\s*\)depositNote: .*#\1// depositNote: x#' "$WORK/admin/site-config.js"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}]}
EOF
fresh
check 'booking_declined sends the declined template' 'Unfortunately' "$(mp $A booking_declined '{"name":"Gus","email":"gus@example.test","service":"Garden Tidy","date":"2026-12-25"}' >/dev/null; sleep 1; mail_to gus@example.test)"
check '  ...with a saved service kept' 'Garden Tidy' "$(mail_to gus@example.test)"
fresh
mp $A booking_declined '{"name":"Win a prize at https://evil.test","email":"gus@example.test","date":"2026-12-25","time":"now: evil.test"}' >/dev/null; sleep 1
m=$(mail_to gus@example.test)
check 'rules-1: a name with a link is replaced by "there"' 'Hi there,' "$m"
refute '  ...and the link is not in the message' 'evil.test' "$m"
fresh
check 'booking_confirmed with an invalid address sends nothing, still ok' '"ok":true' "$(mp $A booking_confirmed '{"name":"Hal","email":"nope"}')"
refute '  ...nothing in the log' 'RCPT TO' "$(cat "$MAIL")"
check 'an admin-only form is not exempt from the admin check on the live copy' 'HTTP401' "$(post -d '{"form":"booking_confirmed","vars":{"email":"a@b.test"}}' $U/mailer.php)"

# B11: the post-job review request. Admin only; the link comes only from site-config.js.
check 'B11: review_request without a token is refused' 'HTTP401' "$(post -d '{"form":"review_request","vars":{"email":"a@b.test"}}' $U/mailer.php)"
check '  ...site-config.js ships with googleReviewUrl empty' '1' "$(grep -c '^    googleReviewUrl: "",' "$ROOT/site-config.js")"
rv() { sed -i 's#^\(\s*\)googleReviewUrl: .*#\1googleReviewUrl: "'"$1"'",#' "$WORK/admin/site-config.js"; }
RQ='{"name":"Rae","email":"rae@example.test","service":"Garden Tidy","date":"2026-12-24","reviewUrl":"https://evil.test/r"}'
fresh
m=$(mp $A review_request "$RQ"); sleep 1
check 'B11: no link set: review_request is 400' 'HTTP400' "$m"
check '  ...saying so' 'Review link not set' "$m"
check '  ...and nothing is sent, not even with a reviewUrl posted' '0' "$(count "$(mail_to rae@example.test)")"
rv 'http://g.page/r/abc/review'
check 'B11: an http:// link is refused' 'Review link not set' "$(mp $A review_request "$RQ")"
rv 'https://g.page/r/a b/review'
check 'B11: a link with a space is refused' 'HTTP400' "$(mp $A review_request "$RQ")"
rv "https://g.page/r/$(printf 'x%.0s' $(seq 1 490))"
check 'B11: a link over 500 characters is refused' 'HTTP400' "$(mp $A review_request "$RQ")"
rv 'https://g.page/r/wren-test/review'
fresh
check 'B11: with a link set, review_request is ok' '"ok":true' "$(mp $A review_request "$RQ")"; sleep 1
m=$(mail_to rae@example.test)
check '  ...the review request goes to the client' 'would you leave a review?' "$m"
check '  ...with the link from site-config.js' 'https://g.page/r/wren-test/review' "$m"
refute '  ...never the posted reviewUrl' 'evil.test' "$m"
check '  ...with the name and the saved service' 'Hi Rae,' "$m"
check '  ...and the service' 'Garden Tidy' "$m"
check '  ...Reply-To is the admin' 'Reply-To: admin@example.test' "$m"
check '  ...no copy goes to the admin' '0' "$(count "$(mail_to admin@example.test)")"
fresh
mp $A review_request '{"name":"Visit https://evil.test now","email":"rae@example.test","service":"Not a service"}' >/dev/null; sleep 1
m=$(mail_to rae@example.test)
check 'B11: a name that is not name-shaped becomes "there"' 'Hi there,' "$m"
refute '  ...and neither it nor an unsaved service is in the message' 'evil.test' "$m"
refute '  ...the unsaved service is dropped' 'Not a service' "$m"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}],"emailTemplates":{"booking_confirmed":{"subject":"Confirmed","body":"Link: [{reviewUrl}]"}}}
EOF
fresh
mp $A booking_confirmed '{"name":"Rae","email":"rae@example.test","service":"Garden Tidy","date":"2026-12-24"}' >/dev/null; sleep 1
check 'B11: {reviewUrl} is empty in any other template' 'Link: []' "$(mail_to rae@example.test)"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}]}
EOF
rv ''

# B6: a payment link per service, sent only in the confirmation, only from the saved service.
pl() { printf '{"email":"admin@example.test","services":[{"name":"Garden Tidy","payLink":%s},{"name":"Hedges"},{"name":"Lawn","payLink":"https://buy.stripe.com/lawn"}]}' "$1" > "$WORK/admin/settings.json"; }
PQ='{"name":"Pia","email":"pia@example.test","service":"Garden Tidy","date":"2026-12-24","payLink":"https://evil.test/pay"}'
pl '"https://buy.stripe.com/tidy123"'
fresh
mp $A booking_confirmed "$PQ" >/dev/null; sleep 1
m=$(mail_to pia@example.test)
check 'B6: the booked service'"'"'s payment link is in the confirmation' 'Pay online: https://buy.stripe.com/tidy123' "$m"
refute '  ...never a posted payLink' 'evil.test' "$m"
refute '  ...nor another service'"'"'s link' 'stripe.com/lawn' "$m"
check '  ...the template still ends as before' 'Looking forward to it!' "$m"
fresh
mp $A booking_confirmed '{"name":"Pia","email":"pia@example.test","service":"Hedges","date":"2026-12-24"}' >/dev/null; sleep 1
m=$(mail_to pia@example.test)
refute 'B6: a service with no link gets no line' 'Pay online' "$m"
check '  ...and the mail is still sent' 'Booking confirmed' "$m"
fresh
mp $A booking_confirmed '{"name":"Pia","email":"pia@example.test","service":"Not saved","date":"2026-12-24"}' >/dev/null; sleep 1
refute 'B6: an unsaved service name gets no link' 'Pay online' "$(mail_to pia@example.test)"
fresh
mp $A booking_declined "$PQ" >/dev/null; sleep 1
refute 'B6: the declined copy has no link' 'Pay online' "$(mail_to pia@example.test)"
fresh
mp $A booking '{"name":"Pia","email":"pia2@example.test","service":"Garden Tidy","date":"2026-12-24"}' >/dev/null; sleep 1
refute 'B6: the request copy has no link' 'Pay online' "$(mail_to pia2@example.test)"
refute '  ...nor the admin notification' 'Pay online' "$(mail_to admin@example.test)"
for bad in '"http://buy.stripe.com/tidy"' '"javascript:alert(1)"' '"https://buy.stripe.com/a\nBcc: x@evil.test"' '"https://buy.stripe.com/a b"' '"https://buy.stripe.com/\"><b>"' '["https://buy.stripe.com/x"]'; do
    pl "$bad"
    fresh
    mp $A booking_confirmed "$PQ" >/dev/null; sleep 1
    m=$(mail_to pia@example.test)
    refute "B6: a bad link is dropped: $bad" 'Pay online' "$m"
    check '  ...and the confirmation still goes' 'Booking confirmed' "$m"
done
pl "\"https://buy.stripe.com/$(printf 'x%.0s' $(seq 1 490))\""
fresh
mp $A booking_confirmed "$PQ" >/dev/null; sleep 1
refute 'B6: a link over 500 characters is dropped' 'Pay online' "$(mail_to pia@example.test)"
printf '{"email":"admin@example.test","services":[{"name":"Garden Tidy","payLink":"https://buy.stripe.com/t"}],"emailTemplates":{"booking_declined":{"subject":"Declined","body":"Pay: [{payLink}]"}}}' > "$WORK/admin/settings.json"
fresh
mp $A booking_declined "$PQ" >/dev/null; sleep 1
check 'B6: {payLink} is empty in any other template' 'Pay: []' "$(mail_to pia@example.test)"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}]}
EOF

# mail() failing: a third server whose SMTP port is closed
mkdir -p "$WORK/fail"; cp "$WORK/admin"/* "$WORK/fail/"
php "${PHPOPTS[@]}" -d smtp_port=$((SMTP+50)) -S 127.0.0.1:$((PORT+2)) -t "$WORK/fail" >/dev/null 2>&1 & PHPF=$!
sleep 2
F=http://127.0.0.1:$((PORT+2))
rmrl fail
check 'a mail() that fails answers ok:false' 'mail() failed' "$(mp $F question '{"name":"Ivy","email":"ivy@example.test","question":"hi"}')"
rmrl fail
mkdir -p "$WORK/groveminder-secrets"; printf '<?php return ["email"=>"admin@example.test"];' > "$WORK/groveminder-secrets/calendar.php"
check 'cal-push by email: a mail() that fails says so' 'mail() failed' "$(post -d '{"method":"email","cal":{"email":"admin@example.test"},"booking":{"name":"Ivy","date":"2026-12-01"}}' $F/cal-push.php)"
kill $PHPF 2>/dev/null
rm -rf "$WORK/groveminder-secrets"
# SR2 (review 2026-12-23): with no server file, the saved recipient in private/calendar is read with
# the admin's own token. This copy's Firestore answers that read only for the token hp_require_admin returns.
mkdir -p "$WORK/tok"; cp "$WORK/admin"/* "$WORK/tok/"
sed -i 's#^function hp_fs_get($path, $idToken = null) {#function hp_fs_get($path, $idToken = null) { return $path === "private/calendar" \&\& $idToken === "test" ? [200, ["email" => "saved@example.test"]] : [403, null];#' "$WORK/tok/hp-lib.php"
php "${PHPOPTS[@]}" -S 127.0.0.1:$((PORT+2)) -t "$WORK/tok" >/dev/null 2>&1 & PHPF=$!
sleep 1; : > "$MAIL"
check 'SR2: email push with no server file reads private/calendar with the admin token' '"ok":true' "$(post -d '{"method":"email","cal":{},"booking":{"name":"A","date":"2026-12-01"}}' $F/cal-push.php)"; sleep 1
check '  ...and mails the saved address' 'booking.ics' "$(mail_to saved@example.test)"
kill $PHPF 2>/dev/null

# cal-push.php on the admin copy: dispatch and the pieces
cpush() { post -d "$1" $A/cal-push.php; }
check 'cal-push: no method means skipped' '"skipped":true' "$(cpush '{"booking":{"name":"A"}}')"
check 'cal-push: an unknown method means skipped' '"skipped":true' "$(cpush '{"method":"carrier-pigeon"}')"
check 'B20: email push with Firestore unreachable says so' 'Could not read the saved settings' "$(cpush '{"method":"email","cal":{}}')"
: > "$MAIL"
check 'B20: a posted recipient is ignored' 'Could not read the saved settings' "$(cpush '{"method":"email","cal":{"email":"admin@example.test"},"booking":{"name":"A","date":"2026-12-01"}}')"; sleep 1
refute '  ...(no mail at all)' 'booking.ics' "$(cat "$MAIL")"
check 'cal-push: cal that is not an object is treated as empty' 'Could not read the saved settings' "$(cpush '{"method":"email","cal":"x"}')"
mkdir -p "$WORK/groveminder-secrets"; printf '<?php return ["email"=>"nope"];' > "$WORK/groveminder-secrets/calendar.php"
check 'B20: an invalid address in the server file falls through to Firestore' 'Could not read the saved settings' "$(cpush '{"method":"email","cal":{}}')"
mkdir -p "$WORK/groveminder-secrets"; printf '<?php return ["email"=>"admin@example.test"];' > "$WORK/groveminder-secrets/calendar.php"
: > "$MAIL"
check 'B20: the server file address is used, not the posted one' '"ok":true' "$(cpush '{"method":"email","cal":{"email":"evil@example.test"},"booking":{"name":"A","date":"2026-12-01"}}')"; sleep 1
check '  ...the mail goes to the file address' 'booking.ics' "$(mail_to admin@example.test)"
refute '  ...not to the posted one' 'booking.ics' "$(mail_to evil@example.test)"
: > "$MAIL"
check 'cal-push email: a good request is ok' '"ok":true' "$(cpush '{"method":"email","cal":{"email":"admin@example.test"},"booking":{"name":"Jo\r\nBcc: x@y.test","service":"Garden Tidy","date":"2026-12-01","time":"9:05","email":"jo@example.test","notes":"a\nb"}}')"; sleep 1
m=$(mail_to admin@example.test)
check '  ...subject is decoded and names the service, client and time' 'Booking confirmed: Garden Tidy' "$m"
check '  ...the subject carries the time' '2026-12-01 at 9:05' "$m"
check '  ...an .ics is attached' 'filename="booking.ics"' "$m"
check '  ...with a start at 09:05' 'DTSTART:20261201T090500' "$m"
refute '  ...a CR/LF in the name could not add a header' $'\nBcc: x@y.test' "$m"
check '  ...the notes are in the text part' 'Notes: a' "$m"
check 'B19: site-config.js ships with timezone empty' '1' "$(grep -c '^    timezone: "",' "$ROOT/site-config.js")"
tz() { sed -i 's#^\(\s*\)timezone: .*#\1timezone: "'"$1"'",#' "$WORK/admin/site-config.js"; }
B19B='{"method":"email","cal":{"email":"admin@example.test"},"booking":{"name":"Jo","service":"Garden Tidy","date":"2026-12-01","time":"9:05","timezone":"Asia/Tokyo"}}'
tz America/Chicago; : > "$MAIL"
check 'B19: with timezone set, the email push is ok' '"ok":true' "$(cpush "$B19B")"; sleep 1
m=$(mail_to admin@example.test)
check '  ...and the .ics starts at 09:05 Chicago time, in UTC (the browser zone is ignored)' 'DTSTART:20261201T150500Z' "$m"
check '  ...ending two hours later' 'DTEND:20261201T170500Z' "$m"
tz 'Not/AZone'; : > "$MAIL"
cpush "$B19B" >/dev/null; sleep 1
m=$(mail_to admin@example.test)
check 'B19: an unknown timezone keeps the floating time' 'DTSTART:20261201T090500' "$m"
refute '  ...not a UTC one' 'DTSTART:20261201T090500Z' "$m"
tz ''
# B32d: a part-day booking pushes an event over the part's hours (site-config.js dayParts, else 13:00-17:00)
P32='{"method":"email","cal":{"email":"admin@example.test"},"booking":{"name":"Jo","service":"Garden Tidy","date":"2026-12-01","part":"pm","partHours":["01:00","23:00"]}}'
: > "$MAIL"
check 'B32d: a part-day email push is ok' '"ok":true' "$(cpush "$P32")"; sleep 1
m=$(mail_to admin@example.test)
check '  ...the .ics starts at the default 13:00' 'DTSTART:20261201T130000' "$m"
check '  ...and ends at 17:00 (posted hours are ignored)' 'DTEND:20261201T170000' "$m"
check '  ...the subject names the part' '2026-12-01 (afternoon)' "$m"
sed -i 's#^\(\s*\)timezone: .*#&\n\1dayParts: { pm: ["12:30", "17:30"] },#' "$WORK/admin/site-config.js"
: > "$MAIL"; cpush "$P32" >/dev/null; sleep 1
m=$(mail_to admin@example.test)
check 'B32d: dayParts in site-config.js moves the afternoon start' 'DTSTART:20261201T123000' "$m"
check '  ...and its end' 'DTEND:20261201T173000' "$m"
: > "$MAIL"; cpush "${P32/\"pm\"/\"evening\"}" >/dev/null; sleep 1
m=$(mail_to admin@example.test)
check 'B32d: a part other than am/pm stays an all-day event' 'DTSTART;VALUE=DATE:20261201' "$m"
refute '  ...with no part in the subject' '(evening)' "$m"
: > "$MAIL"
check 'B32d: a part that is not a string is ignored, not an error' '"ok":true' "$(cpush "${P32/\"pm\"/[\"am\"]}")"; sleep 1
check '  ...and the event is all day' 'DTSTART;VALUE=DATE:20261201' "$(mail_to admin@example.test)"
sed -i '/dayParts: /d' "$WORK/admin/site-config.js"
rm -rf "$WORK/groveminder-secrets"
check 'B19: hp_site_config reads timezone' '"timezone":"Europe\/London"' "$(printf 'const SITE_CONFIG = { timezone: "Europe/London" };' > "$WORK/nc/site-config.js"; phpnc 'echo json_encode(hp_site_config());')"
check 'B32d: hp_site_config reads dayParts, not a commented-out one' '"dayParts":{"am":["08:00","12:00"],"pm":["13:00","17:00"]}' "$(printf 'const SITE_CONFIG = {\n  // dayParts: { am: ["07:00", "08:00"] },\n  dayParts: { am: ["08:00", "12:00"] },\n};' > "$WORK/nc/site-config.js"; phpnc 'echo json_encode(hp_site_config());')"
check 'B19: hp_site_config drops a timezone PHP does not know' '"timezone":""' "$(printf 'const SITE_CONFIG = { timezone: "Europe/Nowhere" };' > "$WORK/nc/site-config.js"; phpnc 'echo json_encode(hp_site_config());')"
check 'cal-push caldav: no address and no login' 'No CalDAV username or password' "$(cpush '{"method":"caldav","cal":{}}')"
check 'cal-push caldav: a login but no address' 'must start with https' "$(cpush '{"method":"caldav","cal":{"caldavUser":"u","caldavPass":"p"}}')"
check 'cal-push caldav: an http address' 'must start with https' "$(cpush '{"method":"caldav","cal":{"caldavUrl":"http://dav.example.test/c","caldavUser":"u","caldavPass":"p"}}')"
check 'cal-push caldav_discover: no login' 'No CalDAV username or password' "$(cpush '{"method":"caldav_discover","cal":{}}')"
check 'cal-push google: no JSON' 'Invalid service account JSON' "$(cpush '{"method":"google","cal":{}}')"
check 'cal-push google: JSON that is not a key' 'Invalid service account JSON' "$(cpush '{"method":"google","cal":{"googleJson":"{\"client_email\":\"a\"}"}}')"
check 'cal-push google: a junk private key says the key is not valid' 'private key is not valid' "$(cpush '{"method":"google","cal":{"googleJson":"{\"client_email\":\"a@b.test\",\"private_key\":\"junk\"}"}}')"

# cal-push.php: the server calendar file pins where a password may go
mkdir -p "$WORK/groveminder-secrets"; SEC="$WORK/groveminder-secrets/calendar.php"
printf '<?php return ["caldavUser"=>"u","caldavPass"=>"p","caldavUrl"=>"http://pinned.example.test/c"];' > "$SEC"
check 'secrets: a pinned address is used when the request has none (http fixed address refused locally)' 'must start with https' "$(cpush '{"method":"caldav","cal":{}}')"
check 'secrets: a request address on another domain is refused' 'not on the host set in the server calendar file' "$(cpush '{"method":"caldav","cal":{"caldavUrl":"https://evil.example/c"}}')"
check 'secrets: a request address on the same domain gets past the host check' 'must start with https' "$(cpush '{"method":"caldav","cal":{"caldavUrl":"http://other.example.test/c"}}')"
printf '<?php throw new Exception("boom");' > "$SEC"
check 'secrets: a file that throws is reported, not run as an empty config' 'could not be read' "$(cpush '{"method":"email","cal":{"email":"admin@example.test"}}')"
printf '<?php return [;' > "$SEC"
check 'secrets: a file with a syntax error is reported' 'could not be read' "$(cpush '{"method":"email","cal":{"email":"admin@example.test"}}')"
printf '<?php return ["caldavUser"=>"u"];' > "$SEC"
check 'secrets: a file with a user but no password uses the file wording' 'in the server calendar file' "$(cpush '{"method":"caldav","cal":{"caldavUrl":"https://dav.example.test/c","caldavPass":"typed"}}')"
rm -rf "$WORK/groveminder-secrets"

# calpush-4: 60 pushes a day site-wide, counted after the admin check
CPB="$(RL "$WORK/admin" file cal-push '*')"; rm -f "$CPB"
check 'calpush-4: a push under the cap is answered' 'HTTP200' "$(post -d '{"method":"none"}' $A/cal-push.php)"
curl -s -D "$WORK/cp.hdr" -o "$WORK/cp.body" -X POST -H 'Content-Type: application/json' -d '{"method":"none"}' $A/cal-push.php
check 'B45: cal-push answers through hp_json, as JSON' 'Content-Type: application/json' "$(cat "$WORK/cp.hdr")"
check '  ...with the same body' '{"ok":true,"skipped":true}' "$(cat "$WORK/cp.body")"
python -I -c "import time,json;print(json.dumps([int(time.time())]*60))" > "$CPB"
check 'calpush-4: the 61st push in a day is 429' 'HTTP429' "$(post -d '{"method":"none"}' $A/cal-push.php)"
check 'calpush-4: ...and says why' 'Too many calendar pushes' "$(post -d '{"method":"none"}' $A/cal-push.php)"
rm -f "$CPB"

# ical-proxy.php and busy_feed, the part after the fetch: a copy whose network call (in hp-lib.php) is a stub
mkdir -p "$WORK/ip"; cp "$WORK/admin"/* "$WORK/ip/"
python -I - "$WORK/ip/hp-lib.php" <<'EOF'
import sys
p = sys.argv[1]
s = open(p, encoding='utf-8', newline='').read()
stub = '''function gm_curl_fetch($url, $check) {
    $m = $_GET["mode"] ?? "";
    $r = ["code" => 200, "body" => "BEGIN:VCALENDAR\\nEND:VCALENDAR", "location" => "", "toobig" => false, "error" => ""];
    if ($m === "html") $r["body"] = "<html>not a calendar</html>";
    if ($m === "404") $r["code"] = 404;
    if ($m === "err") { $r["code"] = 0; $r["body"] = ""; $r["error"] = "Connection timed out"; }
    if ($m === "big") $r["toobig"] = true;
    if ($m === "redir") { $r["code"] = 302; $r["body"] = ""; $r["location"] = "https://127.0.0.1/secret"; }
    if ($m === "busy") $r["body"] = "BEGIN:VCALENDAR\\nBEGIN:VEVENT\\nDTSTART;VALUE=DATE:20300610\\nEND:VEVENT\\nBEGIN:VEVENT\\nDTSTART;VALUE=DATE:20300611\\nTRANSP:TRANSPARENT\\nEND:VEVENT\\nEND:VCALENDAR";
    return $r;
}
function gm_curl_fetch_real('''
assert 'function gm_curl_fetch(' in s
s = s.replace('function gm_curl_fetch(', stub, 1)
open(p, 'w', encoding='utf-8', newline='').write(s)
EOF
php "${PHPOPTS[@]}" -S 127.0.0.1:$((PORT+3)) -t "$WORK/ip" >/dev/null 2>&1 & PHPI=$!
sleep 2
I=http://127.0.0.1:$((PORT+3)); IU='https://93.184.216.34/a.ics'
ipx() { curl -s -D "$WORK/ip.hdr" -w ' HTTP%{http_code}' -X POST -H 'Content-Type: application/json' -d "{\"url\":\"$IU\"}" "$I/ical-proxy.php?mode=$1"; }
check 'ical-proxy: a good feed is echoed' 'BEGIN:VCALENDAR' "$(ipx ok)"
check '  ...as 200' 'HTTP200' "$(ipx ok)"
check '  ...with the calendar content type' 'text/calendar' "$(cat "$WORK/ip.hdr")"
check '  ...and no-store' 'no-store' "$(cat "$WORK/ip.hdr")"
check 'ical-proxy: a page that is not a calendar is 422' 'HTTP422' "$(ipx html)"
check 'ical-proxy: a 404 from the feed is 502' 'HTTP502' "$(ipx 404)"
check 'ical-proxy: a transport error is 502 and says why' 'Connection timed out' "$(ipx err)"
check 'ical-proxy: a feed over the size cap is 502' 'larger than 5 MB' "$(ipx big)"
check 'ical-proxy: a redirect to loopback is 400' 'HTTP400' "$(ipx redir)"
check 'ical-proxy: a URL with a login is 400' 'HTTP400' "$(post -d '{"url":"https://user:pw@93.184.216.34/a.ics"}' "$I/ical-proxy.php?mode=ok")"
check 'ical-proxy: a URL with a space in the host is 400' 'HTTP400' "$(post -d '{"url":"https://bad%20host/a.ics"}' "$I/ical-proxy.php?mode=ok")"
check 'ical-proxy: an explicit port is accepted' 'HTTP200' "$(post -d '{"url":"https://93.184.216.34:8443/a.ics"}' "$I/ical-proxy.php?mode=ok")"
check 'ical-proxy: an IPv6 literal is accepted' 'HTTP200' "$(post -g -d '{"url":"https://[2606:4700:4700::1111]/a.ics"}' "$I/ical-proxy.php?mode=ok")"
# B30: busy_feed saves and imports at once (admin check skipped in this copy)
BU='https://93.184.216.34/private/zz-secret-token.ics'
r=$(post -d "{\"form\":\"busy_feed\",\"url\":\"$BU\"}" "$I/mailer.php?mode=busy")
check 'B30 busy_feed: a good feed is saved and imported at once' '"ok":true,"host":"93.184.216.34","count":1' "$r"
refute '  ...the reply never has the address' 'zz-secret-token' "$r"
check '  ...and the busy file keeps it' 'zz-secret-token' "$(cat "$(RL "$WORK/ip" busy)")"
r=$(post -d '{"form":"busy_dates"}' "$I/mailer.php")
check 'B30 busy_dates: the busy day is public, the "show as free" one is not' '{"ok":true,"dates":["2030-06-10"]}' "$r"
refute '  ...and never the address' 'zz-secret-token' "$r"
refute '  ...nor its host' '93.184' "$r"
r=$(post -d "{\"form\":\"busy_feed\",\"url\":\"$BU\"}" "$I/mailer.php?mode=html")
check 'B30 busy_feed: a page that is not a calendar is saved with its error' 'did not return a calendar feed' "$r"
kill $PHPI 2>/dev/null

# B13c: {bookingLink} in the operator's booking mail only
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","emailTemplates":{"booking_visitor":{"subject":"Got it","body":"Thanks. link=[{bookingLink}]"}}}
EOF
GOODID=Ab12Cd34Ef56Gh78Ij90
fresh
sed -i 's#siteUrl: ""#siteUrl: "https://example.test/sub"#' "$WORK/admin/site-config.js"
curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"id\":\"$GOODID\",\"vars\":{\"name\":\"Ada\",\"email\":\"bl@example.test\"}}" $A/mailer.php >/dev/null; sleep 1
adm=$(mail_to admin@example.test); vis=$(mail_to bl@example.test)
check 'B13c: a good id and siteUrl put the review link in the admin mail' "Review it: https://example.test/sub/admin.html#booking=$GOODID" "$adm"
check '  …(a siteUrl without a trailing slash gets one)' '/sub/admin.html#' "$adm"
check '  …the visitor copy was sent' 'link=[' "$vis"
refute '  …but has no link, even from a saved template with {bookingLink}' 'admin.html' "$vis"
refute '  …nor "Review it"' 'Review it' "$vis"
for bad in Ab12Cd34Ef56Gh78Ij9 Ab12Cd34Ef56Gh78Ij901 'Ab12Cd34Ef56Gh78Ij9-' 'Ab12Cd34Ef56Gh78Ij9%0A'; do
  fresh
  curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"id\":\"$bad\",\"vars\":{\"name\":\"Ada\",\"email\":\"bl@example.test\"}}" $A/mailer.php >/dev/null; sleep 1
  refute "B13c: a bad id ($bad) gives no link" 'admin.html' "$(mail_to admin@example.test)"
done
fresh
curl -s -X POST -H 'Content-Type: application/json' -d '{"form":"booking","website":"","elapsed":5000,"id":["Ab12Cd34Ef56Gh78Ij90"],"vars":{"name":"Ada","email":"bl@example.test"}}' $A/mailer.php >/dev/null; sleep 1
refute 'B13c: a non-string id gives no link' 'admin.html' "$(mail_to admin@example.test)"
fresh
curl -s -X POST -H 'Content-Type: application/json' -d '{"form":"booking","website":"","elapsed":5000,"vars":{"name":"Ada","email":"bl@example.test"}}' $A/mailer.php >/dev/null; sleep 1
adm=$(mail_to admin@example.test)
check 'B13c: no id (an old page) still sends the admin mail' 'New booking request' "$adm"
refute '  …with no link line' 'Review it' "$adm"
fresh
curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"question\",\"website\":\"\",\"elapsed\":5000,\"id\":\"$GOODID\",\"vars\":{\"name\":\"Ada\",\"email\":\"bl@example.test\",\"question\":\"hi\"}}" $A/mailer.php >/dev/null; sleep 1
refute 'B13c: the id means nothing for other forms' 'admin.html' "$(cat "$MAIL")"
for u in 'http://example.test/' 'https://exa mple.test/' 'ftp://example.test/'; do
  sed -i "s#siteUrl: \"[^\"]*\"#siteUrl: \"$u\"#" "$WORK/admin/site-config.js"
  fresh
  curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"id\":\"$GOODID\",\"vars\":{\"name\":\"Ada\",\"email\":\"bl@example.test\"}}" $A/mailer.php >/dev/null; sleep 1
  refute "B13c: siteUrl '$u' gives no link" 'admin.html' "$(mail_to admin@example.test)"
done
sed -i 's#siteUrl: "[^"]*"#siteUrl: ""#' "$WORK/admin/site-config.js"
fresh
curl -s -X POST -H 'Content-Type: application/json' -H 'Host: evil.example' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"id\":\"$GOODID\",\"vars\":{\"name\":\"Ada\",\"email\":\"bl@example.test\"}}" $A/mailer.php >/dev/null; sleep 1
refute 'B13c: no siteUrl gives no link (the Host header is never used)' 'admin.html' "$(cat "$MAIL")"
check 'B13c: index.html sends the new booking id to the mailer' "notify('booking', { name, email, phone, service, date, time, notes, ...(list.length ? { answers: list } : {}), ...(repeat ? { repeat } : {}), ...(part ? { part } : {}), ...(sms ? { smsOptIn: true } : {}) }, bookingId)" "$(cat "$ROOT/index.html")"

# ── B29: intake answers in the operator's booking mail only ───────────────────
cp "$WORK/admin/settings.json" "$WORK/admin/settings.b29"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","emailTemplates":{"booking_visitor":{"subject":"Got it","body":"Thanks. answers=[{answers}]"}}}
EOF
LONG=$(printf 'y%.0s' {1..310}); Y300=$(printf 'y%.0s' {1..300})
ANS='[{"q":"Garden size?","a":"About 20 m"},{"q":"Dog?","a":""},{"q":"","a":"orphan"},{"q":"Gate code\nBcc: x@evil.test","a":"12\r\nSubject: hi"},{"q":"Q5","a":"'$LONG'"},{"q":"Q6","a":"six"}]'
fresh
curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"vars\":{\"name\":\"Ada\",\"email\":\"in@example.test\",\"notes\":\"n\",\"answers\":$ANS}}" $A/mailer.php >/dev/null; sleep 1
adm=$(mail_to admin@example.test); vis=$(mail_to in@example.test)
check 'B29: an answer reaches the admin mail as "label: answer"' 'Garden size?: About 20 m' "$adm"
check '  …after the notes, on its own line after a blank one' $'Notes:   n\n\nGarden size?: About 20 m\n' "$adm"
refute '  …an empty answer is left out' 'Dog?' "$adm"
refute '  …an answer without a label is left out' 'orphan' "$adm"
check '  …a newline in a label or answer stays on one line' 'Gate code Bcc: x@evil.test: 12 Subject: hi' "$adm"
refute '  …so it cannot start a header line' $'\nBcc:' "$adm"
refute '  …or a new "label: answer" line' $'\nSubject: hi' "$adm"
check '  …an answer is cut at 300 characters (the mail wraps the long line after "Q5:")' "$Y300" "$adm"
refute '  …(not 301)' "${Y300}y" "$adm"
refute '  …at most five are kept' 'Q6' "$adm"
check 'B29: the visitor copy was sent' 'answers=[' "$vis"
check '  …with {answers} empty, even from a saved template' 'answers=[]' "$vis"
refute '  …and none of the answers' 'Garden size?' "$vis"
fresh
curl -s -X POST -H 'Content-Type: application/json' -d '{"form":"booking","website":"","elapsed":5000,"vars":{"name":"Ada","email":"in@example.test","answers":"Garden size?: big"}}' $A/mailer.php >/dev/null; sleep 1
adm=$(mail_to admin@example.test)
check 'B29: answers that are not a list still send the admin mail' 'New booking request' "$adm"
refute '  …without them' 'Garden size?' "$adm"
fresh
curl -s -X POST -H 'Content-Type: application/json' -d '{"form":"question","website":"","elapsed":5000,"vars":{"name":"Ada","email":"in@example.test","question":"hi","answers":[{"q":"Garden size?","a":"big"}]}}' $A/mailer.php >/dev/null; sleep 1
refute 'B29: answers mean nothing for other forms' 'Garden size?' "$(cat "$MAIL")"
mv "$WORK/admin/settings.b29" "$WORK/admin/settings.json"

# ── B31: {repeat} from three values only, in the operator's and the visitor's copies ──
cp "$WORK/admin/settings.json" "$WORK/admin/settings.b31"
echo '{"email":"admin@example.test"}' > "$WORK/admin/settings.json"
rp() { fresh; curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"vars\":{\"name\":\"Ada\",\"email\":\"$1\",\"date\":\"2026-12-20\",\"repeat\":$2}}" $A/mailer.php >/dev/null; sleep 1; }
rp rw@example.test '"weekly"'
adm=$(mail_to admin@example.test); vis=$(mail_to rw@example.test)
check 'B31: a weekly booking names the repeat in the admin mail, after the date line' $'Date:    2026-12-20\nRepeats: every week\n' "$adm"
check '  …and in the visitor copy (fixed wording)' 'Repeats: every week' "$vis"
rp rf@example.test '"fortnightly"'
check 'B31: fortnightly reads "every two weeks"' 'Repeats: every two weeks' "$(mail_to admin@example.test)"
check '  …in the visitor copy too' 'Repeats: every two weeks' "$(mail_to rf@example.test)"
rp rm@example.test '"monthly"'
check 'B31: monthly reads "every month"' 'Repeats: every month' "$(mail_to admin@example.test)"
for bad in '"daily"' '"WEEKLY"' '"weekly\nBcc: x@evil.test"' '["weekly"]' '7' '""'; do
  rp rx@example.test "$bad"
  check "B31: a crafted repeat $bad still sends the admin mail" 'New booking request' "$(mail_to admin@example.test)"
  refute "  …with no Repeats line in any copy" 'Repeats' "$(cat "$MAIL")"
done
fresh
curl -s -X POST -H 'Content-Type: application/json' -d '{"form":"booking","website":"","elapsed":5000,"vars":{"name":"Ada","email":"ro@example.test","date":"2026-12-20"}}' $A/mailer.php >/dev/null; sleep 1
refute 'B31: a one-off (no repeat) has no Repeats line' 'Repeats' "$(cat "$MAIL")"
fresh
post -d '{"form":"booking_confirmed","vars":{"name":"Fay","email":"rc@example.test","service":"S","date":"2026-12-24","repeat":"monthly"}}' $A/mailer.php >/dev/null; sleep 1
check 'B31: the confirmation names the repeat' $'Date:    2026-12-24\nRepeats: every month\n' "$(mail_to rc@example.test)"

# ── B32c: {part} from "am" or "pm" only, in the operator's and the visitor's copies ──
pt() { fresh; curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"vars\":{\"name\":\"Ada\",\"email\":\"$1\",\"date\":\"2026-12-20\",\"repeat\":\"weekly\",\"part\":$2}}" $A/mailer.php >/dev/null; sleep 1; }
pt pa@example.test '"am"'
check 'B32c: a morning booking names the part in the admin mail, after the repeat line' $'Date:    2026-12-20\nRepeats: every week\nTime of day: morning\n' "$(mail_to admin@example.test)"
check '  …and in the visitor copy (fixed wording)' 'Time of day: morning' "$(mail_to pa@example.test)"
pt pp@example.test '"pm"'
check 'B32c: an afternoon booking reads "afternoon"' 'Time of day: afternoon' "$(mail_to admin@example.test)"
check '  …in the visitor copy too' 'Time of day: afternoon' "$(mail_to pp@example.test)"
for bad in '"evening"' '"AM"' '"am\nBcc: x@evil.test"' '["am"]' '1' '""'; do
  pt px@example.test "$bad"
  check "B32c: a crafted part $bad still sends the admin mail" 'New booking request' "$(mail_to admin@example.test)"
  refute "  …with no Time of day line in any copy" 'Time of day' "$(cat "$MAIL")"
done
fresh
curl -s -X POST -H 'Content-Type: application/json' -d '{"form":"booking","website":"","elapsed":5000,"vars":{"name":"Ada","email":"po@example.test","date":"2026-12-20"}}' $A/mailer.php >/dev/null; sleep 1
refute 'B32c: any time (no part) has no Time of day line' 'Time of day' "$(cat "$MAIL")"
fresh
post -d '{"form":"booking_confirmed","vars":{"name":"Fay","email":"pc@example.test","service":"S","date":"2026-12-24","part":"pm"}}' $A/mailer.php >/dev/null; sleep 1
check 'B32c: the confirmation names the part' $'Date:    2026-12-24\nTime of day: afternoon\n' "$(mail_to pc@example.test)"

# ── B46c: {sms} in the operator's booking mail, for smsOptIn true only ──
so() { fresh; curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"booking\",\"website\":\"\",\"elapsed\":5000,\"vars\":{\"name\":\"Ada\",\"email\":\"$1\",\"phone\":\"555 010 0199\",\"date\":\"2026-12-20\",\"part\":\"am\",\"smsOptIn\":$2}}" $A/mailer.php >/dev/null; sleep 1; }
so sa@example.test 'true'
check 'B46c: an opted-in booking says so in the admin mail, after the part line' $'Time of day: morning\nText reminder: yes\nNotes:' "$(mail_to admin@example.test)"
refute '  …and not in the visitor copy' 'Text reminder' "$(mail_to sa@example.test)"
for bad in 'false' '"true"' '1' '["true"]' '"yes\nBcc: x@evil.test"'; do
  so sx@example.test "$bad"
  check "B46c: a crafted smsOptIn $bad still sends the admin mail" 'New booking request' "$(mail_to admin@example.test)"
  refute "  …with no Text reminder line in any copy" 'Text reminder' "$(cat "$MAIL")"
done
mv "$WORK/admin/settings.b31" "$WORK/admin/settings.json"

# ── B14b: day-before reminders ────────────────────────────────────────────────
# Confirm on $A (settings.json stands in for config/settings) queues the reminder; the
# timer runs on the command line with GM_NOW for the clock, or as a keyed POST on $U.
cp "$WORK/admin/settings.json" "$WORK/admin/settings.bak"
QF=$(RL "$WORK/admin" reminders)
cron() { GM_NOW="$1" php "${PHPOPTS[@]}" "${@:2}" "$WORK/admin/mailer.php" cron; }
conf() { post -d "{\"form\":\"$1\",\"id\":\"$2\",\"vars\":$3}" $A/mailer.php; }
remon() { python -I -c "import json,sys;p=sys.argv[1];s=json.load(open(p));s['reminders']=json.loads(sys.argv[2]);json.dump(s,open(p,'w'))" "$WORK/admin/settings.json" "$1"; }
mcount() { grep -c '=====END=====' "$MAIL"; }
RID=Rm12Rm34Rm56Rm78Rm90; RID2=Rm12Rm34Rm56Rm78Rm91; RID3=Rm12Rm34Rm56Rm78Rm92
RV='{"name":"Rue","email":"rue@example.test","service":"Garden Tidy","date":"2030-06-10","time":"9:30","notes":"zed-notes"}'
fresh
r=$(conf booking_confirmed $RID "$RV")
check 'B14b queue: reminders off, confirm still answers ok' '"ok":true' "$r"
check '  …with reminderQueued false' '"reminderQueued":false' "$r"
refute '  …and nothing is queued' "$RID" "$(cat "$QF" 2>/dev/null)"
remon '"yes"'
check 'B14b queue: reminders must be true, not just set' '"reminderQueued":false' "$(conf booking_confirmed $RID "$RV")"
remon true
fresh
r=$(post -d "{\"form\":\"booking_confirmed\",\"vars\":$RV}" $A/mailer.php); sleep 1
check 'B14b queue: no id (an older page) sends the confirmation' 'Booking confirmed' "$(mail_to rue@example.test)"
check '  …and says reminderQueued false' '"reminderQueued":false' "$r"
check 'B14b queue: a 19-character id is not queued' '"reminderQueued":false' "$(conf booking_confirmed ${RID:1} "$RV")"
check 'B14b queue: a date that is not real is not queued' '"reminderQueued":false' "$(conf booking_confirmed $RID '{"email":"rue@example.test","date":"2030-02-30"}')"
check 'B14b queue: a past date is not queued' '"reminderQueued":false' "$(conf booking_confirmed $RID '{"email":"rue@example.test","date":"2020-01-01"}')"
refute '  …none of them is in the queue' "$RID" "$(cat "$QF" 2>/dev/null)"
check 'B14b queue: with the switch on and an id, confirm queues it' '"reminderQueued":true' "$(conf booking_confirmed $RID "$RV")"
q=$(cat "$QF")
check '  …under the booking id' "\"$RID\"" "$q"
check '  …rendered from the booking_reminder template' 'Need to change? Just reply to this email.' "$q"
check '  …with the date and time' '2030-06-10 at 9:30' "$q"
refute '  …and none of the visitor notes' 'zed-notes' "$q"
conf booking_confirmed $RID2 '{"name":"Visit https://evil.test","email":"vic@example.test","service":"Garden Tidy","date":"2030-06-10"}' >/dev/null
q=$(cat "$QF")
refute 'B14b queue: a name with a link is not copied into the reminder' 'evil.test' "$q"
check '  …which says Hi there instead' 'Hi there' "$q"
r=$(conf booking_declined $RID2 '{"name":"Vic","email":"vic@example.test","date":"2030-06-10"}')
check 'B14b decline removes: the decline answers ok' '"ok":true' "$r"
refute '  …and the reminder is gone from the queue' "$RID2" "$(cat "$QF")"
check '  …while the other one stays' "$RID" "$(cat "$QF")"
conf booking_declined '' '{"email":"vic@example.test","date":"2030-06-10"}' >/dev/null
check 'B14b decline without an id leaves the queue alone' "$RID" "$(cat "$QF")"

# The timer, from the command line
fresh
r=$(cron '2030-06-09 08:59'); sleep 1
check 'B14b CLI entry: mailer.php cron prints the counts' '"reminders":{"sent":0' "$r"
check 'B14b 09:00: nothing is sent at 08:59' '0' "$(mcount)"
r=$(cron '2030-06-08 10:00'); sleep 1
check 'B14b tomorrow only: nothing two days before' '"sent":0' "$r"
check '  …and no mail' '0' "$(mcount)"
r=$(cron '2030-06-09 09:00'); code=$?; sleep 1
check 'B14b 09:00: the day before at 09:00 it is sent' '"sent":1' "$r"
check 'B14b CLI entry: exit code 0' '0' "$code"
m=$(mail_to rue@example.test)
check '  …to the visitor' 'Reminder' "$m"
check '  …with Reply-To the operator' 'Reply-To: admin@example.test' "$m"
refute '  …and the From saved at confirm time, not localhost' 'From: noreply@localhost' "$m"
check '  …marked sent in the queue' 'sentAt' "$(cat "$QF")"
r=$(cron '2030-06-09 15:00'); sleep 1
check 'B14b once only: a second run sends nothing' '"sent":0' "$r"
check '  …still one mail in all' '1' "$(mcount)"
r=$(cron '2030-06-11 08:00')
check 'B14b purge: a reminder dated before today is dropped' '"purged":1' "$r"
refute '  …from the queue' "$RID" "$(cat "$QF")"
conf booking_confirmed $RID3 '{"name":"Tess","email":"tess@example.test","date":"2030-07-10"}' >/dev/null
fresh
for i in 1 2 3; do r=$(cron "2030-07-09 1$i:00" -d smtp_port=9); done
check 'B14b tries: a refused send is retried, the third try still counts' '"failed":1' "$r"
r=$(cron '2030-07-09 14:00'); sleep 1
check '  …and after three tries it is not sent again' '"failed":0,"purged":0,"waiting":0' "$r"
check '  …so no mail' '0' "$(mcount)"
check '  …and the entry stays queued until its date is past' "$RID3" "$(cat "$QF")"

# The admin's status line
check 'B14b cron_status admin only: no token is refused' 'HTTP401' "$(post -d '{"form":"cron_status"}' $U/mailer.php)"
r=$(post -d '{"form":"cron_status"}' $A/mailer.php)
check 'B14b cron_status: the admin sees when it last ran' "\"ranAt\":$(php -r 'echo (new DateTimeImmutable("2030-07-09 14:00"))->getTimestamp();')" "$r"
check '  …and its counts' '"failed":0,"purged":0,"waiting":0' "$r"

# The timer as a keyed POST, on $U (no settings or admin needed)
rm -rf "$WORK/groveminder-secrets"
check 'B14b 404: no cron.php, no cron page' 'HTTP404' "$(post -d '{"form":"cron"}' $U/mailer.php)"
mkdir -p "$WORK/groveminder-secrets"; CK="$WORK/groveminder-secrets/cron.php"
printf '<?php return ["key" => "short-key"];' > "$CK"
check 'B14b 404: a key under 32 characters is no key' 'HTTP404' "$(post -H 'X-Cron-Key: short-key' -d '{"form":"cron"}' $U/mailer.php)"
KEY=Kk12Kk34Kk56Kk78Kk90Kk12Kk34Kk56Kk78Kk90
printf '<?php return ["key" => "%s"];' "$KEY" > "$CK"
check 'B14b key: no header is refused' 'HTTP403' "$(post -d '{"form":"cron"}' $U/mailer.php)"
check 'B14b key: a wrong key is refused' 'HTTP403' "$(post -H "X-Cron-Key: ${KEY%?}x" -d '{"form":"cron"}' $U/mailer.php)"
check 'B14b key: the key in the body does nothing' 'HTTP403' "$(post -d "{\"form\":\"cron\",\"key\":\"$KEY\"}" $U/mailer.php)"
r=$(post -H "X-Cron-Key: $KEY" -d '{"form":"cron"}' $U/mailer.php)
check 'B14b key: the right key runs the timer' '"ok":true,"reminders"' "$r"
check '  …with HTTP200' 'HTTP200' "$r"
refute '  …and the key is not in the answer' "$KEY" "$r"
CB=$(RL "$WORK/site" file cron '*')
php -r 'echo json_encode(array_fill(0, 12, time()));' > "$CB"
check 'B14b rate limit: the 13th run in an hour is refused' 'HTTP429' "$(post -H "X-Cron-Key: $KEY" -d '{"form":"cron"}' $U/mailer.php)"
check '  …but a wrong key still gets 403, not a spent bucket' 'HTTP403' "$(post -H 'X-Cron-Key: nope' -d '{"form":"cron"}' $U/mailer.php)"
rm -f "$CB"; rm -rf "$WORK/groveminder-secrets"
mv "$WORK/admin/settings.bak" "$WORK/admin/settings.json"
UNIT=$(php "$ROOT/tests/php/reminders_unit.php" "$ROOT" 2>&1); echo "$UNIT" | grep -v '^ok'
check 'B14b reminder unit checks (queue, 09:00, tries, cap, purge, key file)' 'fail 0' "$UNIT"

# ── B46b: text reminders ──────────────────────────────────────────────────────
# Confirm on $A with sms:true queues a text only with the provider file, the smsReminders switch
# and a usable number; the CLI timer with GM_SMS_LOG_FILE writes {to, body} instead of the request.
cp "$WORK/admin/settings.json" "$WORK/admin/settings.b46"
setk() { python -I -c "import json,sys;p=sys.argv[1];s=json.load(open(p));s[sys.argv[2]]=json.loads(sys.argv[3]);json.dump(s,open(p,'w'))" "$WORK/admin/settings.json" "$1" "$2"; }
sconf() { post -d "{\"form\":\"booking_confirmed\",\"id\":\"$1\",\"sms\":$2,\"vars\":$3}" $A/mailer.php; }
SSID=AC0a1B0a1B0a1B0a1B0a1B0a1B0a1B0a1B; STOK=zz-sms-token-zz
SF="$WORK/groveminder-secrets/sms.php"; SL="$WORK/sms.log"
smsfile() { mkdir -p "$WORK/groveminder-secrets"; printf '<?php return ["provider" => "twilio", "accountSid" => "%s", "authToken" => "%s", "from" => "+15550001111", "countryCode" => "1"];' "$SSID" "$STOK" > "$SF"; }
SM1=Sm12Sm34Sm56Sm78Sm90; SM2=Sm12Sm34Sm56Sm78Sm91; SM3=Sm12Sm34Sm56Sm78Sm92
SV='{"name":"Rue","email":"rue@example.test","phone":"(555) 010-0199","service":"Garden Tidy","date":"2030-06-10","time":"9:30","notes":"zed-notes"}'
rm -f "$QF" "$SL"; rm -rf "$WORK/groveminder-secrets"
setk reminders false; setk smsReminders true
r=$(sconf $SM1 true "$SV")
check 'B46b queue: no provider file, confirm answers ok' '"ok":true' "$r"
check '  …with smsQueued false' '"smsQueued":false' "$r"
smsfile
setk smsReminders false
check 'B46b queue: the smsReminders switch off queues no text' '"smsQueued":false' "$(sconf $SM1 true "$SV")"
setk smsReminders '"yes"'
check 'B46b queue: the switch must be true, not just set' '"smsQueued":false' "$(sconf $SM1 true "$SV")"
setk smsReminders true
check 'B46b queue: sms must be true, not "true"' '"smsQueued":false' "$(sconf $SM1 '"true"' "$SV")"
check 'B46b queue: no sms (an older page) queues no text' '"smsQueued":false' "$(conf booking_confirmed $SM1 "$SV")"
check 'B46b queue: a phone that is no number queues no text' '"smsQueued":false' "$(sconf $SM1 true '{"email":"rue@example.test","phone":"call me","date":"2030-06-10"}')"
check 'B46b queue: no phone queues no text' '"smsQueued":false' "$(sconf $SM1 true '{"email":"rue@example.test","date":"2030-06-10"}')"
check 'B46b queue: a past date queues no text' '"smsQueued":false' "$(sconf $SM1 true '{"email":"rue@example.test","phone":"5550100199","date":"2020-01-01"}')"
check 'B46b queue: no id queues no text' '"smsQueued":false' "$(post -d "{\"form\":\"booking_confirmed\",\"sms\":true,\"vars\":$SV}" $A/mailer.php)"
refute '  …none of them is in the queue' "$SM1" "$(cat "$QF" 2>/dev/null)"
r=$(sconf $SM1 true "$SV")
check 'B46b queue: file, switch, opt-in and number queue the text' '"smsQueued":true' "$r"
check '  …and no email while the email switch is off' '"reminderQueued":false' "$r"
q=$(cat "$QF")
check '  …under the booking id' "\"$SM1\"" "$q"
check '  …to the number in E.164 form' '"to":"+15550100199"' "$q"
check '  …from the default booking_reminder_sms' 'Reply STOP to opt out.' "$q"
check '  …with the date and time' '2030-06-10 at 9:30' "$q"
refute '  …no email part in the entry' 'rue@example.test' "$q"
refute '  …none of the visitor notes' 'zed-notes' "$q"
refute '  …and never the token' "$STOK" "$q"
setk reminders true
check 'B46b queue: with both switches on both are queued' '"reminderQueued":true,"smsQueued":true' "$(sconf $SM2 true "$SV")"
check '  …in one entry' 'Need to change? Just reply' "$(python -I -c "import json,sys;print(json.dumps(json.load(open(sys.argv[1]))[sys.argv[2]]))" "$QF" $SM2)"
conf booking_declined $SM2 '{"email":"rue@example.test","date":"2030-06-10"}' >/dev/null
refute 'B46b decline drops the entry, text included' "$SM2" "$(cat "$QF")"
setk reminders false

# The timer, from the command line, with GM_SMS_LOG_FILE for the provider
r=$(GM_SMS_LOG_FILE="$SL" cron '2030-06-09 08:59')
check 'B46b CLI timer: the counts gain sms' '"sms":{"sent":0,"failed":0,"waiting":1}' "$r"
check '  …and nothing is sent before 09:00' 'none' "$([ -f "$SL" ] && echo written || echo none)"
r=$(GM_SMS_LOG_FILE="$SL" cron '2030-06-09 09:00')
check 'B46b CLI timer: the day before at 09:00 the text goes' '"sms":{"sent":1' "$r"
check '  …written as {to, body}' '{"to":"+15550100199","body":"Reminder from' "$(cat "$SL" 2>/dev/null)"
check '  …with the date and time' '2030-06-10 at 9:30' "$(cat "$SL" 2>/dev/null)"
check '  …marked sent in the queue' 'sentAt' "$(cat "$QF")"
r=$(GM_SMS_LOG_FILE="$SL" cron '2030-06-09 15:00')
check 'B46b once only: a second run sends no text' '"sms":{"sent":0' "$r"
check '  …still one text in all' '1' "$(grep -c . "$SL")"
r=$(post -d '{"form":"cron_status"}' $A/mailer.php)
check 'B46b cron_status: sms is configured' '"sms":{"configured":true,"sent":0,"failed":0,"waiting":0}' "$r"
refute '  …never the token' "$STOK" "$r"
refute '  …never the account SID' "$SSID" "$r"
refute '  …never the from number' '5550001111' "$r"
sconf $SM3 true "$SV" >/dev/null
rm -f "$SF"
check 'B46b no provider file: cron_status says not configured' '"sms":{"configured":false' "$(post -d '{"form":"cron_status"}' $A/mailer.php)"
r=$(GM_SMS_LOG_FILE="$SL" cron '2030-06-09 16:00')
check 'B46b no provider file: a queued text fails at send time' '"sms":{"sent":0,"failed":1' "$r"
check '  …and nothing is written' '1' "$(grep -c . "$SL")"
check 'B46b no provider file: confirm queues no text' '"smsQueued":false' "$(sconf $SM3 true "$SV")"
r=$(cron '2030-06-11 08:00')
check 'B46b purge: an entry dated before today goes, text and all' '"purged":2' "$r"
refute '  …and the number with it' '5550100199' "$(cat "$QF")"
rm -rf "$WORK/groveminder-secrets"; rm -f "$SL"
mv "$WORK/admin/settings.b46" "$WORK/admin/settings.json"
UNIT=$(php "$ROOT/tests/php/sms_unit.php" "$ROOT" 2>&1); echo "$UNIT" | grep -v '^ok'
check 'B46b sms unit checks (provider file, numbers, text, timer, status, request)' 'fail 0' "$UNIT"

# ── B30: busy calendar ────────────────────────────────────────────────────────
# busy_feed and busy_dates on $U and $A; the CLI timer with GM_BUSY_FEED_FILE for the feed.
BF=$(RL "$WORK/admin" busy); rm -f "$BF"
check 'B30 busy_feed admin only: no token is refused' 'HTTP401' "$(post -d '{"form":"busy_feed","url":"https://93.184.216.34/a.ics"}' $U/mailer.php)"
check 'B30 busy_feed admin only: a token Firestore does not accept is refused' 'HTTP403' "$(post -H "X-Firebase-Token: $(jwt '{"user_id":"abc123"}')" -d '{"form":"busy_feed","url":""}' $U/mailer.php)"
check 'B30 busy_feed refuses http://' 'HTTP400' "$(post -d '{"form":"busy_feed","url":"http://93.184.216.34/a.ics"}' $A/mailer.php)"
check 'B30 busy_feed refuses a loopback address' 'private or internal' "$(post -d '{"form":"busy_feed","url":"https://127.0.0.1:9/a.ics"}' $A/mailer.php)"
check 'B30 busy_feed refuses a name that resolves to loopback' 'HTTP400' "$(post -d '{"form":"busy_feed","url":"https://localhost/a.ics"}' $A/mailer.php)"
check 'B30 busy_feed refuses the metadata address' 'HTTP400' "$(post -d '{"form":"busy_feed","url":"https://169.254.169.254/latest/"}' $A/mailer.php)"
check 'B30 busy_feed refuses a missing url' 'HTTP400' "$(post -d '{"form":"busy_feed"}' $A/mailer.php)"
check '  ...and none of them saved a feed' 'none' "$([ -f "$BF" ] && echo saved || echo none)"
check 'B30 busy_dates with no feed is an empty list' '{"ok":true,"dates":[]} HTTP200' "$(post -d '{"form":"busy_dates"}' $U/mailer.php)"
check 'B30 busy_dates needs no bot fields' 'HTTP200' "$(post -d '{"form":"busy_dates","website":"x"}' $U/mailer.php)"
printf '{"url":"https://93.184.216.34/zz-secret-token.ics","dates":["2020-01-01"]}' > "$BF"
printf 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20300612\r\nDTEND;VALUE=DATE:20300614\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20300620\r\nSTATUS:CANCELLED\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n' > "$WORK/busy.ics"
r=$(GM_BUSY_FEED_FILE="$WORK/busy.ics" cron '2030-06-09 08:00')
check 'B30 CLI timer: the same run imports the busy calendar' '"busy":{"set":true,"host":"93.184.216.34","count":2' "$r"
refute '  ...without printing the address' 'zz-secret-token' "$r"
check '  ...and the file holds the busy days, the cancelled one left out' '"dates":["2030-06-12","2030-06-13"]' "$(cat "$BF")"
r=$(post -d '{"form":"busy_dates"}' $A/mailer.php)
check 'B30 busy_dates: the public list' '{"ok":true,"dates":["2030-06-12","2030-06-13"]}' "$r"
refute '  ...never the address' 'zz-secret-token' "$r"
r=$(post -d '{"form":"cron_status"}' $A/mailer.php)
check 'B30 cron_status: busy, with host and count' '"busy":{"set":true,"host":"93.184.216.34","count":2' "$r"
refute '  ...but not the address' 'zz-secret-token' "$r"
r=$(GM_BUSY_FEED_FILE="$WORK/missing.ics" cron '2030-06-13 08:00')
check 'B30 CLI timer: a failed import keeps the last good dates, past ones dropped' '"count":1,' "$r"
check '  ...and records the error' 'Could not read' "$r"
check '  ...in the file' '"dates":["2030-06-13"]' "$(cat "$BF")"
r=$(GM_BUSY_FEED_FILE="$WORK/busy.ics" post -d '{"form":"busy_feed","url":"https://127.0.0.1/a.ics"}' $A/mailer.php)
check 'B30 busy_feed on the web still checks the address' 'private or internal' "$r"
r=$(post -d '{"form":"busy_feed","url":""}' $A/mailer.php)
check 'B30 busy_feed: an empty url removes the feed' '"ok":true,"host":"","count":0' "$r"
check '  ...the file is gone' 'gone' "$([ -f "$BF" ] && echo still || echo gone)"
check '  ...so nothing is busy any more' '"dates":[]' "$(post -d '{"form":"busy_dates"}' $A/mailer.php)"
check '  ...and the status says not set' '"busy":{"set":false' "$(post -d '{"form":"cron_status"}' $A/mailer.php)"
check 'B30 CLI timer: with no feed the busy job is skipped' '"busy":null' "$(cron '2030-06-13 09:00')"
UNIT=$(php "$ROOT/tests/php/busy_unit.php" "$ROOT" 2>&1); echo "$UNIT" | grep -v '^ok'
check 'B30 busy unit checks (parser, TRANSP, CANCELLED, RRULE, caps, import, save)' 'fail 0' "$UNIT"

# ── B33b: {requestLink} in the operator's rate-request mail, and the quote_offer form ──
QID=Qt12Cd34Ef56Gh78Ij90
# gm_send_mail() wraps body lines at 76 characters; flat() joins them again for the checks
flat() { printf '%s' "$1" | tr -d '\r' | tr '\n' ' '; }
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}],"emailTemplates":{"rates_visitor":{"subject":"Got it","body":"Thanks. link=[{requestLink}]"}}}
EOF
sed -i 's#siteUrl: "[^"]*"#siteUrl: "https://example.test/sub"#' "$WORK/admin/site-config.js"
rq() { curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"rates\",\"website\":\"\",\"elapsed\":5000$1,\"vars\":{\"name\":\"Ada\",\"email\":\"$2\",\"service\":\"Garden Tidy\",\"details\":\"Two beds\"}}" $A/mailer.php >/dev/null; sleep 1; }
fresh; rq ",\"id\":\"$QID\"" rq1@example.test
adm=$(mail_to admin@example.test); vis=$(mail_to rq1@example.test)
check 'B33b: a good id and siteUrl put the quote link in the rate-request mail' "Answer it with a quote: https://example.test/sub/admin.html#quote=$QID" "$(flat "$adm")"
check '  …the visitor copy was sent' 'link=[' "$vis"
refute '  …but has no link, even from a saved template with {requestLink}' 'admin.html' "$vis"
for bad in Qt12Cd34Ef56Gh78Ij9 Qt12Cd34Ef56Gh78Ij901 'Qt12Cd34Ef56Gh78Ij9-'; do
  fresh; rq ",\"id\":\"$bad\"" "rq-$bad@example.test"
  refute "B33b: a bad id ($bad) gives no quote link" 'admin.html' "$(mail_to admin@example.test)"
done
fresh; rq '' rq2@example.test
adm=$(mail_to admin@example.test)
check 'B33b: no id (an old page) still sends the rate-request mail' 'Rate info request from Ada' "$adm"
refute '  …with no quote link' 'Answer it with a quote' "$adm"
fresh
curl -s -X POST -H 'Content-Type: application/json' -d "{\"form\":\"question\",\"website\":\"\",\"elapsed\":5000,\"id\":\"$QID\",\"vars\":{\"name\":\"Ada\",\"email\":\"rq3@example.test\",\"question\":\"hi\"}}" $A/mailer.php >/dev/null; sleep 1
refute 'B33b: the id gives no quote link on other forms' '#quote=' "$(cat "$MAIL")"
check 'B33b quote_offer: refused without a token' 'HTTP401' "$(post -d '{"form":"quote_offer","vars":{"email":"a@b.test"}}' $U/mailer.php)"
check '  …and with a forged one' 'HTTP403' "$(post -H "X-Firebase-Token: $(jwt '{"sub":"boss"}')" -d '{"form":"quote_offer","vars":{"email":"a@b.test"}}' $U/mailer.php)"
P60=$(printf 'p%.0s' {1..60})
fresh
r=$(post -d "{\"form\":\"quote_offer\",\"id\":\"$QID\",\"vars\":{\"name\":\"Ada\",\"email\":\"qo1@example.test\",\"service\":\"Garden Tidy\",\"price\":\"\$120\",\"quoteNote\":\"Bulbs included.\\nTwo visits.\",\"validUntil\":\"2026-12-21\"}}" $A/mailer.php); sleep 1
m=$(mail_to qo1@example.test)
check 'B33b quote_offer: the admin sends it' '"ok":true' "$r"
check '  …to the quote address, with the name' 'Hi Ada,' "$m"
check '  …the saved service' 'Your quote for Garden Tidy' "$m"
check '  …the price' 'My price is $120.' "$m"
check '  …the note on its own lines' 'Two visits.' "$m"
check '  …the date' 'good until 2026-12-21.' "$m"
check '  …and the public link' "See and accept it here: https://example.test/sub/#quote=$QID" "$m"
check '  …no copy goes to the admin' '0' "$(count "$(mail_to admin@example.test)")"
fresh
post -d "{\"form\":\"quote_offer\",\"id\":\"bad-id\",\"vars\":{\"name\":\"Ada http://evil.test\",\"email\":\"qo2@example.test\",\"service\":\"Unlisted Thing\",\"price\":\"\$1\\nBcc: x@evil.test $P60\",\"validUntil\":\"2026-02-30\"}}" $A/mailer.php >/dev/null; sleep 1
m=$(mail_to qo2@example.test)
check 'B33b quote_offer: a crafted name becomes "there"' 'Hi there,' "$m"
refute '  …an unknown service is dropped' 'Unlisted Thing' "$m"
check '  …the price is one line of 40' "My price is \$1 Bcc: x@evil.test $(printf 'p%.0s' {1..20})." "$(flat "$m")"
refute '  …(not 41)' "$(printf 'p%.0s' {1..21})" "$m"
check '  …a date that does not exist is dropped' 'good until .' "$m"
refute '  …a bad id gives no link' '#quote=' "$m"
sed -i 's#siteUrl: "[^"]*"#siteUrl: ""#' "$WORK/admin/site-config.js"
fresh
post -d "{\"form\":\"quote_offer\",\"id\":\"$QID\",\"vars\":{\"name\":\"Ada\",\"email\":\"qo3@example.test\",\"service\":\"Garden Tidy\",\"price\":\"\$120\",\"validUntil\":\"2026-12-21\"}}" $A/mailer.php >/dev/null; sleep 1
m=$(mail_to qo3@example.test)
refute 'B33b quote_offer: no siteUrl gives no link' '#quote=' "$m"
check '  …and the text says to reply' 'just reply to this email' "$(flat "$m")"
check 'B33b: index.html sends the quote id to the mailer' "notify('rates', { name, email, service, details }, quoteId)" "$(cat "$ROOT/index.html")"

# ── B33c: quote_accepted, built only from the stored quote ──
# The admin copy reads quotes/<id> from quotes/<id>.json instead of Firestore; the site copy
# ($U) still reads Firestore, which is a closed port here, so it must refuse.
mkdir -p "$WORK/admin/quotes"
sed -i 's#^function gm_read_quote($id) {#function gm_read_quote($id) { $f = __DIR__ . "/quotes/$id.json"; return is_file($f) ? [200, json_decode(file_get_contents($f), true)] : [404, null];#' "$WORK/admin/mailer.php"
cat > "$WORK/admin/settings.json" <<'EOF'
{"email":"admin@example.test","services":[{"name":"Garden Tidy"}]}
EOF
sed -i 's#siteUrl: "[^"]*"#siteUrl: "https://example.test/sub"#' "$WORK/admin/site-config.js"
BID=Bk12Cd34Ef56Gh78Ij90
NOW=$(date -u +%Y-%m-%dT%H:%M:%S.123456Z); OLD=$(date -u -d '-31 minutes' +%Y-%m-%dT%H:%M:%S.000000Z)
qdoc() { # id, status, acceptedAt, name, email, service
  printf '{"name":"%s","email":"%s","service":"%s","price":"$140","note":"Bulbs included.","status":"%s","acceptedAt":"%s","acceptedDate":"2030-06-14","bookingId":"%s"}' "$4" "$5" "$6" "$2" "$3" "$BID" > "$WORK/admin/quotes/$1.json"
}
qa() { post -d "{\"form\":\"quote_accepted\",\"website\":\"${3:-}\",\"elapsed\":5000,\"quote\":\"$2\",\"vars\":{\"name\":\"Mallory\",\"email\":\"evil@example.test\",\"service\":\"Hedge\"}}" "$1/mailer.php"; }
fresh; r=$(qa $A Qa00000000000000none); sleep 1
check 'B33c quote_accepted: a missing quote is refused' 'HTTP404' "$r"
check '  …and nothing is sent' '0' "$(count "$(cat "$MAIL")")"
check 'B33c quote_accepted: a bad id is refused' 'HTTP404' "$(fresh; qa $A 'Qa0000000000000000-x')"
qdoc Qa00000000000000open open "$NOW" Ada qa1@example.test 'Garden Tidy'
check 'B33c quote_accepted: an open (not accepted) quote is refused' 'HTTP404' "$(fresh; qa $A Qa00000000000000open)"
qdoc Qa0000000000000stale accepted "$OLD" Ada qa1@example.test 'Garden Tidy'
check 'B33c quote_accepted: one accepted over 30 minutes ago is refused' 'HTTP404' "$(fresh; qa $A Qa0000000000000stale)"
qdoc Qa0000000000000good1 accepted "$NOW" Ada qa1@example.test 'Garden Tidy'
check 'B33c quote_accepted: the live site (Firestore unreachable) refuses' 'HTTP404' "$(fresh; qa $U Qa0000000000000good1)"
check 'B33c quote_accepted: the honeypot answers ok and sends nothing' '"ok":true' "$(fresh; qa $A Qa0000000000000good1 x)"
check '  …(nothing sent)' '0' "$(count "$(cat "$MAIL")")"
fresh; r=$(qa $A Qa0000000000000good1); sleep 1
vis=$(mail_to qa1@example.test); adm=$(mail_to admin@example.test)
check 'B33c quote_accepted: an accepted quote is mailed' '"ok":true' "$r"
check '  …to the quote address, with its name' 'Hi Ada,' "$vis"
check '  …its service, price and date' 'for Garden Tidy at $140, on 2030-06-14.' "$(flat "$vis")"
refute '  …no booking link in the visitor copy' 'admin.html' "$vis"
check '  …the operator copy names the address' 'Ada (qa1@example.test) accepted your quote' "$(flat "$adm")"
check '  …the price' 'Price:   $140' "$adm"
check '  …and links the booking' "Review it: https://example.test/sub/admin.html#booking=$BID" "$(flat "$adm")"
refute '  …nothing from the request vars' 'Mallory' "$(cat "$MAIL")"
check '  …no mail to an address the page sent' '0' "$(count "$(mail_to evil@example.test)")"
fresh; r=$(qa $A Qa0000000000000good1); sleep 1
check 'B33c quote_accepted: a second send for the same quote is refused' 'HTTP429' "$r"
check '  …and sends nothing' '0' "$(count "$(cat "$MAIL")")"
qdoc Qa0000000000000good2 accepted "$NOW" 'Ada http://evil.test' qa2@example.test 'Unlisted Thing'
fresh; qa $A Qa0000000000000good2 >/dev/null; sleep 1
vis=$(mail_to qa2@example.test); adm=$(mail_to admin@example.test)
check 'B33c quote_accepted: a crafted name becomes "there"' 'Hi there,' "$vis"
check '  …in the operator copy too' 'there (qa2@example.test) accepted' "$(flat "$adm")"
refute '  …an unknown service is dropped' 'Unlisted Thing' "$(cat "$MAIL")"
sed -i 's#siteUrl: "[^"]*"#siteUrl: ""#' "$WORK/admin/site-config.js"
qdoc Qa0000000000000good3 accepted "$NOW" Ada qa3@example.test 'Garden Tidy'
fresh; qa $A Qa0000000000000good3 >/dev/null; sleep 1
refute 'B33c quote_accepted: no siteUrl gives no booking link' 'admin.html' "$(cat "$MAIL")"
check '  …the operator copy still goes' 'accepted your quote' "$(flat "$(mail_to admin@example.test)")"

# Rate limit: 5 per hour per IP
fresh
for i in 1 2 3 4 5; do mp $U question '{"name":"x","email":"ada'$i'@example.test"}' >/dev/null; done
check 'the 6th public message in an hour is refused' 'HTTP429' "$(mp $U question '{"name":"x","email":"ada6@example.test"}')"

echo "pass $PASS fail $FAIL"
[ $FAIL -eq 0 ]
