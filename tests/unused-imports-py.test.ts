import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectUnusedImports } from "../src/engines/ai-slop/unused-imports.js";
import { fixUnusedImports } from "../src/engines/ai-slop/unused-imports-fix.js";
import type { EngineContext } from "../src/engines/types.js";

let tmpDir: string;

const makeContext = (files: string[]): EngineContext => ({
	rootDirectory: tmpDir,
	languages: ["python"],
	frameworks: ["none"],
	files,
	installedTools: {},
	config: {
		quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 4, maxParams: 6 },
		security: { audit: true, auditTimeout: 25000 },
	},
});

const write = (filename: string, content: string): string => {
	const filePath = path.join(tmpDir, filename);
	fs.writeFileSync(filePath, content, "utf-8");
	return filePath;
};

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-unused-py-"));
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("fixUnusedImports — Python comma imports", () => {
	it("trims only the unused module, preserving the rest of the line", async () => {
		const file = write("m.py", "import os, sys\n\nprint(sys.path)\n");
		await fixUnusedImports(makeContext([file]));
		expect(fs.readFileSync(file, "utf-8")).toBe("import sys\n\nprint(sys.path)\n");
	});

	it("removes the whole line when every module on it is unused", async () => {
		const file = write("m.py", "import os, sys\n\nx = 1\nprint(x)\n");
		await fixUnusedImports(makeContext([file]));
		expect(fs.readFileSync(file, "utf-8")).toBe("x = 1\nprint(x)\n");
	});

	it("leaves the line untouched when every module is used", async () => {
		const file = write("m.py", "import os, sys\n\nprint(os.getcwd(), sys.path)\n");
		await fixUnusedImports(makeContext([file]));
		expect(fs.readFileSync(file, "utf-8")).toBe("import os, sys\n\nprint(os.getcwd(), sys.path)\n");
	});

	it("does not rewrite symlink targets outside the project", async () => {
		const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-unused-py-outside-"));
		const outsideFile = path.join(outsideDir, "target.py");
		const outsideContent = "import os\nprint('outside target preserved')\n";
		fs.writeFileSync(outsideFile, outsideContent, "utf-8");

		const linkPath = path.join(tmpDir, "escape.py");
		fs.symlinkSync(outsideFile, linkPath);

		await fixUnusedImports(makeContext([linkPath]));

		expect(fs.readFileSync(outsideFile, "utf-8")).toBe(outsideContent);

		fs.rmSync(outsideDir, { recursive: true, force: true });
	});

	it("respects an alias as the bound name", async () => {
		const file = write("m.py", "import os, numpy as np\n\nprint(np.array([1]))\n");
		await fixUnusedImports(makeContext([file]));
		expect(fs.readFileSync(file, "utf-8")).toBe("import numpy as np\n\nprint(np.array([1]))\n");
	});
});

describe("fixUnusedImports: Python imports that span lines", () => {
	it.each([
		["from os import (path,\n    sep)", "from os import (\n    sep)"],
		["from os import (path, linesep,\n    sep)", "from os import (linesep,\n    sep)"],
		["from os import path, \\\n    sep", "from os import \\\n    sep"],
		["import json, \\\n    sep", "import \\\n    sep"],
	])(
		"keeps the statement open when names on its first line are unused: %s",
		async (before, after) => {
			const body = "\n\nprint(sep, linesep)\n";
			const file = write("m.py", before + body);
			await fixUnusedImports(makeContext([file]));
			expect(fs.readFileSync(file, "utf-8")).toBe(after + body);
		},
	);
});

it("preserves implicit public exports in package initializers during fix", async () => {
	const source = "from .reader import open_stream\n";
	const file = write("__init__.py", source);
	await fixUnusedImports(makeContext([file]));
	expect(fs.readFileSync(file, "utf8")).toBe(source);
});

it("checks sibling consumers before calling a package export unused", async () => {
	fs.mkdirSync(path.join(tmpDir, "pkg"));
	const entry = write("pkg/__init__.py", "from .reader import open_stream, spare\n");
	const caller = write("command.py", "from pkg import (\n    open_stream as read,\n)\nread()\n");
	const findings = await detectUnusedImports({
		...makeContext([entry]),
		projectFiles: [entry, caller],
	});
	expect(findings).toMatchObject([
		{ message: "Imported symbol 'spare' is never used", fixable: false },
	]);
});

it("preserves prose, explicit re-exports and suppressed imports during fix", async () => {
	const keep = [
		'"""Both public',
		"import paths provide the same receipt writer.",
		'"""',
		"from commands import emit_receipt  # noqa: F401 - public re-export",
		"import optional  # noqa: E402, F401",
		"import plugin  # noqa",
	].join("\n");
	const file = write("facade.py", `${keep}\nimport os  # noqa: E402\n`);
	const context = makeContext([file]);
	expect((await detectUnusedImports(context)).map((d) => d.line)).toEqual([7]);
	await fixUnusedImports(context);
	expect(fs.readFileSync(file, "utf8").trim()).toBe(keep);
});

it("only honors file-wide directives outside Python strings that suppress F401", async () => {
	const facade = write("service.py", "# ruff: noqa: F401\nfrom commands import emit\n");
	const code = write(
		"worker.py",
		'"""Example\n# ruff: noqa: F401\n"""\n# ruff: noqa: E402\nimport os\n',
	);
	const context = makeContext([facade, code]);
	expect(await detectUnusedImports(context)).toMatchObject([{ filePath: "worker.py", line: 5 }]);
});
