#!/bin/sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?pass a new directory for the nixpkgs package}
mkdir "$out"
mkdir "$out/container"
cp "$here/package.nix" "$out/"
cp "$here/../container/package.json" "$here/../container/package-lock.json" "$out/container/"
