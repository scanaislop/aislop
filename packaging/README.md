# Distribution checks

All commands below are local checks. None publish artifacts. Run from the repository root.

## Candidate and public versions

The MCP entry point and VS Code extension can be tested against a local build. The container, portable Windows archive and Nix derivation all consume the **published** npm version locked in `container/package-lock.json`. A source checkout of the CLI alone does not contain all six native Python binaries.

After a new npm release, run `npm install --prefix packaging/container --package-lock-only --ignore-scripts --save-exact aislop@VERSION` in a clean checkout. Review the changed integrity hashes and platform dependencies. Update the matching pins in the GitLab component, pre-commit hook and examples. Never publish a candidate manifest for an older CLI.

## VS Code and Open VSX

Follow [the extension build and installed-profile test](../editors/vscode/README.md). Use one VSIX for both stores. Check its contents with `unzip -Z1` and record its SHA-256 digest. Verify ownership of the scanaislop publisher and namespace before requesting publication. A trusted workspace and a separately installed CLI are required.

## MCP

Run `pnpm test` to exercise the registry invocation. See [registry checks](mcp/README.md). The installed package must fix with its own CLI even when npm is offline.

## Docker

Build both architectures with Docker's containerd image store enabled.

```sh
docker buildx build --platform linux/arm64,linux/amd64 --provenance=mode=min --load -t aislop:distribution packaging/container
sh packaging/container/smoke.sh aislop:distribution linux/arm64
sh packaging/container/smoke.sh aislop:distribution linux/amd64
```

Refresh the Node base digest when updating the runtime. Test both platforms before using the same image index for GHCR and Docker Hub. A local BuildKit provenance record does not establish a signed public release.

## Windows

Use Go, npm 11 and a Unix build host. Run `sh packaging/windows/test-launcher.sh` to check argument forwarding, exit codes and MCP standard input. Run `sh packaging/windows/build.sh /tmp/aislop-windows` with a fresh output directory. On Windows x64 with Node 20+ and PowerShell 7, run `./packaging/windows/verify.ps1 -Archive PATH_TO_ZIP` with its adjacent checksum. The distribution workflow transfers the build between runners for this test.

Generate the Scoop manifest with `sh packaging/windows/scoop.sh PATH_TO_ZIP HTTPS_RELEASE_ASSET_URL` only once the exact tested archive is available. Test the manifest from a local file before submission. Generate the WinGet candidate with `sh packaging/windows/winget.sh PATH_TO_ZIP HTTPS_RELEASE_ASSET_URL`. The portable executables forward arguments to Node on PATH. Keep the extracted node_modules directory alongside both executables. Validate with `winget validate --manifest PATH_TO_YAML` and test both managers on clean Windows x64 before submission. Verify install, upgrade and removal, including paths with spaces.

## Nix and CI integrations

Run `nix-build packaging/nix --no-out-link` with nixpkgs available. The derivation includes a Python scan, fix and rescan check. The lockfile includes native optional dependencies for other platforms, so the first Nix build can download considerably more than a normal npm install.

See [installation](../docs/installation.md) for GitLab and JetBrains. In a test repository, verify that an undefined Python name fails the GitLab job and a valid replacement passes. For pre-commit, stage each version separately and use `pre-commit run aislop`.

For a hosted GitLab smoke test, copy `gitlab/templates/aislop.yml` to `templates/aislop.yml` at the root of a disposable project and `gitlab/smoke.yml` to `.gitlab-ci.yml`. The clean job should pass. The undefined job must fail with F821, making this test pipeline red by design. Check both logs before registering a component.

To review a standalone Nixpkgs candidate, run `sh packaging/nix/stage.sh /tmp/aislop-nix` with a fresh path, then `nix-build --no-out-link -E 'with import <nixpkgs> {}; callPackage /tmp/aislop-nix/package.nix {}'`. Review native dependencies, maintainership and the lockfile before proposing it upstream.
