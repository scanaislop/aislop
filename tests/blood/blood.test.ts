import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aiSlopEngine } from "../../src/engines/ai-slop/index.js";
import { fixNarrativeComments } from "../../src/engines/ai-slop/narrative-comments-fix.js";
import type { EngineContext } from "../../src/engines/types.js";
import { discoverProject } from "../../src/utils/discover.js";
import { getSourceFiles, getTestFiles } from "../../src/utils/source-files.js";
import { maskComments, maskStringsAndComments } from "../../src/utils/source-masker.js";
import { applySuppressions } from "../../src/utils/suppress.js";

let root: string;
let context: EngineContext;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-blood-"));
	context = {
		rootDirectory: root,
		languages: ["blood"],
		frameworks: [],
		installedTools: {},
		config: {
			quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
			security: { audit: false, auditTimeout: 0 },
			lint: { typecheck: false, expoDoctor: false },
		},
	};
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

const write = (file: string, lines: string[]) => {
	fs.writeFileSync(path.join(root, file), lines.join("\n"));
};

const findings = async () => {
	const result = await aiSlopEngine.run(context);
	expect(result.failed).toBeFalsy();
	return result.diagnostics.map(({ rule, line }) => `${rule}:${line}`).sort();
};

describe("Blood discovery", () => {
	it("selects source and test files separately, also alongside a JS host", async () => {
		write("main.blood", ["pub fn main() -> u8 { 0 }"]);
		write("math_tests.blood", ['test "demo" { assert true }']);
		const project = await discoverProject(root, [], { installedTools: {} });
		expect(project.languages).toEqual(["blood"]);
		expect(project.coverage.scoreable).toBe(true);
		expect(getSourceFiles(context)).toEqual([path.join(root, "main.blood")]);
		expect(getTestFiles(context)).toEqual([path.join(root, "math_tests.blood")]);
		write("host.js", ["export const host = 1;"]);
		const mixed = await discoverProject(root, [], { installedTools: {} });
		expect(mixed.languages.sort()).toEqual(["blood", "javascript"]);
	});
});

describe("Blood masking", () => {
	it("keeps UTF-16 offsets, CRLF and code in nested interpolation holes", () => {
		const raw = 'let s = "🐙 $$hidden $name ${call("// ${inner}", r#"}"#)}" // end\r\nnext()';
		const code = maskStringsAndComments(raw, ".blood");
		expect(code).toHaveLength(raw.length);
		for (const word of ["name", "call", "inner", "\r\nnext"]) {
			expect(code.indexOf(word)).toBe(raw.indexOf(word));
		}
		expect(code).not.toMatch(/hidden|end|\/\//);
		expect(maskComments(raw, ".blood")).toBe(raw.replace("// end", "      "));
	});

	it("does not reveal unfinished raw strings or treat byte and C strings as interpolation", () => {
		const raw = `let a = b"$skip"; let b = c"$$skip"; let q = '\\''; r##"$skip "# // skip`;
		expect(maskStringsAndComments(raw, ".blood")).not.toContain("skip");
		expect(maskComments(raw, ".blood")).toBe(raw);
	});
});

describe("Blood findings", () => {
	it("reports only empty bodies and unmodified forwarding with the same argument order", async () => {
		write("calc.blood", [
			"priv fn empty() {}",
			"priv fn relay(x: i32, y: i32) -> i32 { return sum(x, y) }",
			"priv fn swapped(x: i32, y: i32) -> i32 { sum(y, x) }",
			"priv fn adjusted(x: i32) -> i32 { inc(x + 1) }",
			"priv fn repeated(x: i32, y: i32) -> i32 { sum(x, x) }",
			"priv fn consume(move x: Vec<u8>) { send(move x) }",
			"priv fn documented() { // intentional\n}",
			'pub fn label() -> str { "" }',
		]);
		expect(await findings()).toEqual(["ai-slop/empty-function:1", "ai-slop/thin-wrapper:2"]);
	});

	it("keeps comments and fake declarations inside raw and block strings out of diagnostics", async () => {
		write("page.blood", [
			'pub fn page() -> str { r##"',
			'"# fn fake() {}',
			"// TODO: not a real comment",
			"let data1 = 0",
			"// Step 1 - validate the incoming payload",
			'"## }',
			'priv fn template() -> str { """',
			"// TODO: ignore this too",
			"priv fn bad() {}",
			'""" }',
			"// TODO: track this",
			"// TODO: tracked #15",
			"priv fn helper1() -> i32 { 3 }",
		]);
		expect(await findings()).toEqual(["ai-slop/generic-naming:13", "ai-slop/todo-stub:11"]);
	});

	it("treats documentation separately and never rewrites Blood comments", async () => {
		write("logic.blood", [
			"/// Step 1 - validate the incoming payload",
			"pub fn validate() -> bool { true }",
			"// Step 2 - validate the incoming payload",
			"pub fn second() -> bool { false }",
			"// Handles user records",
			"priv fn handle() -> bool { true }",
		]);
		const file = path.join(root, "logic.blood");
		const before = fs.readFileSync(file, "utf8");
		const actual = await findings();
		expect(actual).toContain("ai-slop/meta-comment:3");
		expect(actual).toContain("ai-slop/narrative-comment:5");
		expect(actual.every((finding) => !finding.endsWith(":1"))).toBe(true);
		await fixNarrativeComments(context);
		expect(fs.readFileSync(file, "utf8")).toBe(before);
	});

	it("only honors suppression directives written as real comments", async () => {
		write("store.blood", [
			'priv fn sample() -> str { r#"',
			"// aislop-ignore-file",
			'"# }',
			"priv fn missing() {}",
			"// aislop-ignore-next-line empty-function",
			"priv fn allowed() {}",
		]);
		const scan = await aiSlopEngine.run(context);
		const { suppressedCount, results } = applySuppressions([scan], root);
		expect(suppressedCount).toBe(1);
		expect(results[0].diagnostics.map((d) => d.line)).toEqual([4]);
	});

	it("does not report a constant prefix of a continued assertion", async () => {
		write("math_tests.blood", [
			'test "checks" {',
			"    assert true",
			"        // require the real predicate",
			"        && condition()",
			"}",
		]);
		expect(await findings()).toEqual([]);
	});

	it("checks literal assertions in test blocks, not production code, strings or false equations", async () => {
		write("math_tests.blood", [
			'priv fn note() -> str { "assert true" }',
			"pub fn invariant() { assert true }",
			'test "arithmetic" {',
			"    assert 1i32 + 1 == 2",
			"    assert 1i32 + 1 == 3",
			"    assert check() == true",
			"    assert true && check()",
			"    assert true // nothing checked",
			"}",
		]);
		expect(await findings()).toEqual([
			"ai-slop/tautological-test:4",
			"ai-slop/tautological-test:8",
		]);
	});

	it("checks inline tests without losing the following function", async () => {
		write("calc.blood", [
			'test "inline" { assert true }',
			"priv fn stub() {}",
			"pub fn precondition() { assert true }",
		]);
		expect(await findings()).toEqual(["ai-slop/empty-function:2", "ai-slop/tautological-test:1"]);
	});
});
