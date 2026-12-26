# Configuration

Run `aislop init` to generate `.aislop/config.yml` with default values. aislop also reads `.aislop/config.yaml` and `.aislop/rules.yaml`; when both spellings exist, the `.yml` file wins.

If a value is invalid, aislop prints a warning that names it, uses the default for that value, and keeps your other settings.

## Default config

```yaml
version: 1

engines:
  format: true
  lint: true
  code-quality: true
  ai-slop: true
  architecture: false    # opt-in, needs rules.yml
  security: true

quality:
  maxFunctionLoc: 80
  maxFileLoc: 400
  maxNesting: 5
  maxParams: 6
  knip: auto             # always | off, see docs/rules.md

security:
  audit: true
  auditTimeout: 25000

scoring:
  weights:
    format: 0.3
    lint: 0.6
    code-quality: 0.8
    ai-slop: 1.0
    architecture: 1.0
    security: 1.5
  thresholds:
    good: 75
    ok: 50
  smoothing: 20
  maxPerRule: 40

ci:
  failBelow: 70          # fail CI below this score
  format: json
  # baseline: .aislop/ci-baseline.json   # fail only on findings not in this file (see docs/ci.md)

# telemetry:
#   enabled: false       # opt out; when unset, telemetry is on locally and off in CI
```

## Ordered per-file overrides

Use one `.aislop/config.yml` and one scan for different file policies:

```yaml
version: 1
quality:
  maxFileLoc: 400
rules:
  complexity/file-too-large: warning
overrides:
  - files: ["**/*.controller.ts"]
    quality:
      maxFileLoc: 700
  - files: ["**/*.generated.ts", "src/legacy/**"]
    rules:
      complexity/file-too-large: off
      ai-slop/trivial-comment: off
  - files: ["src/legacy/critical.service.ts"]
    rules:
      complexity/file-too-large: error
```

Overrides use ordered glob matching, similar to Biome's overrides. Patterns are
relative to the scanned project directory, not the `.aislop` directory. Write
patterns with `/` on every OS; Windows file paths are normalized before matching.
`**` crosses directories, and dot directories are included. Each entry requires a
non-empty `files` list. Multiple positive patterns select a union; negative patterns
such as `!**/*.service.ts` exclude matches from that entry.

Each matching entry merges only the fields it supplies. Later entries win for the
same field or rule, including re-enabling a rule previously set to `off`. Unmatched
files retain the top-level policy. Supported fields are `quality.maxFileLoc`,
`maxFunctionLoc`, `maxNesting`, `maxParams`, and `rules` with `error`, `warning`, or
`off`. Quality values must be positive. Other settings remain project-wide.

Quality overrides feed the existing complexity checks: language multipliers,
exemptions, and the existing line-count tolerance still apply. Rule severity is
resolved before scoring and reporting; `off` suppresses that rule's diagnostic,
not the entire file or an external formatter. Overrides do not grant an exclusion
from mutating fix tools; use `exclude` when generated files must never be rewritten.
The policy is also used by hook/MCP scans and post-fix verification. No LLM or
network resolver is involved in matching. Without overrides, behavior is unchanged.

When using `extends`, an explicitly supplied child `overrides` array replaces the
parent's array, like other arrays; if omitted, the parent's array is inherited.

## Engines

Each engine can be enabled or disabled individually:

```yaml
engines:
  format: true        # formatting checks
  lint: true          # linting checks
  code-quality: true  # complexity, dead code, unused deps
  ai-slop: true       # AI pattern detection
  architecture: false  # custom import/path rules (requires rules.yml)
  security: true       # secrets, risky constructs, dependency audits
```

## Quality thresholds

Control what triggers code quality warnings:

| Setting | Default | Description |
|---|---|---|
| `maxFunctionLoc` | 80 | Max lines per function |
| `maxFileLoc` | 400 | Max lines per file |
| `maxNesting` | 5 | Max control-flow nesting depth |
| `maxParams` | 6 | Max function parameters |

File length counts every physical line, including blank and comment lines. `.tsx`, `.jsx`, and `.go` files get 1.5x `maxFileLoc`, Rust and C/C++ files 2.5x, and `.d.ts` and data-only files are skipped. Function length runs from the signature to the closing brace, minus lines inside multi-line template literals. Python counts only the logical body code (no signature, docstrings, comments, or blank lines). React components get 2x `maxFunctionLoc`, and Rust functions 1.5x.

Both size rules allow 10% over the limit before reporting, so with the defaults a file is flagged above 440 lines and a function above 88. The finding message shows both numbers, for example `File too large (limit: 400, flagged above 440 lines)`.

## Runtime-provided imports

`ai-slop/hallucinated-import` reports imports that no manifest declares. Python dependencies come from `pyproject.toml`, `Pipfile`, `requirements*.txt` files (including `-r` includes and a `requirements/` directory), and PEP 723 inline script metadata.

Some modules come from the runtime instead of a manifest, for example `homeassistant` in a Home Assistant integration, Sage's bundled packages, or `vscode` in a VS Code extension. List them under `imports.provided` so they are not reported:

```yaml
imports:
  provided:
    - homeassistant
    - fpylll
```

Each entry covers the module and its submodules (`homeassistant.core`, `vscode/...`).

## Engine weights

Control how much each engine contributes to the final score:

```yaml
scoring:
  weights:
    format: 0.3       # formatting issues have lighter impact
    lint: 0.6
    code-quality: 0.8
    ai-slop: 1.0      # AI-slop signals stay visible without dominating warnings
    architecture: 1.0
    security: 1.5
  smoothing: 20        # increase to reduce penalty spikes on larger repos
  maxPerRule: 40       # cap one rule family so repeated noise cannot dominate
```

## Extending a shared config

`extends:` lets a project inherit a parent config and override only the keys it cares about. Useful for org-wide baselines.

```yaml
# packages/payments/.aislop/config.yml
extends: ../../.aislop/base.yml

ci:
  failBelow: 80         # override one key, inherit everything else from the parent
```

Multiple parents are supported via an array; later entries win on conflict:

```yaml
extends:
  - ../../.aislop/base.yml
  - ./local-overrides.yml
```

**Resolution rules**

- Paths are relative to the config file declaring `extends:`. Absolute paths are rejected, and resolved targets must stay inside the project root to avoid reading local files outside the repository. Package or URL forms are not yet supported and will fail with a clear error. Extends targets must be regular files no larger than 1 MiB.
- Nested objects (`engines`, `scoring.weights`, `quality`) are deep-merged key-by-key. The child's keys win on conflict.
- Arrays (e.g. `exclude:`) are replaced wholesale, not concatenated. Append in the child if you want to extend rather than overwrite.
- Cycles and chains deeper than 5 levels are rejected at load time, not silently ignored.

## Architecture rules

Create `.aislop/rules.yml` to define custom import and path rules. Enable the architecture engine in your config:

```yaml
engines:
  architecture: true
```

See [examples/architecture-rules.yml](../examples/architecture-rules.yml) for a sample rules file.

## Post-fix project checks

Project checks are off unless you pass `--check <command>` or `--run-checks`. Repository config alone never enables command execution. aislop does not read `package.json`
scripts, and it does not run any other project command on its own. The default
remains the built-in detector pass.

```yaml
fix:
  checks:
    - pnpm typecheck
    - pnpm test
  checkTimeoutMs: 120000   # per command, default 120000
```

A single string is accepted (`checks: pnpm test`) and treated as a one-item list.

Commands run after fixes are written, in this order:

1. With `--run-checks`, each `fix.checks` entry, from first to last.
2. Each `--check <command>` flag, in the order it was given.

The first failing or timed-out command stops the list. aislop prints the
command name and exit status (or that it timed out), restores only the files
this fix run modified, created, or deleted, and exits non-zero. Pre-existing
staged, unstaged, and untracked changes are left byte-for-byte as they were.
Rollback rewrites those fixer-owned paths directly. It does not run `git reset`,
`git checkout`, `git restore`, or `git clean`.

Check output shown in the terminal is truncated to the tail. That output is not
sent in telemetry.

`--dry-run` does not run project checks. Because `fix.checks` is an array, a
child config that sets `checks` replaces the parent's list (see extending a
shared config above).

Rollback snapshots respect `.gitignore`, `.aislopignore`, configured include/exclude
patterns, built-in output/dependency directories, and changed/staged file scope.
A 128 MiB snapshot limit stops the run before fixes if the selection is too large;
use `--changes` or `--staged` to narrow it. Restoration uses a temporary sibling
file and atomic rename. A failed restore leaves the current file intact, continues
restoring other paths, and reports each failed path with a non-zero exit. If replacement fails after the
pre-fix contents were written, their recovery file is retained and its path is reported.
The rollback journal is recorded before checks start: files changed or created
only by a check are kept. Changes a check makes to a fixer-owned path are replaced
by that path's pre-fix contents when rollback succeeds.


## Example configs

See the [examples/](../examples/) directory for pre-built configs:

- [`typescript-strict.yml`](../examples/typescript-strict.yml): tight thresholds for zero-slop teams
- [`monorepo-relaxed.yml`](../examples/monorepo-relaxed.yml): loose thresholds for incremental adoption
- [`python-go.yml`](../examples/python-go.yml): backend-focused with higher security weight

## Optional JVM security

`security.jvm` configures SpotBugs/find-sec-bugs and OWASP Dependency-Check for Java and Scala. Tools are disabled by default. Live execution additionally requires `aislop scan --jvm-security` or `aislop ci --jvm-security`; existing SARIF/JSON reports can be imported read-only. See [JVM analysis](jvm-analysis.md) for artifact paths, advisory cache setup, timeouts, and incremental-scan behavior.

## Use a project installation of Ruff

aislop uses its packaged Python engine by default. If your project already pins
Ruff, install that version in CI and add this to `.aislop/config.yml`:

```yaml
lint:
  ruff: project
```

Run `aislop ci` as usual. The GitHub Action reads the same file. Local
`aislop scan` and `aislop fix` also use that Ruff for linting and formatting.

For a single run, use `aislop ci --ruff project` or `aislop fix --ruff project`.
Pass `--ruff packaged` to override the project setting for one run.

Project mode looks in a trusted, untracked `.venv` or `venv` in the Git
project, then on `PATH`. A Python scan that requires project Ruff fails if
it is missing. The packaged engine lists unsupported rules under
`ruff/unsupported-rules` with zero score impact.
