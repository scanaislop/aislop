{
  buildNpmPackage,
  importNpmLock,
  makeWrapper,
  lib,
  stdenv,
  autoPatchelfHook,
  nodejs,
  aislopNpmRoot ? ./container,
}:
let
  manifest = builtins.fromJSON (builtins.readFile (aislopNpmRoot + "/package.json"));
in
buildNpmPackage {
  pname = "aislop";
  version = manifest.dependencies.aislop;
  src = aislopNpmRoot;
  npmDeps = importNpmLock { npmRoot = aislopNpmRoot; };
  npmConfigHook = importNpmLock.npmConfigHook;
  npmFlags = [ "--ignore-scripts" ];
  dontNpmBuild = true;
  nativeBuildInputs = [ makeWrapper ] ++ lib.optional stdenv.hostPlatform.isLinux autoPatchelfHook;
  buildInputs = [ stdenv.cc.cc.lib ];
  installPhase = ''
    runHook preInstall
    mkdir -p $out/lib $out/bin
    cp -r node_modules $out/lib/
    for name in cli mcp; do
      bin=aislop
      if [ "$name" = mcp ]; then bin=aislop-mcp; fi
      makeWrapper ${nodejs}/bin/node "$out/bin/$bin" \
        --add-flags "$out/lib/node_modules/aislop/dist/$name.js"
    done
    runHook postInstall
  '';
  meta = {
    description = "Scan code for unused imports, duplicate logic and other quality issues";
    homepage = "https://scanaislop.com";
    license = lib.licenses.mit;
    mainProgram = "aislop";
    platforms = [ "x86_64-linux" "aarch64-linux" ];
  };
  doInstallCheck = true;
  installCheckPhase = ''
    export AISLOP_NO_TELEMETRY=1
    cli="$out/bin/aislop"
    test "$("$cli" --version)" = "$version"
    mkdir -p "$TMPDIR/project"
    cd "$TMPDIR/project"
    printf 'import os\nanswer = 42\n' > sample.py
    status=0
    "$cli" scan . --json > "$TMPDIR/before.json" || status=$?
    test "$status" = 1
    grep -F 'ruff/F401' "$TMPDIR/before.json"
    "$cli" fix . --json > "$TMPDIR/fix.json"
    test "$(cat sample.py)" = "answer = 42"
    "$cli" scan . --json > "$TMPDIR/after.json"
    grep -F '"score": 100' "$TMPDIR/after.json"
  '';
}
