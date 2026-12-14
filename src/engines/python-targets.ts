import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { AislopConfig } from "../config/index.js";
import type { ProjectInfo } from "../utils/discover.js";
import { getSourceFiles } from "../utils/source-files.js";
import { chunkFilePaths, runSubprocess } from "../utils/subprocess.js";
import { missingRuffMessage, resolveToolBinary } from "../utils/tooling.js";
import type { EngineContext } from "./types.js";

const PYTHON_EXTENSIONS = new Set([".py", ".pyi"]);
const normalizeProjectPath = (filePath: string): string => filePath.split(path.sep).join("/");

export const getPythonTargets = (context: EngineContext): string[] => {
	const files = context.files ?? getSourceFiles(context);
	const targets = files
		.filter((filePath) => PYTHON_EXTENSIONS.has(path.extname(filePath).toLowerCase()))
		.map((filePath) => {
			const absolutePath = path.isAbsolute(filePath)
				? filePath
				: path.resolve(context.rootDirectory, filePath);
			return normalizeProjectPath(path.relative(context.rootDirectory, absolutePath));
		})
		.filter((filePath) => filePath.length > 0 && !filePath.startsWith(".."));

	return [...new Set(targets)];
};

export const getRuffDiagnosticPath = (rootDirectory: string, filePath: string): string => {
	const normalizedPath = stripVTControlCharacters(filePath).replace(/^a\//, "");
	const relativePath = path.isAbsolute(normalizedPath)
		? path.relative(rootDirectory, normalizedPath)
		: normalizedPath;

	return normalizeProjectPath(relativePath);
};

export const requireConfiguredRuff = (
	config: AislopConfig,
	project: Pick<ProjectInfo, "languages" | "installedTools">,
): void => {
	if (
		config.lint.ruff &&
		(config.engines.format || config.engines.lint) &&
		project.languages.includes("python") &&
		!project.installedTools.ruff
	) {
		throw new Error(missingRuffMessage(config.lint.ruff));
	}
};

export const resolveRuffBinary = (context: EngineContext): string =>
	resolveToolBinary("ruff", {
		ruff: context.config.lint.ruff,
		projectRoot:
			context.config.allowProjectLocalTools === false ? undefined : context.rootDirectory,
	});

export const runRuffFix = async (context: EngineContext, args: string[]): Promise<void> => {
	const targets = getPythonTargets(context);
	if (targets.length === 0) return;
	const binary = resolveRuffBinary(context);
	for (const batch of chunkFilePaths(targets)) {
		const result = await runSubprocess(binary, [...args, "--force-exclude", "--", ...batch], {
			cwd: context.rootDirectory,
			timeout: 60000,
		});
		if (result.exitCode !== 0) {
			throw new Error(
				result.stderr ||
					result.stdout ||
					`ruff ${args.join(" ")} exited with code ${result.exitCode}`,
			);
		}
	}
};
