import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI = path.resolve("dist/cli.js");
const SOURCE = [
	"export function run() {",
	'\tconsole.log("tick");',
	"\treturn {a:1,   b:2};",
	"}",
	"",
].join("\n");

let root: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-fix-exclude-"));
	fs.writeFileSync(path.join(root, "package.json"), '{ "name": "app", "version": "1.0.0" }\n');
	for (const dir of ["src", "legacy"]) {
		fs.mkdirSync(path.join(root, dir));
		fs.writeFileSync(path.join(root, dir, "a.js"), SOURCE);
	}
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

describe("aislop fix path flags", () => {
	it.each([
		["--exclude", "legacy"],
		["--include", "src"],
	])("%s %s leaves the other folder untouched", (flag, value) => {
		const result = spawnSync(process.execPath, [CLI, "fix", root, flag, value], {
			encoding: "utf8",
			env: { ...process.env, AISLOP_NO_TELEMETRY: "1", AISLOP_NO_UPDATE_NOTIFIER: "1", CI: "1" },
		});

		expect(result.status).toBe(0);
		expect(fs.readFileSync(path.join(root, "legacy/a.js"), "utf8")).toBe(SOURCE);
		expect(fs.readFileSync(path.join(root, "src/a.js"), "utf8")).not.toContain("console.log");
	});
});
