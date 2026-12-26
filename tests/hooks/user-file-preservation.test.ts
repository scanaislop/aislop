import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installClaude, resolveClaudePaths } from "../../src/hooks/install/claude.js";
import { resolveCursorPaths } from "../../src/hooks/install/cursor.js";
import { resolveGeminiPaths } from "../../src/hooks/install/gemini.js";
import { type AgentName, REGISTRY } from "../../src/hooks/install/registry.js";

let root: string;
const opts = () => ({ home: root, cwd: root, scope: "project" as const });

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-hook-files-"));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

const write = (target: string, content: string): void => {
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.writeFileSync(target, content);
};

describe("shared rules files", () => {
	const agents: AgentName[] = ["codex", "copilot", "windsurf", "cline"];

	it.each(agents)("%s uninstall restores the user's own rules", (agent) => {
		const target = REGISTRY[agent].paths(opts())[0];
		const own = "# Team rules\n\nUse tabs.\n";
		write(target, own);

		REGISTRY[agent].install(opts());
		expect(fs.readFileSync(target, "utf8")).toContain("aislop:begin");
		REGISTRY[agent].uninstall(opts());

		expect(fs.readFileSync(target, "utf8")).toBe(own);
	});

	it("keeps rules written after the aislop section", () => {
		const target = REGISTRY.codex.paths(opts())[0];
		write(target, "# Before\n");
		REGISTRY.codex.install(opts());
		fs.appendFileSync(target, "\n# After\n");

		REGISTRY.codex.uninstall(opts());

		expect(fs.readFileSync(target, "utf8")).toBe("# Before\n\n# After\n");
	});

	it("leaves a rules file aislop never wrote to", () => {
		const target = REGISTRY.codex.paths(opts())[0];
		write(target, "# Mine\n");

		const result = REGISTRY.codex.uninstall(opts());

		expect(result.removed).toEqual([]);
		expect(fs.readFileSync(target, "utf8")).toBe("# Mine\n");
	});
});

describe("settings files that are not plain JSON", () => {
	const cases: [AgentName, () => string][] = [
		["claude", () => resolveClaudePaths(opts()).settings],
		["gemini", () => resolveGeminiPaths(opts()).settings],
		["cursor", () => resolveCursorPaths(opts()).hooks],
	];
	const commented = '{\n  // team default\n  "model": "example",\n}\n';

	it.each(cases)("%s install and uninstall leave the file alone and say so", (agent, target) => {
		write(target(), commented);

		const installed = REGISTRY[agent].install(opts());
		expect(installed.unparsed).toEqual([target()]);
		expect(installed.wrote).toEqual([]);

		const removed = REGISTRY[agent].uninstall(opts());
		expect(removed.unparsed).toEqual([target()]);
		expect(fs.readFileSync(target(), "utf8")).toBe(commented);
	});

	it("still installs into an empty settings file", () => {
		const { settings } = resolveClaudePaths(opts());
		write(settings, "");
		expect(installClaude(opts()).wrote).toContain(settings);
	});
});
