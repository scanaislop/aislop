#!/bin/sh
set -eu
archive=${1:?pass the tested zip path}
url=${2:?pass the published HTTPS archive URL}
version=$(node -p 'require(process.argv[1]).dependencies.aislop' "$(cd "$(dirname "$0")" && pwd)/../container/package.json")
name="aislop-$version-win32-x64.zip"
test "$(basename "$archive")" = "$name"
case "$url" in
  "https://github.com/scanaislop/aislop/releases/download/v$version/$name") ;;
  *) echo "Expected the matching GitHub release asset" >&2; exit 1 ;;
esac
hash=$(shasum -a 256 "$archive")
read -r expected filename < "$archive.sha256"
if [ "$expected" != "${hash%% *}" ] || [ "$filename" != "$name" ]; then
  echo "Archive checksum or filename mismatch" >&2
  exit 1
fi
cat <<JSON
{
  "version": "$version",
  "description": "Scan code for unused imports, duplicate logic and other quality issues",
  "homepage": "https://scanaislop.com",
  "license": "MIT",
  "depends": "nodejs-lts",
  "architecture": { "64bit": { "url": "$url", "hash": "${hash%% *}" } },
  "bin": ["aislop.cmd", "aislop-mcp.cmd"]
}
JSON
