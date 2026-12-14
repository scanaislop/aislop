import { describe, expect, it } from "vitest";
import { buildScanRender } from "../../src/commands/scan.js";
import type { Diagnostic, EngineResult } from "../../src/engines/types.js";
import { stripAnsi as strip } from "../helpers/ansi.js";

const diag = (over: Partial<Diagnostic> = {}): Diagnostic => ({
	filePath: "src/a.ts",
	engine: "lint",
	rule: "lint/a",
	severity: "warning",
	message: "Example issue",
	line: 1,
	column: 1,
	category: "style",
	fixable: false,
	help: "",
	...over,
});

const engineResult = (over: Partial<EngineResult> = {}): EngineResult => ({
	engine: "lint",
	diagnostics: [],
	elapsed: 1000,
	skipped: false,
	...over,
});

describe("scan render", () => {
	it("includes header, summary with score, and next-steps when there are issues", () => {
		const out = strip(
			buildScanRender({
				projectName: "my-app",
				language: "typescript",
				fileCount: 142,
				results: [
					engineResult({ engine: "format", elapsed: 600 }),
					engineResult({ engine: "lint", elapsed: 1100, diagnostics: [diag(), diag()] }),
				],
				diagnostics: [diag(), diag({ fixable: true })],
				score: { score: 89, label: "Healthy" },
				elapsedMs: 2300,
				thresholds: { good: 85, ok: 65 },
				verbose: false,
				showShareHint: true,
			}),
		);
		expect(out).toContain("aislop");
		expect(out).toContain("Scan result");
		expect(out).toContain("my-app");
		expect(out).toMatch(/89 \/ 100\s+Healthy/);
		expect(out).toContain("Next steps");
		expect(out).toMatch(/Agent\s+aislop agent\s+run a local worktree repair session/);
		expect(out).toMatch(/Preview\s+aislop fix --dry-run\s+review changes without editing files/);
		expect(out).toMatch(/Plan\s+aislop agent plan\s+check provider and Git setup/);
		expect(out.indexOf("aislop fix --dry-run")).toBeLessThan(out.indexOf("aislop agent plan"));
		expect(out).toMatch(/Auto-fix\s+aislop fix\s+auto-fix 1 issue/);
		expect(out).not.toContain("aislop fix --claude");
		expect(out).toContain("Share this report: aislop scan --share");
		expect(out).not.toContain("team baseline");
	});

	it("omits the share hint when not requested", () => {
		const out = strip(
			buildScanRender({
				projectName: "my-app",
				language: "typescript",
				fileCount: 142,
				results: [engineResult({ diagnostics: [diag()] })],
				diagnostics: [diag()],
				score: { score: 89, label: "Healthy" },
				elapsedMs: 1000,
				thresholds: { good: 85, ok: 65 },
				verbose: false,
				showShareHint: false,
			}),
		);

		expect(out).not.toContain("Share this report");
		expect(out).not.toContain("fix --dry-run");
	});

	it("prints the share block instead of the hint when --share is set", () => {
		const out = strip(
			buildScanRender({
				projectName: "my-app",
				language: "typescript",
				fileCount: 142,
				results: [engineResult({ diagnostics: [diag()] })],
				diagnostics: [diag()],
				score: { score: 89, label: "Healthy" },
				elapsedMs: 1000,
				thresholds: { good: 85, ok: 65 },
				verbose: false,
				showShareHint: true,
				share: { slug: { owner: "acme", repo: "app" } },
			}),
		);

		expect(out).toContain("https://scanaislop.com/acme/app?utm_source=aislop");
		expect(out).not.toContain("Share this report");
	});

	it("renders clean-run one-liner when score is 100 and 0 issues", () => {
		const out = strip(
			buildScanRender({
				projectName: "my-app",
				language: "typescript",
				fileCount: 142,
				results: [engineResult({ engine: "format" })],
				diagnostics: [],
				score: { score: 100, label: "Excellent" },
				elapsedMs: 1400,
				thresholds: { good: 85, ok: 65 },
				verbose: false,
			}),
		);
		expect(out).toContain("Clean run");
		expect(out).not.toContain("Next steps");
		expect(out).not.toContain("→ Run aislop fix");
		expect(out).not.toContain("not installed");
	});

	it("names missing tools even on a clean run", () => {
		const out = strip(
			buildScanRender({
				projectName: "my-app",
				language: "python",
				fileCount: 12,
				results: [
					engineResult({ engine: "format", skipped: true, missingTools: ["ruff"] }),
					engineResult({ engine: "lint", missingTools: ["ruff", "golangci-lint"] }),
				],
				diagnostics: [],
				score: { score: 100, label: "Excellent" },
				elapsedMs: 1400,
				thresholds: { good: 85, ok: 65 },
				verbose: false,
			}),
		);
		expect(out).toContain("Clean run");
		expect(out).toMatch(/ruff, golangci-lint not installed/);
		expect(out).toContain("aislop doctor");
	});
});
