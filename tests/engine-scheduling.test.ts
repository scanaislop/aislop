import { expect, it, vi } from "vitest";
import { detectTrivialComments } from "../src/engines/ai-slop/comments.js";
import { checkComplexity } from "../src/engines/code-quality/complexity.js";
import { runEngines } from "../src/engines/orchestrator.js";
import { runDependencyAudit } from "../src/engines/security/audit.js";

vi.mock("../src/engines/security/audit.js", () => ({ runDependencyAudit: vi.fn(async () => []) }));
vi.mock("../src/engines/ai-slop/comments.js", () => ({
	detectTrivialComments: vi.fn(async () => []),
}));
vi.mock("../src/engines/code-quality/complexity.js", () => ({
	checkComplexity: vi.fn(async () => []),
}));

it("starts the dependency audit before CPU-heavy checks and preserves report order", async () => {
	const results = await runEngines(
		{
			rootDirectory: process.cwd(),
			files: [],
			languages: ["typescript"],
			frameworks: [],
			installedTools: {},
			config: {
				allowProjectLocalTools: false,
				quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
				security: { audit: true, auditTimeout: 10000 },
				lint: { typecheck: false, expoDoctor: false },
			},
		},
		{ format: false, lint: false, architecture: false },
	);
	expect(runDependencyAudit).toHaveBeenCalledBefore(checkComplexity);
	expect(runDependencyAudit).toHaveBeenCalledBefore(detectTrivialComments);
	expect(results.map((r) => r.engine)).toEqual(["code-quality", "ai-slop", "security"]);
	expect(results.every((r) => !r.failed && !r.skipped)).toBe(true);
});
