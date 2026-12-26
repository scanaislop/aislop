#!/bin/sh
set -eu
archive=${1:?pass the tested zip path}
url=${2:?pass the release asset URL}
here=$(cd "$(dirname "$0")" && pwd)
scoop=$(sh "$here/scoop.sh" "$archive" "$url")
version=$(printf '%s' "$scoop" | node -p 'JSON.parse(require("fs").readFileSync(0)).version')
hash=$(printf '%s' "$scoop" | node -p 'JSON.parse(require("fs").readFileSync(0)).architecture["64bit"].hash.toUpperCase()')
for entry in aislop.exe aislop-mcp.exe; do
  unzip -p "$archive" "$entry" | head -c 2 | grep -q '^MZ' || exit 1
done
cat <<YAML
# yaml-language-server: \$schema=https://aka.ms/winget-manifest.singleton.1.10.0.schema.json
PackageIdentifier: scanaislop.aislop
PackageVersion: "$version"
PackageLocale: en-US
Publisher: scanaislop
PackageName: aislop
PackageUrl: https://scanaislop.com
License: MIT
ShortDescription: Scan code for unused imports, duplicate logic and other quality issues.
InstallerType: zip
NestedInstallerType: portable
NestedInstallerFiles:
  - RelativeFilePath: aislop.exe
    PortableCommandAlias: aislop
  - RelativeFilePath: aislop-mcp.exe
    PortableCommandAlias: aislop-mcp
Dependencies:
  PackageDependencies:
    - PackageIdentifier: OpenJS.NodeJS.LTS
      MinimumVersion: "20.0.0"
Installers:
  - Architecture: x64
    InstallerUrl: $url
    InstallerSha256: $hash
ManifestType: singleton
ManifestVersion: 1.10.0
YAML
