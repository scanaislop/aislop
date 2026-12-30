#!/bin/sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
bin="$work/portable install"
dist="$bin/node_modules/aislop/dist"
mkdir -p "$dist" "$work/workspace"
go build -o "$bin/aislop.exe" "$here/launcher.go"
cp "$bin/aislop.exe" "$bin/aislop-mcp.exe"
ln -s "$bin/aislop.exe" "$work/aislop"
cd "$work/workspace"
cat > "$dist/cli.js" <<'JS'
const assert = require('node:assert/strict')
assert.deepEqual(process.argv.slice(2), ['scan', 'two words', '--json'])
assert.equal(require('node:path').basename(process.cwd()), 'workspace')
process.exitCode = 17
JS
printf 'process.stdin.pipe(process.stdout)\n' > "$dist/mcp.js"
result=0
"$work/aislop" scan 'two words' --json || result=$?
test "$result" = 17
test "$(printf 'stdio' | "$bin/aislop-mcp.exe")" = stdio
