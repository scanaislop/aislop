import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { baseRefExists } from "../utils/git.js";
import type { ScanOptions } from "./scan-options.js";

export const scanTargetError = (resolvedDir: string, options: ScanOptions): string | null => {
	if (!fs.existsSync(resolvedDir)) return `Path does not exist: ${resolvedDir}`;
	if (!fs.statSync(resolvedDir).isDirectory()) return `Not a directory: ${resolvedDir}`;
	if (options.strictCoverage) {
		const git = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
			cwd: resolvedDir,
			encoding: "utf8",
		});
		if (git.stdout?.trim() !== "true") return "Strict coverage requires a Git working tree.";
	}
	if (options.changes && options.base && !baseRefExists(resolvedDir, options.base)) {
		return `Could not resolve base ref "${options.base}". Make sure it exists and was fetched (e.g. \`git fetch origin ${options.base}\`).`;
	}
	return null;
};
