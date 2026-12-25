#!/bin/zsh
# Checks the skill in your Safari, on the made-up page next to this file. Opens a tab in Claude's window and closes it again.
D=${0:A:h}; S=$D/../safari.sh; T=$(mktemp -d); bad=0
python3 -m http.server 8931 --bind 127.0.0.1 --directory $D >/dev/null 2>&1 & SRV=$!; trap "kill $SRV 2>/dev/null; rm -rf $T" EXIT; sleep 0.6
ok() { local want=$1; shift; local out; out=$("$@" 2>&1); if [[ $out == *$want* ]]; then echo "ok    $want"; else echo "FAIL  wanted: $want"; echo "      got: ${out:0:300}"; bad=1; fi }
$S say "Checking the skill" >/dev/null
ok 'Northlight Studio' $S open http://127.0.0.1:8931/page.html
ok 'link "Maya Lindqvist"' $S read maya
ok 'filled' $S fill 'Client name' 'Fjord Outdoor'
ok 'chose December' $S fill Month December
ok 'filled' $S fill Note $'Send the logo files\nCall on Monday'
ok 'clicked' $S click 'Save note'
ok 'ready' $S wait text 'Note saved for Fjord Outdoor' --for 4
ok 'answered Cancel' $S click 'Send invoice'
ok 'DISABLED' $S click Archive
ok 'NOT FOUND' $S click 'No such thing'
ok 'SEVERAL' $S click S
ok '5 rows from a table' $S table $T/hours.csv
ok '4 rows from a list' $S table $T/team.csv 'css=#team'
ok 'hidden' $S blur on 'Harbour Coffee'
ok 'true' $S js "CSS.highlights.has('claude-hide')"
ok 'shown again' $S blur off
ok 'saved' $S keep skill-check 1
ok 'forgotten' $S forget skill-check
ok 'it "works"' $S run "return await Promise.resolve('it \"works\"')"
ok 'closed' $S close
[ $bad = 0 ] && echo 'all good' || { echo 'something failed'; exit 1; }
