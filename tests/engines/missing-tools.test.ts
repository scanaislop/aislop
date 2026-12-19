import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../../src/config/defaults.js";
import { formatEngine } from "../../src/engines/format/index.js";
import { runGenericLinter } from "../../src/engines/lint/generic.js";
import { lintEngine } from "../../src/engines/lint/index.js";
import type { EngineContext } from "../../src/engines/types.js";
import type { Language } from "../../src/utils/discover.js";

vi.mock("../../src/engines/lint/generic.js", () => ({ runGenericLinter: vi.fn() }));

const ctx = (
	languages: Language[],
	installedTools: Record<string, boolean> = {},
): EngineContext => ({
	rootDirectory: fs.mkdtempSync(path.join(os.tmpdir(), "aislop-missing-tools-")),
	languages,
	frameworks: [],
	files: [],
	installedTools,
	config: {
		quality: DEFAULT_CONFIG.quality,
		security: DEFAULT_CONFIG.security,
		lint: DEFAULT_CONFIG.lint,
	},
});

describe("format/lint engines report missing tools", () => {
	beforeEach(() => {
		vi.mocked(runGenericLinter).mockReset();
	});

	it("names ruff when a Python-only scan skips format and lint", async () => {
		const format = await formatEngine.run(ctx(["python"]));
		const lint = await lintEngine.run(ctx(["python"]));
		expect(format).toMatchObject({ skipped: true, missingTools: ["ruff"] });
		expect(format.skipReason).toBe("missing tools: ruff");
		expect(lint).toMatchObject({ skipped: true, missingTools: ["ruff"] });
		expect(lint.skipReason).toBe("missing tools: ruff");
	});

	it("reports the missing tool when other languages still ran", async () => {
		const format = await formatEngine.run(ctx(["typescript", "python"]));
		const lint = await lintEngine.run(ctx(["typescript", "go"]));
		expect(format).toMatchObject({ skipped: false, missingTools: ["ruff"] });
		expect(lint).toMatchObject({ skipped: false, missingTools: ["golangci-lint"] });
	});

	it("reports no missing tools when nothing is missing", async () => {
		const format = await formatEngine.run(ctx(["typescript"]));
		expect(format.missingTools).toBeUndefined();
	});

	it("reports clippy for Rust when cargo is installed without it", async () => {
		const lint = await lintEngine.run(ctx(["rust"], { cargo: true }));
		expect(runGenericLinter).not.toHaveBeenCalled();
		expect(lint).toMatchObject({
			skipped: true,
			missingTools: ["clippy"],
			skipReason: "missing tools: clippy",
		});
	});

	it("runs Rust lint when both Cargo and Clippy are available", async () => {
		const context = ctx(["rust"], { cargo: true, "clippy-driver": true });
		vi.mocked(runGenericLinter).mockResolvedValueOnce([]);
		const lint = await lintEngine.run(context);
		expect(runGenericLinter).toHaveBeenCalledWith(context, "rust");
		expect(lint.skipped).toBe(false);
		expect(lint.missingTools).toBeUndefined();
	});

	it("reports cargo for Rust formatting when only rustfmt is installed", async () => {
		const format = await formatEngine.run(ctx(["rust"], { rustfmt: true }));
		expect(format).toMatchObject({ skipped: true, missingTools: ["cargo"] });
	});

	it("reports C++ tools only where they would run", async () => {
		const plain = ctx(["cpp"]);
		const format = await formatEngine.run(plain);
		const lint = await lintEngine.run(plain);
		expect(format.missingTools).toBeUndefined();
		expect(lint.missingTools).toEqual(["cppcheck"]);

		const configured = ctx(["cpp"]);
		fs.writeFileSync(path.join(configured.rootDirectory, ".clang-format"), "BasedOnStyle: LLVM\n");
		fs.writeFileSync(path.join(configured.rootDirectory, "compile_commands.json"), "[]\n");
		const configuredFormat = await formatEngine.run(configured);
		const configuredLint = await lintEngine.run(configured);
		expect(configuredFormat).toMatchObject({ skipped: true, missingTools: ["clang-format"] });
		expect(configuredLint.missingTools).toEqual(["cppcheck", "clang-tidy"]);
	});

	it("reports C# project tools only after project evaluation is enabled", async () => {
		const context = ctx(["csharp"]);
		expect((await lintEngine.run(context)).missingTools).toBeUndefined();
		const trusted: EngineContext = {
			...context,
			config: {
				...context.config,
				lint: {
					...context.config.lint,
					csharp: { ...DEFAULT_CONFIG.lint.csharp, projectEvaluation: true },
				},
			},
		};
		expect((await formatEngine.run(trusted)).missingTools).toEqual(["dotnet"]);
		expect((await lintEngine.run(trusted)).missingTools).toEqual(["roslynator", "jb"]);
	});

	it("keeps the generic reason when no language has a tool to run", async () => {
		const format = await formatEngine.run(ctx(["csharp"]));
		expect(format.skipped).toBe(true);
		expect(format.missingTools).toBeUndefined();
		expect(format.skipReason).toMatch(/no formatter/);
	});
});
