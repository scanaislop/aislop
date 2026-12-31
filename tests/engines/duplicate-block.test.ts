import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectDuplicateBlocks } from "../../src/engines/code-quality/duplicate-block.js";
import type { EngineContext } from "../../src/engines/types.js";

let tmpDir: string;

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-dup-"));
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

const ctx = (rootDirectory: string): EngineContext => ({
	rootDirectory,
	languages: ["typescript"],
	frameworks: [],
	installedTools: {},
	config: {
		quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
		security: { audit: true, auditTimeout: 25000 },
	},
});

const write = (relative: string, content: string): void => {
	const full = path.join(tmpDir, relative);
	fs.mkdirSync(path.dirname(full), { recursive: true });
	fs.writeFileSync(full, content);
};

describe("duplicate-block", () => {
	it("flags a 10-line block that appears twice in the same file", async () => {
		write(
			"a.ts",
			`export const runA = async (dir: string) => {
	const config = loadConfig(dir);
	const result = await scanCommand(dir, config, opts);
	if (result.exitCode !== 0) {
		await flushTelemetry();
		process.exit(result.exitCode);
	}
	const report = await buildReport(result, dir);
	await writeReport(report, "a");
	await report({ status: "done" });
	return result;
};

export const runB = async (dir: string) => {
	const config = loadConfig(dir);
	const result = await scanCommand(dir, config, opts);
	if (result.exitCode !== 0) {
		await flushTelemetry();
		process.exit(result.exitCode);
	}
	const report = await buildReport(result, dir);
	await writeReport(report, "b");
	await report({ status: "done" });
	return result;
};
`,
		);
		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags.length).toBeGreaterThan(0);
		expect(diags[0].rule).toBe("code-quality/duplicate-block");
		expect(diags[0].detail).toMatch(/duplicate block/);
	});

	it("does not flag a single non-duplicated block", async () => {
		write(
			"b.ts",
			`export const only = (dir: string) => {
	const config = loadConfig(dir);
	const result = scanCommand(dir, config);
	if (result.exitCode !== 0) {
		flushTelemetry();
		process.exit(1);
	}
};
`,
		);
		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags).toHaveLength(0);
	});

	it("does not flag structurally similar but identifier-distinct blocks (keeps noise low)", async () => {
		write(
			"c.ts",
			`const one = fetch(urlA);
one.then(handleA);
one.catch(errorA);
one.finally(cleanupA);
one.abort();

const two = fetch(urlB);
two.then(handleB);
two.catch(errorB);
two.finally(cleanupB);
two.abort();
`,
		);
		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags).toHaveLength(0);
	});

	it("does not flag repeated SVG path markup as duplicate logic", async () => {
		write(
			"icons.tsx",
			`export const IconA = () => (
	<svg viewBox="0 0 10 10" fill="none" xmlns="http://www.w3.org/2000/svg">
		<path d="M0 0h10v10H0z" fill="currentColor" fill-opacity="0.9" />
		<path d="M1 1h8v8H1z" stroke="currentColor" stroke-width="2" />
		<line x1="0" x2="10" y1="5" y2="5" stroke="currentColor" />
		<polyline points="1 1 5 5 9 1" stroke-linecap="round" stroke-linejoin="round" />
	</svg>
);

export const IconB = () => (
	<svg viewBox="0 0 10 10" fill="none" xmlns="http://www.w3.org/2000/svg">
		<path d="M0 0h10v10H0z" fill="currentColor" fill-opacity="0.9" />
		<path d="M1 1h8v8H1z" stroke="currentColor" stroke-width="2" />
		<line x1="0" x2="10" y1="5" y2="5" stroke="currentColor" />
		<polyline points="1 1 5 5 9 1" stroke-linecap="round" stroke-linejoin="round" />
	</svg>
);
`,
		);
		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags).toHaveLength(0);
	});

	it("does not flag static SVG component files as duplicate logic", async () => {
		write(
			"components/common/company_svg.tsx",
			`export const CompanySvg = () => {
	const attrs = {
		fill: "currentColor",
		stroke: "none",
		viewBox: "0 0 10 10",
		role: "img",
		focusable: "false",
		width: 10,
		height: 10,
	};
	return <svg {...attrs}><path d="M0 0h10v10H0z" /></svg>;
};

export const TeamSvg = () => {
	const attrs = {
		fill: "currentColor",
		stroke: "none",
		viewBox: "0 0 10 10",
		role: "img",
		focusable: "false",
		width: 10,
		height: 10,
	};
	return <svg {...attrs}><path d="M1 1h8v8H1z" /></svg>;
};
`,
		);

		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags).toHaveLength(0);
	});

	it("does not flag repeated data literal records as duplicate logic", async () => {
		write(
			"data.ts",
			`export const testimonials = [
	{
		name: "Steven",
		handle: "@steven",
		image: "/steven.jpg",
		content: "Great product",
		url: "https://example.com/a",
	},
	{
		name: "Olivia",
		handle: "@olivia",
		image: "/olivia.jpg",
		content: "Still great",
		url: "https://example.com/b",
	},
	{
		name: "Jaisal",
		handle: "@jaisal",
		image: "/jaisal.jpg",
		content: "Useful tool",
		url: "https://example.com/c",
	},
];
`,
		);
		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags).toHaveLength(0);
	});

	it("does not flag purely boilerplate trivial lines like closing braces", async () => {
		write(
			"d.ts",
			`export const one = () => {
};

export const two = () => {
};

export const three = () => {
};
`,
		);
		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags).toHaveLength(0);
	});

	it("does not flag TypeScript declaration overloads as duplicate implementation blocks", async () => {
		write(
			"index.d.ts",
			`export declare function createSelector<S, R1, T>(
	selector1: Selector<S, R1>,
	combiner: (res1: R1) => T,
): OutputSelector<S, T>;
export declare function createSelector<S, R1, R2, T>(
	selector1: Selector<S, R1>,
	selector2: Selector<S, R2>,
	combiner: (res1: R1, res2: R2) => T,
): OutputSelector<S, T>;
export declare function createSelector<S, R1, R2, R3, T>(
	selector1: Selector<S, R1>,
	selector2: Selector<S, R2>,
	selector3: Selector<S, R3>,
	combiner: (res1: R1, res2: R2, res3: R3) => T,
): OutputSelector<S, T>;
export declare function createSelector<S, R1, R2, R3, R4, T>(
	selector1: Selector<S, R1>,
	selector2: Selector<S, R2>,
	selector3: Selector<S, R3>,
	selector4: Selector<S, R4>,
	combiner: (res1: R1, res2: R2, res3: R3, res4: R4) => T,
): OutputSelector<S, T>;
`,
		);
		const diags = await detectDuplicateBlocks(ctx(tmpDir));
		expect(diags).toHaveLength(0);
	});
});

describe("cross-file duplication", () => {
	const body = Array.from({ length: 24 }, (_, i) => `step${i + 1} = transform${i}(step${i})`).join(
		"\n",
	);

	it.each(["ts", "py"])(
		"coalesces overlapping %s windows and chooses a stable original",
		async (ext) => {
			write(`z.${ext}`, `\n${body}`);
			write(`a.${ext}`, body);
			const findings = await detectDuplicateBlocks(ctx(tmpDir));
			expect(findings).toHaveLength(1);
			expect(findings[0]).toMatchObject({
				filePath: `z.${ext}`,
				line: 2,
				detail: `24 lines duplicate block at a.${ext}:1`,
			});
		},
	);

	it("reports only the scoped copy even if its path sorts first", async () => {
		write("a.ts", body);
		write("z.js", body);
		const findings = await detectDuplicateBlocks({
			...ctx(tmpDir),
			files: [path.join(tmpDir, "a.ts")],
		});
		expect(findings).toHaveLength(1);
		expect(findings[0].filePath).toBe("a.ts");
		expect(findings[0].detail).toContain("z.js:1");
	});

	it("respects suppression, source families, declarations and generated SVGs", async () => {
		write("a.js", body);
		write("skip.ts", `// aislop-ignore-file duplicate-block\n${body}`);
		write("other.py", body);
		write("logo.svg.tsx", body);
		write("types.d.ts", body);
		expect(await detectDuplicateBlocks(ctx(tmpDir))).toEqual([]);
	});

	it("ignores imports, docstrings, data and blocks with different literals", async () => {
		for (const name of ["first", "second"]) {
			write(`${name}.py`, `"""\n${body}\n"""`);
			write(
				`${name}.ts`,
				Array.from({ length: 12 }, (_, i) => `import { x${i} } from "./x${i}";`).join("\n"),
			);
			write(
				`${name}-rows.js`,
				Array.from({ length: 12 }, (_, i) => `{ id: ${i}, data: "text" },`).join("\n"),
			);
			write(`${name}-values.js`, body.replaceAll("transform", `send("${name}"); transform`));
		}
		expect(await detectDuplicateBlocks(ctx(tmpDir))).toEqual([]);
	});
});

it("does not report a shared import header ending at the beginning of different logic", async () => {
	const imports = Array.from({ length: 6 }, (_, i) => `import { task${i} } from './task${i}';`);
	for (const name of ["left", "right"]) {
		write(
			`${name}.ts`,
			[
				...imports,
				"const run = () => {",
				"start();",
				"prepare();",
				"load();",
				`${name}();`,
				"};",
			].join("\n"),
		);
	}
	expect(await detectDuplicateBlocks(ctx(tmpDir))).toEqual([]);
});

it("ignores matching JSX prop lists while retaining component logic", async () => {
	const props = Array.from({ length: 14 }, (_, i) => `  value${i}={params.field${i}}`).join("\n");
	for (const component of ["Card", "Table"]) {
		write(`${component}.tsx`, `<${component}\n${props}\n/>`);
	}
	expect(await detectDuplicateBlocks(ctx(tmpDir))).toEqual([]);
});

it("does not extend a match into suppressed code", async () => {
	const block = Array.from({ length: 11 }, (_, i) => `step${i}();`).join("\n");
	write("a.ts", block);
	write("b.ts", `// aislop-ignore-next-block duplicate-block\nfunction skip() {\n${block}\n}`);
	expect(await detectDuplicateBlocks(ctx(tmpDir))).toEqual([]);
});

it("keeps the longest copied region for each file pair", async () => {
	const steps = Array.from({ length: 32 }, (_, i) => `step${i}();`);
	for (const file of ["a.ts", "b.ts", "c.ts"])
		write(file, [...steps.slice(0, 12), "", ...steps.slice(12)].join("\n"));
	const hits = await detectDuplicateBlocks(ctx(tmpDir));
	expect(hits.map((hit) => [hit.filePath, hit.line, hit.detail])).toEqual(
		["b.ts", "c.ts"].map((file) => [file, 14, "20 lines duplicate block at a.ts:14"]),
	);
});

it("does not treat declarative regular expression tables as repeated logic", async () => {
	write(
		"rules.ts",
		Array.from({ length: 5 }, (_, i) =>
			[
				"{",
				`rule: "rule${i}",`,
				`regex: new RegExp("pattern${i}"),`,
				`message: "message${i}",`,
				`help: "help${i}",`,
				'scope: "all",',
				"},",
			].join("\n"),
		).join("\n"),
	);
	expect(await detectDuplicateBlocks(ctx(tmpDir))).toEqual([]);
});
