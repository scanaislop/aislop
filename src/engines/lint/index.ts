import { findCompileCommandsDir } from "../cpp-targets.js";
import { findMissingTools, type ToolRequirement, withMissingTools } from "../missing-tools.js";
import type { Diagnostic, Engine, EngineContext, EngineResult } from "../types.js";
import { runClangTidy } from "./clang-tidy.js";
import { resolveCppLintConfig, runCppcheck } from "./cppcheck.js";
import { runDotnetLint } from "./dotnet.js";
import { runExpoDoctor } from "./expo-doctor.js";
import { runGenericLinter } from "./generic.js";
import { runGolangciLint } from "./golangci.js";
import { findProjectCheckstyleConfig, runCheckstyle, runPmd } from "./java.js";
import { resolveCsharpLintConfig, runJbLint } from "./jb.js";
import { runOxlint } from "./oxlint.js";
import { runRuffLint } from "./ruff.js";
import { runTypecheck } from "./typecheck.js";

const csharpProjectLint = (context: EngineContext) => {
	const csharp = resolveCsharpLintConfig(context);
	return csharp.projectEvaluation ? csharp : null;
};

const LINT_TOOL_REQUIREMENTS: readonly ToolRequirement[] = [
	{ language: "python", tool: "ruff" },
	{ language: "go", tool: "golangci-lint" },
	{ language: "rust", tool: "cargo" },
	{ language: "rust", tool: "clippy-driver", label: "clippy" },
	{ language: "ruby", tool: "rubocop" },
	{ language: "java", tool: "pmd" },
	{
		language: "java",
		tool: "checkstyle",
		applies: (context) => findProjectCheckstyleConfig(context.rootDirectory) !== null,
	},
	{
		language: "cpp",
		tool: "cppcheck",
		applies: (context) => resolveCppLintConfig(context).cppcheck,
	},
	{
		language: "cpp",
		tool: "clang-tidy",
		applies: (context) =>
			resolveCppLintConfig(context).clangTidy && findCompileCommandsDir(context) !== null,
	},
	{ language: "cpp", tool: "jb", applies: (context) => resolveCppLintConfig(context).jb },
	{
		language: "csharp",
		tool: "roslynator",
		applies: (context) => csharpProjectLint(context)?.roslynator === true,
	},
	{
		language: "csharp",
		tool: "jb",
		applies: (context) => csharpProjectLint(context)?.jb === true,
	},
];

// jb reports a Roslyn finding as "jb/<id>" and roslynator as "dotnet/<id>"; when
// a project both references one of aislop's bundled analyzers AND jb runs it, the
// same finding appears twice at the same site. De-dup by (file, line, bare id),
// keeping the first pass's copy.

const bareRuleId = (rule: string): string => {
	const slash = rule.indexOf("/");
	return slash === -1 ? rule : rule.slice(slash + 1);
};

// CamelCase -> kebab: "BugproneNarrowingConversions" -> "bugprone-narrowing-conversions"
const camelToKebab = (s: string): string =>
	s
		.replace(/([a-z0-9])([A-Z])/g, "$1-$2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
		.toLowerCase();

// Canonical id for cpp dedup: jb "CppClangTidyX" and clang-tidy "cat-check" collapse to the
// same key; everything else falls back to bareRuleId.
export const canonicalCppRuleId = (rule: string): string => {
	const bare = bareRuleId(rule);
	const m = /^CppClangTidy(.+)$/.exec(bare);
	return m ? camelToKebab(m[1]) : bare;
};

// Collapse duplicate findings by (file, line, canonicalized rule id). Path
// separators are normalized so Windows backslashes and Unix forward-slashes do
// not produce separate keys for the same logical file.
const dedupeDiagnostics = (
	diagnostics: Diagnostic[],
	canonicalize: (rule: string) => string,
): Diagnostic[] => {
	const seen = new Set<string>();
	const result: Diagnostic[] = [];
	for (const diagnostic of diagnostics) {
		const normalizedPath = diagnostic.filePath.replace(/\\/g, "/");
		const key = `${normalizedPath}::${diagnostic.line}::${canonicalize(diagnostic.rule)}`;
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(diagnostic);
	}
	return result;
};

/** Exported for unit tests. cppcheck and clang-tidy frequently report the same
 *  underlying defect at the same site; jb CppClangTidy* inspections normalize
 *  to the same key as aislop clang-tidy findings. */
export const dedupeCppDiagnostics = (diagnostics: Diagnostic[]): Diagnostic[] =>
	dedupeDiagnostics(diagnostics, canonicalCppRuleId);

/** Exported for unit tests. */
export const dedupeCsharpDiagnostics = (diagnostics: Diagnostic[]): Diagnostic[] =>
	dedupeDiagnostics(diagnostics, bareRuleId);

export const lintEngine: Engine = {
	name: "lint",

	async run(context: EngineContext): Promise<EngineResult> {
		const diagnostics: Diagnostic[] = [];
		const { languages, installedTools } = context;

		const promises: Promise<Diagnostic[]>[] = [];

		if (languages.includes("typescript") || languages.includes("javascript")) {
			promises.push(runOxlint(context));
			if (context.config.lint.typecheck) {
				promises.push(runTypecheck(context));
			}
		}

		if (context.frameworks.includes("expo") && context.config.lint.expoDoctor) {
			// Expo Doctor may evaluate project config, so only run it when explicitly enabled.
			promises.push(runExpoDoctor(context));
		}

		if (languages.includes("python") && installedTools.ruff) {
			promises.push(runRuffLint(context));
		}

		if (languages.includes("go") && installedTools["golangci-lint"]) {
			promises.push(runGolangciLint(context));
		}

		if (languages.includes("rust") && installedTools.cargo && installedTools["clippy-driver"]) {
			promises.push(runGenericLinter(context, "rust"));
		}

		if (languages.includes("ruby") && installedTools.rubocop) {
			promises.push(runGenericLinter(context, "ruby"));
		}

		if (languages.includes("java") && installedTools.pmd) {
			promises.push(runPmd(context));
		}

		if (
			languages.includes("java") &&
			installedTools.checkstyle &&
			findProjectCheckstyleConfig(context.rootDirectory) !== null
		) {
			promises.push(runCheckstyle(context));
		}

		const cpp = resolveCppLintConfig(context);
		const csharp = resolveCsharpLintConfig(context);
		const wantJbCsharp =
			languages.includes("csharp") && csharp.projectEvaluation && csharp.jb && installedTools.jb;
		const wantJbCpp = languages.includes("cpp") && cpp.jb && installedTools.jb;
		const jbPromise: Promise<Diagnostic[]> =
			wantJbCsharp || wantJbCpp
				? runJbLint(context, { includeCsharp: wantJbCsharp, includeCpp: wantJbCpp })
				: Promise.resolve([]);

		if (languages.includes("cpp")) {
			const cppPasses: Promise<Diagnostic[]>[] = [];
			if (cpp.cppcheck && installedTools.cppcheck) cppPasses.push(runCppcheck(context));
			if (cpp.clangTidy && installedTools["clang-tidy"]) cppPasses.push(runClangTidy(context));
			if (wantJbCpp)
				cppPasses.push(jbPromise.then((d) => d.filter((x) => x.category === "C++ Lint")));
			if (cppPasses.length > 0)
				promises.push(Promise.all(cppPasses).then((p) => dedupeCppDiagnostics(p.flat())));
		}

		if (languages.includes("csharp")) {
			const csharpPasses: Promise<Diagnostic[]>[] = [];
			if (csharp.projectEvaluation && csharp.roslynator && installedTools.roslynator) {
				csharpPasses.push(runDotnetLint(context));
			}
			if (wantJbCsharp)
				csharpPasses.push(jbPromise.then((d) => d.filter((x) => x.category === "C# Lint")));
			if (csharpPasses.length > 0)
				promises.push(Promise.all(csharpPasses).then((p) => dedupeCsharpDiagnostics(p.flat())));
		}

		// No linter matched the detected languages/installed tools. Report this as
		// skipped (mirroring `doctor`) rather than returning an empty result, which the
		// scan summary would otherwise launder into a misleading "done (0 issues)".
		const missingTools = findMissingTools(context, LINT_TOOL_REQUIREMENTS);
		if (promises.length === 0) {
			return withMissingTools(
				{
					engine: "lint",
					diagnostics,
					elapsed: 0,
					skipped: true,
					skipReason: "no linter for the detected languages",
				},
				missingTools,
			);
		}

		const results = await Promise.allSettled(promises);
		const failures: string[] = [];
		for (const result of results) {
			if (result.status === "fulfilled") {
				diagnostics.push(...result.value);
			} else {
				failures.push(result.reason instanceof Error ? result.reason.message : "linter failed");
			}
		}

		return withMissingTools(
			{
				engine: "lint",
				diagnostics,
				elapsed: 0,
				skipped: results.every((result) => result.status === "rejected"),
				...(failures.length ? { failed: true, skipReason: failures.join(", ") } : {}),
			},
			missingTools,
		);
	},
};
