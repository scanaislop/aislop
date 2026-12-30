import { describe, expect, it } from "vitest";
import { buildHookNudge, shouldShowHookNudge } from "../../src/commands/scan-hook-nudge.js";

const ctx = (overrides: Partial<Parameters<typeof shouldShowHookNudge>[0]> = {}) => ({
	directory: process.cwd(),
	installedAgentCount: 0,
	isTty: true,
	isCi: false,
	invocation: "aislop",
	...overrides,
});

describe("hook nudge gating", () => {
	it("shows for an interactive scan with no hook installed", () => {
		expect(shouldShowHookNudge(ctx())).toBe(true);
		const nudge = buildHookNudge(ctx());
		expect(nudge).toContain("aislop hook install");
	});

	it("asks npx users to install globally, since the hook calls aislop directly", () => {
		const nudge = buildHookNudge(ctx({ invocation: "npx aislop@latest" }));
		expect(nudge).toContain("npm install -g aislop && aislop hook install");
		expect(nudge).not.toContain("npx aislop@latest hook install");
	});

	it("stays silent when a hook is already installed", () => {
		expect(shouldShowHookNudge(ctx({ installedAgentCount: 1 }))).toBe(false);
		expect(buildHookNudge(ctx({ installedAgentCount: 1 }))).toBeNull();
	});

	it("stays silent in CI", () => {
		expect(buildHookNudge(ctx({ isCi: true }))).toBeNull();
	});

	it("stays silent when output is not a TTY", () => {
		expect(buildHookNudge(ctx({ isTty: false }))).toBeNull();
	});
});

it.each(["bunx", "npx"])("keeps %s scans repeatable without a global install", (runner) => {
	const invocation = `${runner} aislop@latest`;
	const hint = buildHookNudge(ctx({ invocation, gitRoot: true }));
	expect(hint).toContain(`${invocation} scan --staged`);
	expect(hint).not.toContain("install");
	expect(buildHookNudge(ctx({ invocation, gitRoot: true, isCi: true }))).toBeNull();
	expect(buildHookNudge(ctx({ invocation, gitRoot: true, installedAgentCount: 1 }))).toBeNull();
});

it("uses Bun outside a Git checkout without suggesting a staged scan", () => {
	const hint = buildHookNudge(ctx({ invocation: "bunx aislop@latest" }));
	expect(hint).toContain("bun add -g aislop && aislop hook install");
	expect(hint).not.toContain("--staged");
});

it.each(["npx", "bunx"])("does not point %s at the wrong checkout", (runner) => {
	const invocation = `${runner} aislop@latest`;
	const target = ctx({ invocation, gitRoot: true, directory: "../other checkout" });
	expect(buildHookNudge(target)).toBeNull();
	expect(buildHookNudge({ ...target, directory: "./" })).toContain("scan --staged");
});
