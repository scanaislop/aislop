#!/bin/sh
set -eu
: "${VSCODE_EXECUTABLE:?Set VSCODE_EXECUTABLE to the VS Code application executable}"
vsix=${1:?pass a local VSIX}
cli=${2:?pass the absolute path to the CLI}
test -x "$cli"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/profile/User" "$work/probe" "$work/editor project"
printf 'import path from "node:path";\nexport const answer=42\n' > "$work/editor project/demo.ts"
printf '%s\n' '{"name":"distribution-probe","version":"1.0.0","publisher":"local","engines":{"vscode":"^1.85.0"}}' > "$work/probe/package.json"
node -p 'JSON.stringify({"aislop.path":process.argv[1],"telemetry.telemetryLevel":"off","update.mode":"none","extensions.autoUpdate":false})' "$cli" > "$work/profile/User/settings.json"
cp "$(dirname "$0")/extension.cjs" "$work/probe/index.js"
export AISLOP_NO_TELEMETRY=1
code --user-data-dir "$work/profile" --extensions-dir "$work/extensions" --install-extension "$vsix"
"$VSCODE_EXECUTABLE" --user-data-dir "$work/profile" --extensions-dir "$work/extensions" \
  --disable-workspace-trust --disable-telemetry --skip-welcome --skip-release-notes \
  --extensionDevelopmentPath="$work/probe" --extensionTestsPath="$work/probe/index.js" "$work/editor project"
test -f "$work/editor project/passed"
