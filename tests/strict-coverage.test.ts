import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

let root: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
const write = (name: string, body = "export const value = 1;\n") => {
	const target = path.join(root, name);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.writeFileSync(target, body);
};
const ci = (...args: string[]) => {
	const proc = spawnSync(process.execPath, [path.resolve("dist/cli.js"), "ci", root, ...args], {
		encoding: "utf8",
		env: { ...process.env, AISLOP_NO_TELEMETRY: "1", CI: "1" },
	});
	expect(proc.error).toBeUndefined();
	return { status: proc.status, coverage: JSON.parse(proc.stdout).coverage, stderr: proc.stderr };
};

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-strict-"));
	git("init");
	write("src/日本語.ts");
	git("add", ".");
	git(
		"-c",
		"user.name=Test",
		"-c",
		"user.email=test@example.invalid",
		"commit",
		"--no-gpg-sign",
		"--no-verify",
		"-m",
		"base",
	);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it("reports mixed-language gaps without changing the default gate", () => {
	write("app.kt", "fun main() {}\n");
	expect(ci().status).toBe(0);
	const run = ci("--strict-coverage");
	expect(run.status).toBe(1);
	expect(run.coverage.scope).toMatchObject({
		selected: { ".ts": 1 },
		unsupported: { ".kt": 1 },
		incomplete: true,
	});
	expect(run.stderr).toContain("Strict coverage failed");
	expect(run.coverage.scoreable).toBe(false);
	expect(ci("--strict-coverage", "--include", "src").status).toBe(0);
});

it("detects tracked build paths, generated markers and artifacts", () => {
	write("dist/file.js");
	write("client.min.js");
	write("src/schema.ts", "// @generated\nexport const value = 1;\n");
	git("add", "-f", ".");
	const run = ci("--strict-coverage");
	expect(run.status).toBe(1);
	expect(run.coverage.scope).toMatchObject({ excluded: { ".js": 2 }, generated: { ".ts": 1 } });
});

it("does not apply unrelated project gaps to staged or changed files", () => {
	write("old.swift", "let a = 1\n");
	git("add", ".");
	git(
		"-c",
		"user.name=Test",
		"-c",
		"user.email=test@example.invalid",
		"commit",
		"--no-gpg-sign",
		"--no-verify",
		"-m",
		"swift",
	);
	write("new.ts");
	git("add", "new.ts");
	expect(ci("--staged", "--strict-coverage").status).toBe(0);
	expect(ci("--changes", "--strict-coverage").status).toBe(0);
	write("new.swift", "let a = 2\n");
	expect(ci("--changes", "--strict-coverage").status).toBe(1);
	expect(ci("--staged", "--strict-coverage").status).toBe(0);
});

it.runIf(process.platform !== "win32")("reports a symlink without following it", () => {
	fs.symlinkSync("src/日本語.ts", path.join(root, "linked.ts"));
	git("add", "linked.ts");
	const run = ci("--strict-coverage", "--staged");
	expect(run.status).toBe(1);
	expect(run.coverage.scope.excluded).toEqual({ ".ts": 1 });
});

it.runIf(process.platform !== "win32")("detects regular files replaced by symlinks", () => {
	const file = path.join(root, "src/日本語.ts");
	fs.unlinkSync(file);
	fs.symlinkSync("../other.ts", file);
	write("other.ts");
	git("add", ".");
	expect(ci("--staged", "--strict-coverage").status).toBe(1);
});

it("fails closed outside a Git work tree", () => {
	fs.rmSync(path.join(root, ".git"), { recursive: true });
	const result = ci("--strict-coverage");
	expect(result.status).toBe(1);
});
