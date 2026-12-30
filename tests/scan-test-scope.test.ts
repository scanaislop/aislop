import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scanCommand } from "../src/commands/scan.js";
import { DEFAULT_CONFIG } from "../src/config/defaults.js";
import type { AislopConfig } from "../src/config/index.js";

let tmpDir: string;

const writeFile = (relative: string, content: string): void => {
	const absolute = path.join(tmpDir, relative);
	fs.mkdirSync(path.dirname(absolute), { recursive: true });
	fs.writeFileSync(absolute, content);
};

const buildConfig = (include: string[] = []): AislopConfig => ({
	...DEFAULT_CONFIG,
	include,
	engines: {
		format: false,
		lint: false,
		"code-quality": false,
		"ai-slop": true,
		architecture: false,
		security: false,
	},
	security: { ...DEFAULT_CONFIG.security, audit: false },
	ci: { ...DEFAULT_CONFIG.ci, failBelow: 100 },
	telemetry: { enabled: false },
});

const runJsonScan = (config: AislopConfig) =>
	scanCommand(tmpDir, config, {
		changes: false,
		staged: false,
		verbose: false,
		json: true,
		showHeader: false,
		printBrand: false,
	});

interface ScanJsonReport {
	diagnostics: { filePath: string; line: number; rule: string; fixable: boolean }[];
	score: number | null;
	scoreable: boolean;
	coverage: {
		scoreable: boolean;
		supportedFiles: number;
		unsupportedFiles: number;
	};
	summary: {
		files: number;
	};
}

const readJsonReport = (): ScanJsonReport => {
	const calls = vi.mocked(console.log).mock.calls;
	const output = calls[calls.length - 1]?.[0];
	if (typeof output !== "string") throw new Error("Expected JSON scan output");
	return JSON.parse(output) as ScanJsonReport;
};

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-test-scope-"));
	vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("test scan scope", () => {
	it("does not crash when a test-only project has a finding", async () => {
		writeFile("tests/test_pipeline.py", "def test_pipeline():\n    assert True\n");

		await expect(runJsonScan(buildConfig())).resolves.toMatchObject({
			findingCount: 1,
			warningCount: 1,
		});
	});

	it("keeps Blood findings alongside a JavaScript host and respects --include in both directions", async () => {
		const fixture = path.join(import.meta.dirname, "fixtures", "blood");
		fs.cpSync(fixture, path.join(tmpDir, "core"), { recursive: true });
		const findings = async (include: string[] = []) => {
			await runJsonScan(buildConfig(include));
			const { diagnostics } = readJsonReport();
			for (const d of diagnostics) {
				if (d.filePath.endsWith(".blood")) expect(d.fixable).toBe(false);
			}
			return diagnostics.map((d) => `${d.filePath}:${d.line}:${d.rule}`).sort();
		};
		const blood = [
			"core/logic.blood:4:ai-slop/thin-wrapper",
			"core/logic.blood:5:ai-slop/empty-function",
			"core/logic.blood:6:ai-slop/todo-stub",
			"core/logic_tests.blood:4:ai-slop/tautological-test",
		];
		await expect(findings()).resolves.toEqual(blood);
		writeFile("web/host.js", "export function obsolete() {}\n");
		const js = ["web/host.js:1:ai-slop/empty-function"];
		await expect(findings()).resolves.toEqual([...blood, ...js]);
		await expect(findings(["core"])).resolves.toEqual(blood);
		await expect(findings(["web"])).resolves.toEqual(js);
	});

	it("keeps test findings inside an explicit include scope", async () => {
		writeFile("src/app.ts", "export const app = true;\n");
		writeFile("tests/outside.test.ts", "expect(true).toBe(true);\n");

		await expect(runJsonScan(buildConfig(["src"]))).resolves.toMatchObject({
			findingCount: 0,
			exitCode: 0,
		});
		await expect(runJsonScan(buildConfig())).resolves.toMatchObject({
			findingCount: 1,
			exitCode: 1,
		});
	});

	it("ignores unsupported files outside an explicit include scope", async () => {
		writeFile("src/app.ts", "export const app = true;\n");
		for (let index = 0; index < 10; index++) {
			writeFile(`native/outside-${index}.cpp`, "int main() { return 0; }\n");
		}

		const completion = await runJsonScan(buildConfig(["src"]));
		const report = readJsonReport();

		expect(completion.scoreable).toBe(true);
		expect(report.scoreable).toBe(true);
		expect(report.coverage).toMatchObject({
			scoreable: true,
			supportedFiles: 1,
			unsupportedFiles: 0,
		});
	});

	it("uses production and test files when scoring test findings", async () => {
		writeFile("src/app.ts", "export const app = true;\n");
		writeFile("tests/value.test.ts", "expect(true).toBe(true);\n");
		const smallProject = await runJsonScan(buildConfig());

		for (let index = 0; index < 100; index++) {
			writeFile(`tests/clean-${index}.test.ts`, "expect(run()).toBe(true);\n");
		}
		const largeProject = await runJsonScan(buildConfig());

		expect(largeProject.score).toBeGreaterThan(smallProject.score);
	});

	it("reports production and test files in the score and JSON coverage", async () => {
		writeFile("src/app.ts", "export const app = true;\n");
		writeFile("tests/first.test.ts", "expect(true).toBe(true);\n");
		writeFile("tests/second.test.ts", "expect(true).toBe(true);\n");

		const completion = await runJsonScan(buildConfig());
		const report = readJsonReport();

		expect(completion.scoreable).toBe(true);
		expect(report.scoreable).toBe(true);
		expect(report.score).not.toBeNull();
		expect(report.summary.files).toBe(3);
		expect(report.coverage.supportedFiles).toBe(3);
		expect(report.coverage.scoreable).toBe(true);
	});

	it("scores and reports a test-only project", async () => {
		writeFile("tests/test_pipeline.py", "def test_pipeline():\n    assert True\n");

		const completion = await runJsonScan(buildConfig());
		const report = readJsonReport();

		expect(completion.scoreable).toBe(true);
		expect(report.scoreable).toBe(true);
		expect(report.score).not.toBeNull();
		expect(report.summary.files).toBe(1);
		expect(report.coverage.supportedFiles).toBe(1);
		expect(report.coverage.scoreable).toBe(true);
	});

	it("does not use excluded declarations as import evidence", async () => {
		writeFile("package.json", JSON.stringify({ name: "project", dependencies: {} }));
		writeFile("src/ignored.d.ts", 'declare module "ghost:ignored";\n');
		writeFile("src/app.ts", 'import value from "ghost:ignored";\nvalue();\n');

		await expect(
			runJsonScan({ ...buildConfig(), exclude: ["src/ignored.d.ts"] }),
		).resolves.toMatchObject({ findingCount: 1 });
	});
});
