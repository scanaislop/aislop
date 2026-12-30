import { explainScopeCommand } from "./commands/explain-scope.js";
import { scanCommand } from "./commands/scan.js";
import { loadConfig } from "./config/index.js";
import type { RuffMode } from "./config/schema.js";
import { flushTelemetry } from "./telemetry/index.js";

export interface ScanFlags {
	ruff?: RuffMode;
	changes?: boolean;
	staged?: boolean;
	base?: string;
	verbose?: boolean;
	json?: boolean;
	sarif?: boolean;
	format?: string;
	share?: boolean;
	jvmSecurity?: boolean;
	exclude?: string[];
	include?: string[];
	explainScope?: boolean;
	ignore?: string[];
}

export const commaSeparatedParser = (value: string, previous: string[] = []): string[] => {
	const parts = value
		.split(",")
		.map((v) => v.trim())
		.filter(Boolean);
	return [...previous, ...parts];
};

const wantsSarif = (flags: ScanFlags): boolean => Boolean(flags.sarif) || flags.format === "sarif";

const wantsJson = (flags: ScanFlags): boolean => Boolean(flags.json) || flags.format === "json";

export const loadRunConfig = (
	directory: string,
	flags: Pick<ScanFlags, "ruff" | "exclude" | "include">,
) => {
	const config = loadConfig(directory);
	return {
		...config,
		lint: flags.ruff ? { ...config.lint, ruff: flags.ruff } : config.lint,
		exclude: [...config.exclude, ...(flags.exclude ?? [])],
		include: [...config.include, ...(flags.include ?? [])],
	};
};

export const runScan = async (directory: string, flags: ScanFlags): Promise<void> => {
	const config = loadRunConfig(directory, flags);
	const ignoredRules: Record<string, "off"> = {};
	for (const rule of flags.ignore ?? []) ignoredRules[rule] = "off";
	const finalConfig = {
		...config,
		rules: { ...config.rules, ...ignoredRules },
		overrides: config.overrides.map((override) => ({
			...override,
			rules: { ...override.rules, ...ignoredRules },
		})),
	};
	if (flags.explainScope) {
		const exitCode = explainScopeCommand(directory, finalConfig, {
			changes: Boolean(flags.changes),
			staged: Boolean(flags.staged),
			base: flags.base,
			verbose: Boolean(flags.verbose),
			json: wantsJson(flags),
			sarif: wantsSarif(flags),
			exclude: flags.exclude,
			include: flags.include,
		});
		if (exitCode !== 0) process.exitCode = exitCode;
		return;
	}
	const sarif = wantsSarif(flags);
	const { exitCode } = await scanCommand(directory, finalConfig, {
		changes: Boolean(flags.changes),
		staged: Boolean(flags.staged),
		base: flags.base,
		verbose: Boolean(flags.verbose),
		json: !sarif && wantsJson(flags),
		sarif,
		share: Boolean(flags.share),
		jvmSecurity: Boolean(flags.jvmSecurity),
		exclude: flags.exclude,
		include: flags.include,
	});
	if (exitCode !== 0) {
		await flushTelemetry();
		process.exitCode = exitCode;
	}
};

export const noFlagsPassed = (flags: ScanFlags): boolean =>
	!flags.ruff &&
	!flags.changes &&
	!flags.staged &&
	!flags.verbose &&
	!flags.json &&
	!flags.sarif &&
	!flags.jvmSecurity &&
	!flags.format &&
	!(flags.exclude && flags.exclude.length > 0) &&
	!(flags.include && flags.include.length > 0) &&
	!(flags.ignore && flags.ignore.length > 0) &&
	!flags.explainScope;
