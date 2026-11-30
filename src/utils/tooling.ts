import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import javaSecurityTools from "../../scripts/java-security-tools.json";
import coreJavaTools from "../../scripts/java-tools.json";
import type { RuffMode } from "../config/schema.js";
import { isToolInstalled } from "./subprocess.js";

const THIS_FILE = fileURLToPath(import.meta.url);
const javaTools = { ...coreJavaTools, ...javaSecurityTools };
const _esmRequire = createRequire(import.meta.url);

export const resolvePackageRoot = (startFile: string): string => {
	let current = path.dirname(startFile);
	while (true) {
		const packageJsonPath = path.join(current, "package.json");
		if (fs.existsSync(packageJsonPath)) {
			try {
				const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8")) as {
					name?: string;
				};
				if (packageJson.name === "aislop" || packageJson.name === "@scanaislop/aislop") {
					return current;
				}
			} catch {
				// Ignore unreadable package.json files and keep walking up.
			}
		}

		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}

	return path.resolve(path.dirname(startFile), "..", "..");
};

const PACKAGE_ROOT = resolvePackageRoot(THIS_FILE);
const TOOLS_BIN_DIR = path.join(PACKAGE_ROOT, "tools", "bin");
const TOOLS_ANALYZERS_DIR = path.join(PACKAGE_ROOT, "tools", "analyzers");
const TOOLS_JB_DIR = path.join(PACKAGE_ROOT, "tools", "jb");

const BUNDLED_TOOL_NAMES = new Set(["ruff", "golangci-lint"]);

const withExecutableExtension = (toolName: string): string =>
	process.platform === "win32" ? `${toolName}.exe` : toolName;

const pythonEnginePath = path.join(
	PACKAGE_ROOT,
	"tools",
	"python",
	`${process.platform}-${process.arch}`,
	withExecutableExtension("aislop-python"),
);

const getBundledToolPath = (toolName: string): string | null => {
	if (!BUNDLED_TOOL_NAMES.has(toolName)) return null;
	if (toolName === "ruff" && isExecutableFile(pythonEnginePath)) return pythonEnginePath;
	const candidate = path.join(TOOLS_BIN_DIR, withExecutableExtension(toolName));
	return fs.existsSync(candidate) ? candidate : null;
};

// A real executable, not just any entry that exists: a directory or a stale
// non-executable file named like the tool would pass existsSync but fail at spawn,
// silently shadowing the bundled tool. On Windows the .exe extension (the only name
// we look for) implies executability and ACL checks are not reliably observable via
// fs; on POSIX we require an execute bit.
const isExecutableFile = (candidate: string): boolean => {
	let stats: fs.Stats;
	try {
		stats = fs.statSync(candidate);
	} catch {
		return false;
	}
	if (!stats.isFile()) return false;
	if (process.platform === "win32") return true;
	return (stats.mode & 0o111) !== 0;
};

// Synchronous PATH lookup for a bundled tool's system install. We check for the
// platform executable name in each PATH entry rather than shelling out to
// `which` so resolution stays synchronous. On Windows, direct execution needs
// an .exe; bundled Java tools use the JVM instead of batch launchers.
const findToolOnPath = (toolName: string): string | null => {
	const executable = withExecutableExtension(toolName);
	const pathValue = process.env.PATH ?? "";
	for (const directory of pathValue.split(path.delimiter)) {
		if (!directory) continue;
		const candidate = path.join(directory, executable);
		if (isExecutableFile(candidate)) return candidate;
	}
	return null;
};

const PROJECT_VENV_DIRS = [".venv", "venv"];
const PROJECT_VENV_TOOL_NAMES = new Set(["ruff"]);

const isSymbolicLink = (candidate: string): boolean => {
	try {
		return fs.lstatSync(candidate).isSymbolicLink();
	} catch {
		return true;
	}
};

const runGit = (projectRoot: string, args: string[]): string | null => {
	const result = spawnSync("git", args, { cwd: projectRoot, encoding: "utf-8" });
	return !result.error && result.status === 0 ? result.stdout : null;
};

const isUntrackedVenv = (projectRoot: string, venvDir: string): boolean => {
	if (fs.existsSync(path.join(projectRoot, venvDir, ".git"))) return false;
	if (runGit(projectRoot, ["rev-parse", "--is-inside-work-tree"]) === null) return false;
	const tracked = runGit(projectRoot, ["ls-files", "--stage", "--", venvDir]);
	return tracked !== null && tracked.trim() === "";
};

const isTrustedVenvTool = (projectRoot: string, segments: string[]): boolean => {
	for (let depth = 1; depth <= segments.length; depth += 1) {
		if (isSymbolicLink(path.join(projectRoot, ...segments.slice(0, depth)))) return false;
	}
	return isUntrackedVenv(projectRoot, segments[0]);
};

const findProjectVenvTool = (toolName: string, projectRoot: string): string | null => {
	if (!PROJECT_VENV_TOOL_NAMES.has(toolName)) return null;
	for (const venvDir of PROJECT_VENV_DIRS) {
		const segments =
			process.platform === "win32"
				? [venvDir, "Scripts", withExecutableExtension(toolName)]
				: [venvDir, "bin", toolName];
		const candidate = path.join(projectRoot, ...segments);
		if (isExecutableFile(candidate) && isTrustedVenvTool(projectRoot, segments)) return candidate;
	}
	return null;
};

const findExternalTool = (toolName: string, projectRoot?: string): string | null =>
	(projectRoot ? findProjectVenvTool(toolName, projectRoot) : null) ?? findToolOnPath(toolName);

export const missingRuffMessage = (mode: RuffMode): string =>
	mode === "project"
		? "Project mode requires Ruff in a trusted project virtual environment or on PATH."
		: "Packaged mode requires the Python engine shipped with the aislop release for your platform.";

const findSelectedRuff = (mode: RuffMode, projectRoot?: string): string | null => {
	if (mode === "project") return findExternalTool("ruff", projectRoot);
	return isExecutableFile(pythonEnginePath) ? pythonEnginePath : null;
};

interface ResolveToolOptions {
	ruff?: RuffMode;
	projectRoot?: string;
}

export const resolveToolBinary = (toolName: string, options: ResolveToolOptions = {}): string => {
	// Non-bundled tools (roslynator, jb) have no vendored-vs-system conflict:
	// return the bare name so the OS PATH+PATHEXT lookup resolves them at spawn.
	if (!BUNDLED_TOOL_NAMES.has(toolName)) return toolName;
	if (toolName === "ruff") {
		if (options.ruff) {
			const selected = findSelectedRuff(options.ruff, options.projectRoot);
			if (!selected) throw new Error(missingRuffMessage(options.ruff));
			return selected;
		}
		if (isExecutableFile(pythonEnginePath)) return pythonEnginePath;
	}
	return (
		findExternalTool(toolName, options.projectRoot) ?? getBundledToolPath(toolName) ?? toolName
	);
};

const isBundledTool = (toolName: string): boolean => getBundledToolPath(toolName) !== null;

export const isToolAvailable = async (
	toolName: string,
	projectRoot?: string,
	ruff?: RuffMode,
): Promise<boolean> => {
	if (toolName === "scalafmt" && resolveScalafmtInvocation().command === "java")
		return isToolInstalled("java");
	if (
		Object.hasOwn(javaTools, toolName) &&
		resolveJavaToolInvocation(toolName as JavaToolName).command === "java"
	) {
		return isToolInstalled("java");
	}
	if (toolName === "ruff" && ruff) {
		return findSelectedRuff(ruff, projectRoot) !== null;
	}
	if (isBundledTool(toolName)) return true;
	if (projectRoot && findProjectVenvTool(toolName, projectRoot)) return true;
	return isToolInstalled(toolName);
};

type JavaToolName = keyof typeof javaTools;

export const resolveScalafmtInvocation = (): { command: string; args: string[] } => {
	const classpath = process.env.AISLOP_SCALAFMT_CLASSPATH;
	return classpath
		? { command: "java", args: ["-cp", classpath, "org.scalafmt.cli.Cli"] }
		: { command: "scalafmt", args: [] };
};

export const resolveFindSecBugsPlugin = (): string | null => {
	const tool = javaTools.findsecbugs;
	const file = path.join(PACKAGE_ROOT, "tools", "java", `findsecbugs-${tool.version}`, tool.entry);
	return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
};

export const resolveJavaToolInvocation = (
	toolName: JavaToolName,
): { command: string; args: string[] } => {
	const system = findToolOnPath(toolName);
	if (system) return { command: system, args: [] };
	const tool = javaTools[toolName];
	const directory = path.join(PACKAGE_ROOT, "tools", "java", `${toolName}-${tool.version}`);
	const entry = path.join(directory, tool.entry);
	if (!fs.statSync(entry, { throwIfNoEntry: false })?.isFile()) {
		return { command: toolName, args: [] };
	}
	const args = tool.mainClass
		? ["-cp", path.join(path.dirname(entry), "*"), tool.mainClass]
		: ["-jar", entry];
	return { command: "java", args };
};

// Absolute paths to the bundled C# analyzer assemblies (provisioned by scripts/postinstall-tools.mjs).
// Empty when the analyzers were never bundled, so the lint engine then invokes
// roslynator without the --analyzer-assemblies flag.
export const resolveBundledAnalyzerAssemblies = (): string[] => {
	try {
		return fs
			.readdirSync(TOOLS_ANALYZERS_DIR)
			.filter((name) => name.toLowerCase().endsWith(".dll"))
			.map((name) => path.join(TOOLS_ANALYZERS_DIR, name));
	} catch {
		return [];
	}
};

// Absolute path to the bundled aislop ReSharper settings (currently the
// InconsistentNaming suppression), or null when not present so the runner omits
// the --settings flag.
export const resolveBundledJbSettings = (): string | null => {
	const candidate = path.join(TOOLS_JB_DIR, "aislop.DotSettings");
	return fs.existsSync(candidate) ? candidate : null;
};
