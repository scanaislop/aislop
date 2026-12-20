#!/bin/sh
set -eu
image=${1:-aislop:distribution}
platform=${2:-linux/arm64}
work=$(mktemp -d)
trap 'rm -f "$work/demo.py"; rmdir "$work"' EXIT
printf 'import os\nanswer = 42\n' > "$work/demo.py"
run() {
  docker run --platform "$platform" --rm --network none -e RUFF_CACHE_DIR=/tmp/ruff --read-only --tmpfs /tmp \
    --user "$(id -u):$(id -g)" --volume "$work:/workspace" "$image" "$@"
}
run --version
status=0
before=$(run scan . --json) || status=$?
test "$status" = 1
echo "$before" | grep -F '"ruff/F401"'
run fix . --json >/dev/null
test "$(cat "$work/demo.py")" = 'answer = 42'
after=$(run scan . --json)
echo "$after" | grep -F "\"score\": 100"
