import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineContext } from "../src/engines/types.js";

const { runSubprocess } = vi.hoisted(() => ({ runSubprocess: vi.fn() }));

vi.mock("../src/utils/subprocess.js", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../src/utils/subprocess.js")>();
	return { ...actual, runSubprocess };
});

const { runDependencyAudit } = await import("../src/engines/security/audit.js");
const { runCargoAudit, runGovulncheck, runPipAudit } = await import(
	"../src/engines/security/audit-ecosystem.js"
);

const auditContext = (
	rootDirectory: string,
	languages: EngineContext["languages"],
	installedTools: EngineContext["installedTools"],
	dependencyAuditLanguages?: EngineContext["dependencyAuditLanguages"],
): EngineContext => ({
	rootDirectory,
	languages,
	dependencyAuditLanguages,
	frameworks: [],
	installedTools,
	config: {
		quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
		security: { audit: true, auditTimeout: 1000 },
		lint: { typecheck: false, expoDoctor: false },
	},
});

const pythonContext = (rootDirectory: string): EngineContext =>
	auditContext(rootDirectory, ["python"], { "pip-audit": true });

describe("runDependencyAudit: Python dependency-manifest gate", () => {
	let dir: string;

	beforeEach(() => {
		runSubprocess.mockReset();
		runSubprocess.mockResolvedValue({ stdout: '{"dependencies":[]}', stderr: "", exitCode: 0 });
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-audit-gate-"));
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("does not run pip-audit on a source-only Python tree (no dependency manifest)", async () => {
		fs.writeFileSync(path.join(dir, "main.py"), "print('hi')\n");

		await runDependencyAudit(pythonContext(dir));

		expect(runSubprocess).not.toHaveBeenCalled();
	});

	it("runs pip-audit once a dependency manifest is present", async () => {
		fs.writeFileSync(path.join(dir, "pyproject.toml"), "[project]\nname = 'x'\n");

		await runDependencyAudit(pythonContext(dir));

		expect(runSubprocess).toHaveBeenCalledWith("pip-audit", ["--format=json"], expect.anything());
	});

	it("keys the dotnet audit to manifest-aware audit languages, not scan-scope languages", async () => {
		// A .csproj is what the NuGet audit needs; csharp may be absent from the
		// file-derived scan languages (e.g. every .cs excluded) yet present in
		// dependencyAuditLanguages from manifest-aware discovery.
		fs.writeFileSync(path.join(dir, "App.csproj"), "<Project></Project>\n");
		const context = auditContext(dir, [], { dotnet: true }, ["csharp"]);
		context.config.lint.csharp = {
			projectEvaluation: true,
			jb: true,
			roslynator: true,
			jbSeverityFloor: "WARNING",
			jbExcludeTypes: [],
		};

		await runDependencyAudit(context);

		expect(runSubprocess).toHaveBeenCalledWith(
			"dotnet",
			expect.arrayContaining(["list"]),
			expect.anything(),
		);
	});

	it("does not evaluate dotnet project files without explicit trust", async () => {
		fs.writeFileSync(path.join(dir, "App.csproj"), "<Project></Project>\n");
		const context = auditContext(dir, ["csharp"], { dotnet: true });
		context.config.lint.csharp = {
			projectEvaluation: false,
			jb: true,
			roslynator: true,
			jbSeverityFloor: "WARNING",
			jbExcludeTypes: [],
		};

		await runDependencyAudit(context);

		expect(runSubprocess).not.toHaveBeenCalled();
	});
});

// govulncheck prints one indented JSON object after another.
const govulncheckStream = (messages: object[]): string =>
	messages.map((message) => `${JSON.stringify(message, null, 2)}\n`).join("");

describe("external ecosystem audit payloads", () => {
	beforeEach(() => {
		runSubprocess.mockReset();
	});

	it("parses valid pip, Cargo, and govuln results", async () => {
		runSubprocess
			.mockResolvedValueOnce({
				stdout: JSON.stringify({ dependencies: [{ name: "requests", vulns: [{}] }] }),
				stderr: "",
				exitCode: 1,
			})
			.mockResolvedValueOnce({
				stdout: JSON.stringify({
					vulnerabilities: { list: [{ advisory: { id: "RUSTSEC-1", title: "unsafe" } }] },
				}),
				stderr: "",
				exitCode: 1,
			})
			.mockResolvedValueOnce({
				stdout: govulncheckStream([
					{ finding: { osv: "GO-1", trace: [{ module: "example.com/m", function: "Run" }] } },
				]),
				stderr: "",
				exitCode: 0,
			});

		await expect(runPipAudit("/repo", 1000)).resolves.toHaveLength(1);
		await expect(runCargoAudit("/repo", 1000)).resolves.toHaveLength(1);
		await expect(runGovulncheck("/repo", 1000)).resolves.toHaveLength(1);
	});

	it("reports each called Go vulnerability once with upgrade advice", async () => {
		const text = { module: "golang.org/x/text", version: "v0.3.5" };
		const parse = { ...text, package: "golang.org/x/text/language", function: "Parse" };
		runSubprocess.mockResolvedValueOnce({
			stdout: govulncheckStream([
				{ config: { protocol_version: "v1.0.0", scanner_name: "govulncheck" } },
				{ osv: { id: "GO-2021-0113", summary: "Out-of-bounds read", details: "a { brace" } },
				{ osv: { id: "GO-2022-1059", summary: "Denial of service" } },
				{ progress: { message: "Checking the code against the vulnerabilities..." } },
				{ finding: { osv: "GO-2021-0113", fixed_version: "v0.3.7", trace: [text] } },
				{ finding: { osv: "GO-2022-1059", fixed_version: "v0.3.8", trace: [text] } },
				{ finding: { osv: "GO-2021-0113", fixed_version: "v0.3.7", trace: [parse] } },
				{ finding: { osv: "GO-2021-0113", fixed_version: "v0.3.7", trace: [parse, text] } },
			]),
			stderr: "",
			exitCode: 0,
		});

		const diagnostics = await runGovulncheck("/repo", 1000);

		expect(diagnostics).toHaveLength(1);
		expect(diagnostics[0]).toMatchObject({
			filePath: "go.mod",
			message: "Go vulnerability: GO-2021-0113",
			help: "Out-of-bounds read. Upgrade golang.org/x/text to v0.3.7 or later.",
		});
	});

	it("ignores malformed top-level and nested values", async () => {
		runSubprocess
			.mockResolvedValueOnce({
				stdout: JSON.stringify({
					dependencies: [
						null,
						{ name: 42, vulns: [{}] },
						{ name: "requests", vulns: [null, [], "invalid"] },
					],
				}),
				stderr: "",
				exitCode: 1,
			})
			.mockResolvedValueOnce({
				stdout: JSON.stringify({
					vulnerabilities: { list: [null, "invalid", { advisory: [] }] },
				}),
				stderr: "",
				exitCode: 1,
			})
			.mockResolvedValueOnce({
				stdout: `[1]\n${govulncheckStream([
					{ finding: [] },
					{ finding: { osv: 42, trace: [{ function: "Run" }] } },
					{ finding: { osv: "GO-1", trace: "invalid" } },
				])}{ "finding": `,
				stderr: "",
				exitCode: 1,
			});

		await expect(runPipAudit("/repo", 1000)).resolves.toEqual([]);
		await expect(runCargoAudit("/repo", 1000)).resolves.toEqual([]);
		await expect(runGovulncheck("/repo", 1000)).resolves.toEqual([]);
	});
});
