import { collectMissingTools } from "../engines/missing-tools.js";
import type { Diagnostic, EngineResult } from "../engines/types.js";
import { summarizeFindingAssessments } from "../output/finding-assessment.js";
import { renderDiagnostics } from "../output/terminal.js";
import { renderHeader } from "../ui/header.js";
import { detectInvocation } from "../ui/invocation.js";
import { renderShareBlock, renderShareHint, type ShareInput } from "../ui/share.js";
import {
	type BreakdownSummary,
	type NextStep,
	renderCleanRun,
	renderMissingTools,
	renderStarCta,
	renderSummary,
} from "../ui/summary.js";
import { createSymbols } from "../ui/symbols.js";
import { createTheme } from "../ui/theme.js";
import { APP_VERSION } from "../version.js";
import { renderBaselineSummary, type ScanBaselineSummary } from "./scan-baseline.js";

const BREAKDOWN_TOP_N = 10;

const computeBreakdown = (diagnostics: Diagnostic[]): BreakdownSummary => {
	const byRule = new Map<
		string,
		{ rule: string; errors: number; warnings: number; info: number; fixable: number }
	>();
	for (const d of diagnostics) {
		const row = byRule.get(d.rule) ?? {
			rule: d.rule,
			errors: 0,
			warnings: 0,
			info: 0,
			fixable: 0,
		};
		if (d.severity === "error") row.errors++;
		else if (d.severity === "warning") row.warnings++;
		else row.info++;
		if (d.fixable) row.fixable++;
		byRule.set(d.rule, row);
	}
	const sorted = [...byRule.values()].sort((a, b) => {
		const aTotal = a.errors + a.warnings + a.info;
		const bTotal = b.errors + b.warnings + b.info;
		if (aTotal !== bTotal) return bTotal - aTotal;
		if (a.errors !== b.errors) return b.errors - a.errors;
		return a.rule.localeCompare(b.rule);
	});
	const rows = sorted.slice(0, BREAKDOWN_TOP_N);
	const hidden = sorted.slice(BREAKDOWN_TOP_N);
	return {
		rows,
		hiddenRules: hidden.length,
		hiddenErrors: hidden.reduce((acc, r) => acc + r.errors, 0),
		hiddenWarnings: hidden.reduce((acc, r) => acc + r.warnings, 0),
	};
};

const buildScanNextSteps = (input: {
	invocation: string;
	needsReview: boolean;
	fixable: number;
	hasVulnerableDeps: boolean;
}): NextStep[] => {
	const nextSteps: NextStep[] = [];
	if (input.fixable > 0) {
		nextSteps.push(
			{
				emphasis: "primary",
				label: "Preview",
				command: `${input.invocation} fix --dry-run`,
				detail: "review changes without editing files",
			},
			{
				emphasis: "primary",
				label: "Auto-fix",
				command: `${input.invocation} fix`,
				detail: `auto-fix ${input.fixable} issue${input.fixable === 1 ? "" : "s"}`,
			},
		);
	}
	if (input.needsReview) {
		nextSteps.push(
			{
				emphasis: "muted",
				label: "Plan",
				command: `${input.invocation} agent plan`,
				detail: "check provider and Git setup",
			},
			{
				emphasis: "primary",
				label: "Agent",
				command: `${input.invocation} agent`,
				detail: "run a local worktree repair session",
			},
		);
	}
	if (input.hasVulnerableDeps) {
		nextSteps.push({
			emphasis: "primary",
			label: "Force",
			command: `${input.invocation} fix -f`,
			detail: "aggressive fixes: dependency audit, unused files, framework alignment",
		});
	}
	return nextSteps;
};

interface BuildScanRenderInput {
	projectName: string;
	language: string;
	fileCount: number;
	results: EngineResult[];
	diagnostics: Diagnostic[];
	score: { score: number; label: string };
	elapsedMs: number;
	thresholds: { good: number; ok: number };
	verbose: boolean;
	includeHeader?: boolean;
	printBrand?: boolean;
	showShareHint?: boolean;
	share?: ShareInput;
	baseline?: ScanBaselineSummary;
}

export const buildScanRender = (input: BuildScanRenderInput): string => {
	const deps = {
		theme: createTheme(),
		symbols: createSymbols({ plain: false }),
	};

	const invocation = detectInvocation();

	const header =
		input.includeHeader === false
			? ""
			: renderHeader(
					{
						version: APP_VERSION,
						command: "Scan result",
						context: [input.projectName, input.language, `${input.fileCount} files`],
						brand: input.printBrand !== false,
					},
					deps,
				);

	const errors = input.diagnostics.filter((d) => d.severity === "error").length;
	const warnings = input.diagnostics.filter((d) => d.severity === "warning").length;
	const fixable = input.diagnostics.filter((d) => d.fixable).length;
	const hasVulnerableDeps = input.diagnostics.some(
		(d) => d.rule === "security/vulnerable-dependency",
	);

	const shareNotice = input.share
		? renderShareBlock(input.share, deps)
		: input.showShareHint === true
			? renderShareHint(invocation, deps)
			: "";
	const cta = input.printBrand === false || errors + warnings > 0 ? "" : renderStarCta(deps);

	const baselineNotice = input.baseline
		? renderBaselineSummary(input.baseline, invocation, deps)
		: "";
	const missingTools = renderMissingTools(
		{ tools: collectMissingTools(input.results), invocation },
		deps,
	);

	if (input.diagnostics.length === 0 && input.score.score === 100) {
		return `${header}${renderCleanRun(
			{ score: input.score.score, label: input.score.label, elapsedMs: input.elapsedMs },
			deps,
		)}${missingTools}${baselineNotice}${shareNotice}${cta}`;
	}

	const diagBlock =
		input.diagnostics.length === 0 ? "" : renderDiagnostics(input.diagnostics, input.verbose);

	const summary = renderSummary(
		{
			score: input.score.score,
			label: input.score.label,
			errors,
			warnings,
			fixable,
			files: input.fileCount,
			engines: input.results.length,
			elapsedMs: input.elapsedMs,
			nextSteps: buildScanNextSteps({
				invocation,
				needsReview: input.diagnostics.some((d) => !d.fixable && d.severity !== "info"),
				fixable,
				hasVulnerableDeps,
			}),
			breakdown: computeBreakdown(input.diagnostics),
			findingAssessment: summarizeFindingAssessments(input.diagnostics),
			thresholds: input.thresholds,
		},
		deps,
	);

	return `${header}${diagBlock}${summary}${missingTools}${baselineNotice}${shareNotice}${cta}`;
};
