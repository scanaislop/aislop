import { detectInvocation } from "../../ui/invocation.js";
import { runSubprocess } from "../../utils/subprocess.js";
import type { Diagnostic } from "../types.js";
import { isRecord, readRecordArray, readString } from "./audit-value.js";

export { parseDotnetAudit, runDotnetAudit } from "./audit-dotnet.js";

const withFixHint = (rest: string): string => {
	const invocation = detectInvocation();
	const suffix = rest ? ` — ${rest}` : "";
	return `Run \`${invocation} fix -f\` to apply this fix${suffix}`;
};

const dependencyDiagnostic = (filePath: string, message: string, help: string): Diagnostic => ({
	filePath,
	engine: "security",
	rule: "security/vulnerable-dependency",
	severity: "error",
	message,
	help,
	line: 0,
	column: 0,
	category: "Security",
	fixable: false,
});

export const runPipAudit = async (rootDir: string, timeout: number): Promise<Diagnostic[]> => {
	try {
		const result = await runSubprocess("pip-audit", ["--format=json"], {
			cwd: rootDir,
			timeout,
		});
		if (!result.stdout) return [];
		const parsed: unknown = JSON.parse(result.stdout);
		if (!isRecord(parsed)) return [];
		return readRecordArray(parsed, "dependencies")
			.filter((dependency) => readRecordArray(dependency, "vulns").length > 0)
			.flatMap((dependency): Diagnostic[] => {
				const name = readString(dependency, "name");
				if (!name) return [];
				return [
					dependencyDiagnostic(
						"requirements.txt",
						`Vulnerable Python dependency: ${name}`,
						withFixHint(`Upgrade ${name} to fix known vulnerabilities`),
					),
				];
			});
	} catch {
		return [];
	}
};

const parseJsonStream = (output: string): Record<string, unknown>[] =>
	output.split(/^(?=\{)/m).flatMap((chunk) => {
		try {
			const parsed: unknown = JSON.parse(chunk);
			return isRecord(parsed) ? [parsed] : [];
		} catch {
			return [];
		}
	});

const goUpgradeAdvice = (module: string, fixedVersion: string | undefined): string => {
	if (!fixedVersion) return "No fixed version is available yet.";
	const target = module === "stdlib" ? "Go" : module;
	return `Upgrade ${target} to ${fixedVersion} or later.`;
};

// Each advisory is described by an "osv" message. "finding" messages then say how far the
// project reaches it; only a trace that starts at a function means vulnerable code is called.
const parseGovulncheckOutput = (output: string): Diagnostic[] => {
	const messages = parseJsonStream(output);
	const summaries = new Map<string, string>();
	for (const { osv } of messages) {
		if (!isRecord(osv)) continue;
		const id = readString(osv, "id");
		const summary = readString(osv, "summary");
		if (id && summary) summaries.set(id, summary);
	}

	const diagnostics = new Map<string, Diagnostic>();
	for (const { finding } of messages) {
		if (!isRecord(finding)) continue;
		const id = readString(finding, "osv");
		const [vulnerable] = readRecordArray(finding, "trace");
		if (!id || !vulnerable || !readString(vulnerable, "function")) continue;
		const advice = goUpgradeAdvice(
			readString(vulnerable, "module") ?? "the module",
			readString(finding, "fixed_version"),
		);
		const summary = summaries.get(id);
		diagnostics.set(
			id,
			dependencyDiagnostic(
				"go.mod",
				`Go vulnerability: ${id}`,
				summary ? `${summary}. ${advice}` : advice,
			),
		);
	}
	return [...diagnostics.values()];
};

export const runGovulncheck = async (rootDir: string, timeout: number): Promise<Diagnostic[]> => {
	try {
		const result = await runSubprocess("govulncheck", ["-json", "./..."], {
			cwd: rootDir,
			timeout,
		});
		if (!result.stdout) return [];
		return parseGovulncheckOutput(result.stdout);
	} catch {
		return [];
	}
};

export const runCargoAudit = async (rootDir: string, timeout: number): Promise<Diagnostic[]> => {
	try {
		const result = await runSubprocess("cargo", ["audit", "--json"], {
			cwd: rootDir,
			timeout,
		});
		if (!result.stdout) return [];
		const parsed: unknown = JSON.parse(result.stdout);
		if (!isRecord(parsed) || !isRecord(parsed.vulnerabilities)) return [];
		return readRecordArray(parsed.vulnerabilities, "list").flatMap(
			(vulnerability): Diagnostic[] => {
				const advisory = vulnerability.advisory;
				if (!isRecord(advisory)) return [];
				const id = readString(advisory, "id");
				if (!id) return [];
				return [
					dependencyDiagnostic(
						"Cargo.toml",
						`Rust vulnerability: ${id}`,
						withFixHint(readString(advisory, "title") ?? ""),
					),
				];
			},
		);
	} catch {
		return [];
	}
};
