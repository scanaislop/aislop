# Installation

The same CLI is published to npm, Homebrew, and PyPI. Pick whichever fits your stack — every channel installs the identical `aislop` and `aislop-mcp` commands.

| Channel | Command | Notes |
|---|---|---|
| npm / npx | `npx aislop@latest scan` | No install; optional native tools are described below |
| Bun / bunx | `bunx aislop@latest scan` | No install; Bun-only projects use `bun audit` for the dependency audit |
| Homebrew | `brew install scanaislop/tap/aislop` | macOS / Linux; pulls Node as a dependency |
| Python / pipx | `pipx install aislop` | Isolated env; needs Node on `PATH` |

## Run without installing

```bash
npx aislop scan

# Bun
bunx aislop scan
```

## Install as a dev dependency

```bash
# npm
npm install --save-dev aislop

# yarn
yarn add --dev aislop

# pnpm
pnpm add -D aislop

# bun
bun add -d aislop
```

## Global install

```bash
npm install -g aislop
# or: bun add -g aislop
aislop scan
```

## GitHub Packages

Install [@scanaislop/aislop](https://github.com/scanaislop/aislop/pkgs/npm/aislop) from the GitHub registry. Use your GitHub username and a classic personal access token with `read:packages` at the password prompt. Keep the token out of the repository. Only the `@scanaislop` scope uses GitHub Packages.

```bash
npm login --scope=@scanaislop --registry=https://npm.pkg.github.com --auth-type=legacy
npm install --save-dev @scanaislop/aislop
npx --no-install aislop scan
```

## Install with Homebrew

macOS and Linux, via the official tap:

```bash
brew install scanaislop/tap/aislop
```

Equivalent two-step form:

```bash
brew tap scanaislop/tap
brew install aislop
```

Homebrew installs Node.js as a runtime dependency if it isn't already present. Upgrade with `brew upgrade aislop`. More: [homebrew-tap](https://github.com/scanaislop/homebrew-tap).

## Install with pipx (Python)

For Python-tooling environments:

```bash
pipx install aislop
```

`pipx` keeps `aislop` in an isolated virtual environment. Plain `pip install --user aislop` also works. Both still require **Node.js** on `PATH`, since the engines run on Node. Upgrade with `pipx upgrade aislop`. More: [PyPI package](https://pypi.org/project/aislop/).

## Bundled tooling

`aislop` ships with its Node-based tooling (oxlint, biome, knip) as package dependencies. Installing the package does not run dependency lifecycle scripts, so the core scanner works with npm v12's secure install defaults.

For bundled **ruff** and **golangci-lint** coverage, run the explicit tool installer once after installing `aislop`:

```bash
aislop-tools
```

For a one-off npx installation:

```bash
npx --yes --package=aislop@latest aislop-tools
```

The command exits non-zero if a supported binary cannot be installed. Run `aislop doctor` afterwards to verify the tools available to each engine.

## Optional Java tools

With JDK 21 or newer on `PATH`, install pinned, checksum-verified google-java-format, PMD, and Checkstyle distributions:

```bash
aislop-tools --java
# Or with npx:
npx --yes --package=aislop@latest aislop-tools --java
```

Existing executable system installations take precedence. Java formatting still requires a build-file opt-in, and Checkstyle uses the project's configuration. Run `aislop doctor` to check availability.

## External tools

Some checks depend on tools already installed on your machine:

- `gofmt`, `govulncheck` (Go)
- `cargo`, `clippy` (Rust)
- `rubocop` (Ruby)
- `phpcs`, `php-cs-fixer` (PHP)
- `pmd`, plus `google-java-format` and `checkstyle` when the project uses them (Java). Install them with `aislop-tools --java` and JDK 21+, or use compatible system installations.
- `scalafmt` when the project has a `.scalafmt.conf` (Scala, needs a JRE)
- `.NET SDK`, `roslynator`, `jb` (C#)
- `cppcheck`, `clang-format`, `clang-tidy` (C/C++)

C# projects receive built-in text and complexity checks without optional lint tools. For project-aware formatting and dependency checks, install the .NET SDK and opt in for repositories you trust:

```yaml
lint:
  csharp:
    projectEvaluation: true
```

See the [rules reference](rules.md#c-linting-hybrid-jb--roslynator) for the optional lint setup.

C/C++ tools are system installs that aislop shells out to - they are not bundled. Install them with your system package manager:

```bash
# macOS
brew install cppcheck llvm

# Debian / Ubuntu
sudo apt install cppcheck clang-format clang-tidy

# Windows (scoop)
scoop install cppcheck llvm
```

Notes:
- `cppcheck` runs on any C/C++ checkout
- `clang-format` runs only when the repo ships a `.clang-format` file
- `clang-tidy` runs only when a `compile_commands.json` is present. aislop discovers it in common generated layouts such as `build/`, `build/<Configuration>/`, `out/`, and `cmake-build-*` (including one or more nested subdirectories under those paths).

If your project writes the database outside the repo root, keep that path stable:

```bash
cmake -S . -B build -DCMAKE_EXPORT_COMPILE_COMMANDS=ON
cmake --build build
```

Run `aislop doctor` to see what is available on your system.

## Requirements

- **Node.js** >= 20

### Optional JVM security tools

With JDK 21+ on PATH, run `aislop-tools --jvm-security` to download pinned, checksum-verified SpotBugs, find-sec-bugs, and OWASP Dependency-Check distributions. These analyzers support compiled Java and Scala projects. Live execution is opt-in; see [JVM analysis](jvm-analysis.md).

## Local container

From a checkout of this repository, build the image once. It installs the pinned npm release, not unpublished changes in your checkout. The default user is non-root. Give it read access to the project.

```bash
docker build -t aislop:local packaging/container
docker run --rm --network none -v "$PWD:/workspace:ro" aislop:local scan .
```

This runs local checks only. Network-dependent audits and optional language tools may be unavailable. To apply fixes, use a writable mount in a trusted checkout and replace `scan .` with `fix .`. Review the diff afterwards.

## GitLab CI/CD

Copy [the component](../packaging/gitlab/templates/aislop.yml) to `.gitlab/aislop.yml` in your project. Include it in `.gitlab-ci.yml` on GitLab versions supporting CI/CD inputs. The runner needs access to npm.

```yaml
include:
  - local: .gitlab/aislop.yml
    inputs:
      stage: test
```

## JetBrains IDEs

Install the CLI globally. Under **Settings → Tools → External Tools**, add a tool named `aislop`. Set **Program** to the absolute path of the installed executable, **Arguments** to `scan .` and **Working directory** to `$ProjectFileDir$`. Run it from **Tools → External Tools** to view the report in the console.
