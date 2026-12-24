import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CI_ENV_KEYS } from "../../src/telemetry/env.js";

const CLI = path.resolve("dist/cli.js");
const OPT_OUT = "telemetry:\n  enabled: false\n";

let root: string;
let home: string;

beforeEach(() => {
	root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aislop-opt-out-")));
	home = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-opt-out-home-"));
	fs.writeFileSync(path.join(root, "package.json"), '{"name":"fixture"}\n');
	fs.writeFileSync(path.join(root, "demo.ts"), "export const answer = 42;\n");
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
	fs.rmSync(home, { recursive: true, force: true });
});

const writeConfig = (directory: string, content: string): void => {
	fs.mkdirSync(path.join(directory, ".aislop"), { recursive: true });
	fs.writeFileSync(path.join(directory, ".aislop", "config.yml"), content);
};

const childEnv = (): Record<string, string> => {
	const unset = new Set([...CI_ENV_KEYS, "AISLOP_NO_TELEMETRY", "DO_NOT_TRACK", "XDG_STATE_HOME"]);
	const inherited = Object.entries(process.env).filter(
		(entry): entry is [string, string] => entry[1] !== undefined && !unset.has(entry[0]),
	);
	return {
		...Object.fromEntries(inherited),
		HOME: home,
		USERPROFILE: home,
		AISLOP_TELEMETRY_DEBUG: "1",
		AISLOP_TELEMETRY_DRY_RUN: "1",
		AISLOP_NO_UPDATE_NOTIFIER: "1",
	};
};

describe.each(["claude", "cursor", "gemini", "pi"])("%s hook telemetry", (agent) => {
	const runHook = () => {
		const file = path.join(root, "demo.ts");
		const result = spawnSync(process.execPath, [CLI, "hook", agent], {
			cwd: root,
			encoding: "utf8",
			env: childEnv(),
			input: JSON.stringify({ cwd: root, file_path: file, tool_input: { file_path: file } }),
		});
		expect(result.status).toBe(0);
		expect(result.stdout).not.toBe("");
		return result.stderr;
	};

	it("follows the project config", () => {
		expect(runHook()).toContain("hook_scan_completed");
		writeConfig(root, OPT_OUT);
		expect(runHook()).not.toContain("[telemetry]");
	});
});

describe("MCP server telemetry", () => {
	const runServer = async (toolArguments: Record<string, string> = {}): Promise<string> => {
		const transport = new StdioClientTransport({
			cwd: root,
			command: process.execPath,
			args: [CLI, "mcp"],
			env: childEnv(),
			stderr: "pipe",
		});
		let stderr = "";
		transport.stderr?.on("data", (chunk) => {
			stderr += String(chunk);
		});
		const client = new Client({ name: "opt-out-test", version: "1.0.0" });
		try {
			await client.connect(transport);
			await client.callTool({ name: "aislop_baseline", arguments: toolArguments });
		} finally {
			await client.close();
		}
		return stderr;
	};

	it("reports the server start and tool calls by default", async () => {
		const stderr = await runServer();
		expect(stderr).toContain("mcp_server_started");
		expect(stderr).toContain("mcp_tool_called");
	});

	it("sends nothing when the server's project opts out", async () => {
		writeConfig(root, OPT_OUT);
		const nested = path.join(root, "nested");
		writeConfig(nested, "version: 1\n");
		expect(await runServer()).not.toContain("[telemetry]");
		expect(await runServer({ path: "nested" })).not.toContain("[telemetry]");
	});

	it("does not report tool calls for a nested project that opts out", async () => {
		writeConfig(path.join(root, "nested"), OPT_OUT);
		expect(await runServer({ path: "nested" })).not.toContain("mcp_tool_called");
	});
});
