import path from "node:path";
import {
	filterEnumeratedProjectFiles,
	filterProjectFiles,
	listProjectFiles,
} from "./source-file-selection.js";

export interface ScopeAudit {
	selected: Record<string, number>;
	unsupported: Record<string, number>;
	excluded: Record<string, number>;
	generated: Record<string, number>;
	incomplete: boolean;
}

export interface Coverage {
	readonly scope?: ScopeAudit;
	readonly dominantUnsupported: string | null;
	readonly scoreable: boolean;
	readonly failedEngines?: string[];
	readonly supportedFiles: number;
	readonly unsupportedFiles: number;
}

interface CoverageSelection {
	readonly excludePatterns: string[];
	readonly includePatterns: string[];
	readonly projectFiles?: string[];
}

export const UNSUPPORTED_CODE_EXTENSIONS: Readonly<Record<string, string>> = {
	".swift": "Swift",
	".kt": "Kotlin",
	".kts": "Kotlin",
	".m": "Objective-C",
	".mm": "Objective-C",
	".dart": "Dart",
	".ex": "Elixir",
	".exs": "Elixir",
	".erl": "Erlang",
	".hs": "Haskell",
	".clj": "Clojure",
	".cljs": "Clojure",
	".lua": "Lua",
	".jl": "Julia",
	".zig": "Zig",
	".nim": "Nim",
	".ml": "OCaml",
	".fs": "F#",
	".sol": "Solidity",
	".groovy": "Groovy",
};

export const listUnsupportedCoverageFiles = (
	rootDirectory: string,
	selection: CoverageSelection,
): string[] => {
	const allFiles = selection.projectFiles ?? listProjectFiles(rootDirectory);
	const selectFiles = selection.projectFiles ? filterEnumeratedProjectFiles : filterProjectFiles;
	return selectFiles(
		rootDirectory,
		allFiles,
		Object.keys(UNSUPPORTED_CODE_EXTENSIONS),
		selection.excludePatterns,
		selection.includePatterns,
	).filter((file) => UNSUPPORTED_CODE_EXTENSIONS[path.extname(file).toLowerCase()] !== undefined);
};

export const analyzeCoverage = (rootDirectory: string, selection: CoverageSelection): Coverage => {
	const allFiles = selection.projectFiles ?? listProjectFiles(rootDirectory);
	const selectFiles = selection.projectFiles ? filterEnumeratedProjectFiles : filterProjectFiles;
	const supportedFiles = selectFiles(
		rootDirectory,
		allFiles,
		[],
		selection.excludePatterns,
		selection.includePatterns,
	).length;
	const counts = new Map<string, number>();
	const unsupportedList = listUnsupportedCoverageFiles(rootDirectory, selection);
	for (const file of unsupportedList) {
		const language = UNSUPPORTED_CODE_EXTENSIONS[path.extname(file).toLowerCase()];
		if (!language) continue;
		counts.set(language, (counts.get(language) ?? 0) + 1);
	}
	const unsupportedFiles = unsupportedList.length;

	let dominantUnsupported: string | null = null;
	let largestCount = 0;
	for (const [language, count] of counts) {
		if (count <= largestCount) continue;
		largestCount = count;
		dominantUnsupported = language;
	}

	const scoreable = !(
		supportedFiles === 0 ||
		(unsupportedFiles >= 10 && unsupportedFiles > supportedFiles * 3)
	);
	return { supportedFiles, unsupportedFiles, dominantUnsupported, scoreable };
};
