import {
	type AislopConfig,
	findConfigDir,
	RULES_FILE,
	resolveConfigFile,
} from "../config/index.js";
import { dedupeUnusedImports } from "../engines/import-dedupe.js";
import { requireConfiguredRuff } from "../engines/python-targets.js";
import type { EngineConfig, EngineResult } from "../engines/types.js";
import { applyRuleSeverities } from "../scoring/rule-severity.js";
import { detectSourceLanguages, discoverProject, type Language } from "../utils/discover.js";
import { readAislopIgnorePatterns } from "../utils/source-files.js";
import { applySuppressions } from "../utils/suppress.js";
import { runEnginesWithProgress } from "./scan-engine-runner.js";
import { collectScanFileScope, type ScanFileScope, type ScanScopeMode } from "./scan-file-scope.js";

export interface PreparedScan {
	resolvedDir: string;
	excludePatterns: string[];
	scanScope: ScanFileScope;
	projectInfo: Awaited<ReturnType<typeof discoverProject>>;
	dependencyAuditLanguages: Language[];
}

export const prepareScan = async (
	resolvedDir: string,
	config: AislopConfig,
	mode: ScanScopeMode,
): Promise<PreparedScan> => {
	const excludePatterns = [...config.exclude, ...readAislopIgnorePatterns(resolvedDir)];
	const scanScope = collectScanFileScope({
		excludePatterns,
		includePatterns: config.include,
		mode,
		rootDirectory: resolvedDir,
	});
	const discoveredProject = await discoverProject(resolvedDir, excludePatterns, {
		includePatterns: config.include,
		ruff: config.lint.ruff,
	});
	const projectInfo = {
		...discoveredProject,
		languages: detectSourceLanguages([...scanScope.files, ...scanScope.testFiles]),
	};
	requireConfiguredRuff(config, projectInfo);
	return {
		resolvedDir,
		excludePatterns,
		scanScope,
		projectInfo,
		dependencyAuditLanguages: discoveredProject.languages,
	};
};

export const runScanEngines = async (
	prepared: PreparedScan,
	config: AislopConfig,
	machineOutput: boolean,
	allowJvmExecution = false,
): Promise<{ results: EngineResult[]; suppressedCount: number }> => {
	const { resolvedDir, scanScope, projectInfo } = prepared;
	const configDir = findConfigDir(resolvedDir);
	const rulesPath = configDir ? resolveConfigFile(configDir, RULES_FILE) : undefined;
	const engineConfig: EngineConfig = {
		overrides: config.overrides,
		rules: config.rules,
		imports: config.imports,
		quality: config.quality,
		security: config.security,
		lint: config.lint,
		allowJvmExecution,
		architectureRulesPath: config.engines.architecture ? rulesPath : undefined,
	};

	const rawResults = await runEnginesWithProgress(
		{
			rootDirectory: resolvedDir,
			languages: projectInfo.languages,
			frameworks: projectInfo.frameworks,
			dependencyAuditFiles: scanScope.dependencyAuditFiles,
			dependencyAuditLanguages: prepared.dependencyAuditLanguages,
			dependencyAuditScope: scanScope.dependencyAuditScope,
			files: scanScope.files,
			candidateFiles: scanScope.candidateFiles,
			projectCandidateFiles: scanScope.projectCandidateFiles,
			excludePatterns: prepared.excludePatterns,
			includePatterns: config.include,
			testFiles: scanScope.testFiles,
			projectFiles: scanScope.projectFiles,
			installedTools: projectInfo.installedTools,
			config: engineConfig,
		},
		config.engines,
		machineOutput,
	);

	const severityAdjusted = rawResults.map((result) => ({
		...result,
		diagnostics: config.overrides.length
			? result.diagnostics
			: applyRuleSeverities(result.diagnostics, config.rules),
	}));
	const filtered = applySuppressions(severityAdjusted, resolvedDir);
	return { ...filtered, results: dedupeUnusedImports(filtered.results) };
};
