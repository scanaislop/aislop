import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixOxlint } from "../../src/engines/lint/oxlint.js";
import type { EngineContext } from "../../src/engines/types.js";

let tmpDir: string;

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-dupe-keys-"));
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

const fix = async (lines: string[]): Promise<string[]> => {
	const file = path.join(tmpDir, "app.js");
	fs.writeFileSync(file, lines.join("\n"));
	const context: EngineContext = {
		rootDirectory: tmpDir,
		languages: ["javascript"],
		frameworks: ["none"],
		files: [file],
		installedTools: {},
		config: {
			quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
			security: { audit: false, auditTimeout: 0 },
		},
	};
	await fixOxlint(context);
	return fs.readFileSync(file, "utf-8").split("\n");
};

describe("duplicate object keys", () => {
	it("keeps the effective value and leaves other objects alone", async () => {
		const other = ["export const b = {", '\tname: "keep me",', "\tid: 1,", "};"];

		const result = await fix([
			"export const a = {",
			'\tname: "first",',
			"\tid: 2,",
			'\tname: "second",',
			"};",
			...other,
		]);

		expect(result).toEqual(["export const a = {", "\tid: 2,", '\tname: "second",', "};", ...other]);
	});

	it("removes every line of a multi-line value", async () => {
		const result = await fix([
			"export const a = {",
			"\tlist: [",
			"\t\t1,",
			"\t],",
			"\tlist: [2],",
			"};",
		]);

		expect(result).toEqual(["export const a = {", "\tlist: [2],", "};"]);
	});

	it("handles duplicates on one line", async () => {
		expect(await fix(["export const a = { name: 1, name: 2, id: 3 };"])).toEqual([
			"export const a = { name: 2, id: 3 };",
		]);
	});

	it("leaves a duplicate whose value may have side effects", async () => {
		const lines = ["export const a = {", "\tname: Date.now(),", "\tname: 2,", "};"];

		expect(await fix(lines)).toEqual(lines);
	});
});
