#!/usr/bin/env bash
# Run each plugin's real-browser test: a story in Python, written with the platform's browser kit, against a
# fresh hub that has the plugin's folder and the simulated devices.
#
#   tools/browser.sh [chromium|webkit] [folder for pictures] [plugin id ...]
#
# With no plugin named, every plugin that has a *_browser_test.py is run. Needs Deno, Python and Playwright,
# and the platform beside the store as .platform (see CONTRIBUTING.md).
set -euo pipefail
cd "$(dirname "$0")/.."

browser=${1:-chromium}
shots=${2:-}
shift || true; shift || true
run=.platform/testkit/browser/run.sh
[ -x "$run" ] || { echo "the platform is not beside the store as .platform, or it is one from before it had a browser kit"; exit 1; }

failed=()
ran=0
for test in plugins/*/*_browser_test.py; do
  [ -f "$test" ] || continue
  id=$(basename "$(dirname "$test")")
  if [ $# -gt 0 ] && ! printf '%s\n' "$@" | grep -qx "$id"; then continue; fi
  echo
  echo "== $id: $test"
  ran=$((ran + 1))
  "$run" "$browser" "$test" "${shots:+$shots/$id}" "--plugin=plugins/$id" || failed+=("$id")
done
[ "$ran" -gt 0 ] || { echo "No plugin has a browser test."; exit 0; }
if [ ${#failed[@]} -gt 0 ]; then
  echo
  echo "Failed in $browser: ${failed[*]}"
  exit 1
fi
echo
echo "Every browser test passed in $browser: $ran of $ran."
