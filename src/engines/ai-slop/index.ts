import type { Diagnostic, Engine, EngineContext, EngineResult } from "../types.js";
import { detectOverAbstraction } from "./abstractions.js";
import { detectTrivialComments } from "./comments.js";
import { detectCppPatterns } from "./cpp-patterns.js";
import { detectCSharpPatterns } from "./csharp-patterns.js";
import { detectDeadPatterns } from "./dead-patterns.js";
import { detectDefensivePatterns } from "./defensive-patterns.js";
import { detectDuplicateImports } from "./duplicate-imports.js";
import { detectDuplicateRequirements } from "./duplicate-requirements.js";
import { detectSwallowedExceptions } from "./exceptions.js";
import { detectGoPatterns } from "./go-patterns.js";
import { detectHallucinatedImports } from "./hallucinated-imports.js";
import { detectHardcodedConfigLiterals } from "./hardcoded-config.js";
import { detectHiddenFallbacks } from "./hidden-fallback.js";
import { detectJavaPatterns } from "./java-patterns.js";
import { detectMetaComments } from "./meta-comment.js";
import { detectNarrativeComments } from "./narrative-comments.js";
import { detectPythonPatterns } from "./python-patterns.js";
import { detectRustPatterns } from "./rust-patterns.js";
import { detectScalaPatterns } from "./scala-patterns.js";
import { detectSilentRecovery } from "./silent-recovery.js";
import { detectUnknownDirectives } from "./suppression-directives.js";
import { detectTautologicalTests } from "./test-quality.js";
import { detectUnusedCss } from "./unused-css.js";
import { detectUnusedImports } from "./unused-imports.js";

const DETECTORS: ((context: EngineContext) => Diagnostic[] | Promise<Diagnostic[]>)[] = [
	detectTrivialComments,
	detectSwallowedExceptions,
	detectDefensivePatterns,
	detectOverAbstraction,
	detectDeadPatterns,
	detectUnusedImports,
	detectNarrativeComments,
	detectDuplicateImports,
	detectDuplicateRequirements,
	detectHardcodedConfigLiterals,
	detectHiddenFallbacks,
	detectPythonPatterns,
	detectGoPatterns,
	detectJavaPatterns,
	detectScalaPatterns,
	detectRustPatterns,
	detectHallucinatedImports,
	detectSilentRecovery,
	detectMetaComments,
	detectCSharpPatterns,
	detectCppPatterns,
	detectUnusedCss,
	detectTautologicalTests,
	detectUnknownDirectives,
];

export const aiSlopEngine: Engine = {
	name: "ai-slop",

	async run(context: EngineContext): Promise<EngineResult> {
		const diagnostics: Diagnostic[] = [];
		const failures: string[] = [];

		// Let the other engines launch their subprocesses before synchronous checks block the event loop.
		await Promise.resolve();
		const results = await Promise.allSettled(DETECTORS.map(async (detect) => detect(context)));
		results.forEach((result, index) => {
			if (result.status === "fulfilled") {
				diagnostics.push(...result.value);
				return;
			}
			const reason = result.reason instanceof Error ? result.reason.message : "check failed";
			failures.push(`${DETECTORS[index].name}: ${reason}`);
		});

		return {
			engine: "ai-slop",
			diagnostics,
			elapsed: 0,
			skipped: failures.length === DETECTORS.length,
			...(failures.length ? { failed: true, skipReason: failures.join(", ") } : {}),
		};
	},
};
