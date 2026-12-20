#!/bin/sh
# Every gate that has to be green before anything is pushed.
# Add a new gate here, not to a README: a gate nobody runs is not a gate.
set -u
cd "$(dirname "$0")/.." || exit 1
fail=0
run() {
  name="$1"; shift
  printf '\n===== %s =====\n' "$name"
  node "$@" ; code=$?
  if [ $code -eq 0 ]; then printf '%s: PASS\n' "$name"
  else printf '%s: FAIL (exit %s)\n' "$name" "$code"; fail=1; fi
  return 0
}
run legible360 qa/legible360.js
run safearea   qa/safearea.js
run buildid    qa/buildid.js
run fixedstep  qa/fixedstep.js
run teachonce  qa/teachonce.js
printf '\n===== run-all: %s =====\n' "$([ $fail -eq 0 ] && echo GREEN || echo RED)"
exit $fail
