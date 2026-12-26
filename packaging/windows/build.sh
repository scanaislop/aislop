#!/bin/sh
# Build locally on a Unix host with Go, npm 11, zip and shasum.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?pass a new output directory}
mkdir "$out"
out=$(cd "$out" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp "$here"/../container/package*.json "$stage/"
cd "$stage"
npm ci --os=win32 --cpu=x64 --no-bin-links --ignore-scripts --no-audit --no-fund
test -s node_modules/@biomejs/cli-win32-x64/biome.exe
test -s node_modules/@oxlint/binding-win32-x64-msvc/oxlint.win32-x64-msvc.node
test -s node_modules/aislop/tools/python/win32-x64/aislop-python.exe
version=$(node -p 'require("./node_modules/aislop/package.json").version')
printf '%s\r\n' '@echo off' 'node "%~dp0node_modules\aislop\dist\cli.js" %*' > aislop.cmd
printf '%s\r\n' '@echo off' 'node "%~dp0node_modules\aislop\dist\mcp.js" %*' > aislop-mcp.cmd
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -buildvcs=false -ldflags="-s -w" -o aislop.exe "$here/launcher.go"
cp aislop.exe aislop-mcp.exe
archive="aislop-$version-win32-x64.zip"
zip -qr "$out/$archive" node_modules aislop.cmd aislop-mcp.cmd aislop.exe aislop-mcp.exe
cd "$out"
shasum -a 256 "$archive" > "$archive.sha256"
