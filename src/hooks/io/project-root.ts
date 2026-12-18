import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONFIG_DIR, CONFIG_FILE, RULES_FILE, resolveConfigFile } from "../../config/index.js";

// Files that mark a directory's .aislop/ as project state. A bare .aislop/ holding only a
// stray session.jsonl or hook.lock (left behind by older hooks) does not make a project root.
const PROJECT_MARKERS = [CONFIG_FILE, RULES_FILE, "baseline.json"];

const findGitRoot = (startDir: string): string | null => {
	let current = path.resolve(startDir);
	while (true) {
		if (fs.existsSync(path.join(current, ".git"))) return current;
		const parent = path.dirname(current);
		if (parent === current) return null;
		current = parent;
	}
};

const hasProjectConfig = (dir: string): boolean =>
	PROJECT_MARKERS.some((name) =>
		fs.existsSync(resolveConfigFile(path.join(dir, CONFIG_DIR), name)),
	);

// path.relative compares case-insensitively on Windows, unlike ===.
const isSamePath = (a: string, b: string): boolean => path.relative(a, b) === "";

// True when `dir` is the home directory or one of its ancestors.
const containsHome = (dir: string, home: string): boolean => {
	const relative = path.relative(dir, home);
	return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/**
 * Hook state (lock, baseline, session files) belongs at the project root, not the agent's
 * current shell directory: the nearest directory inside the git repository whose .aislop/
 * holds project config or a baseline, else the git top-level, else `cwd`. The home
 * directory is never a project root, since aislop keeps per-user state in ~/.aislop/.
 * Returns null when there is no project: a root that is the home directory, one of its
 * ancestors or a filesystem root would make the hook enumerate every file under it.
 */
export const resolveHookRoot = (cwd: string): string | null => {
	const start = path.resolve(cwd);
	const gitRoot = findGitRoot(start);
	// Keep the agent's path spelling for scoped scans, but check physical roots before accepting config.
	try {
		const home = fs.realpathSync.native(os.homedir());
		const unsafe = (dir: string): boolean => {
			const physical = fs.realpathSync.native(dir);
			return containsHome(physical, home) || path.dirname(physical) === physical;
		};
		let current = start;
		while (!unsafe(current)) {
			if (hasProjectConfig(current)) return current;
			if (gitRoot && isSamePath(current, gitRoot)) break;
			current = path.dirname(current);
		}
		const root = gitRoot ?? start;
		return unsafe(root) ? null : root;
	} catch {
		// An unresolved directory cannot be proven safe to scan.
		return null;
	}
};

// Agents may report edited paths relative to their own shell directory, not the project root.
export const resolveAgentPaths = (agentCwd: string, files: string[]): string[] =>
	files.map((file) => path.resolve(agentCwd, file));
