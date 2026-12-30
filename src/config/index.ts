import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CONFIG } from "./defaults.js";
import { loadConfigChain } from "./extends.js";
import { type AislopConfig, InvalidConfigError, parseConfig } from "./schema.js";

export const CONFIG_DIR = ".aislop";
export const CONFIG_FILE = "config.yml";
export const RULES_FILE = "rules.yml";

// Both the .yml and .yaml spellings are read; the .yml file wins when both exist.
export const resolveConfigFile = (configDir: string, fileName: string): string => {
	const preferred = path.join(configDir, fileName);
	if (fs.existsSync(preferred)) return preferred;
	const alternate = path.join(configDir, fileName.replace(/\.yml$/, ".yaml"));
	return fs.existsSync(alternate) ? alternate : preferred;
};

export const findConfigDir = (startDir: string, stopAt?: string): string | null => {
	let current = path.resolve(startDir);
	const boundary = stopAt ? path.resolve(stopAt) : null;
	while (true) {
		const candidate = path.join(current, CONFIG_DIR);
		if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
			return candidate;
		}
		if (boundary && current === boundary) break;
		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}
	return null;
};

// Commands load the config more than once per run, so each problem is printed only once.
const reportedIssues = new Set<string>();

const reportInvalidValue = (configPath: string, issue: string): void => {
	const message = `  ⚠ Ignoring invalid value in ${configPath}: ${issue}\n`;
	if (reportedIssues.has(message)) return;
	reportedIssues.add(message);
	process.stderr.write(message);
};

export const loadConfig = (directory: string): AislopConfig => {
	const configDir = findConfigDir(directory);
	if (!configDir) return DEFAULT_CONFIG;

	const configPath = resolveConfigFile(configDir, CONFIG_FILE);
	if (!fs.existsSync(configPath)) return DEFAULT_CONFIG;

	try {
		const merged = loadConfigChain(configPath);
		return parseConfig(merged, (issue) => reportInvalidValue(configPath, issue));
	} catch (error) {
		if (error instanceof InvalidConfigError) throw error;
		const msg = error instanceof Error ? error.message : String(error);
		process.stderr.write(
			`  ⚠ Failed to parse ${configPath}: ${msg}\n  ⚠ Using default configuration.\n`,
		);
		// The file may contain an opt-out that could not be read, so keep telemetry off.
		return { ...DEFAULT_CONFIG, telemetry: { enabled: false } };
	}
};

export type { AislopConfig } from "./schema.js";
