import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	parseClaudeStdin,
	renderClaudeOutput,
	runClaudeFileChangedHook,
	runClaudeStopHook,
} from "../../src/hooks/adapters/claude.js";
import { appendSessionFiles, captureBaseline } from "../../src/hooks/quality-gate/baseline.js";

describe("parseClaudeStdin", () => {
	it("returns {} for empty input", () => {
		expect(parseClaudeStdin("")).toEqual({});
		expect(parseClaudeStdin("   ")).toEqual({});
	});

	it("returns {} for malformed JSON", () => {
		expect(parseClaudeStdin("not json")).toEqual({});
	});

	it("parses a PostToolUse Edit payload", () => {
		const raw = JSON.stringify({
			hook_event_name: "PostToolUse",
			tool_name: "Edit",
			tool_input: { file_path: "/abs/file.ts" },
			cwd: "/abs",
		});
		const parsed = parseClaudeStdin(raw);
		expect(parsed.tool_name).toBe("Edit");
		expect(parsed.tool_input?.file_path).toBe("/abs/file.ts");
	});
});

describe("renderClaudeOutput", () => {
	it("wraps additionalContext in the PostToolUse envelope", () => {
		const out = renderClaudeOutput("PostToolUse", '{"score":90}');
		expect(out.hookSpecificOutput.hookEventName).toBe("PostToolUse");
		expect(out.hookSpecificOutput.additionalContext).toBe('{"score":90}');
		expect(out.decision).toBeUndefined();
	});

	it("emits block decision with reason when provided", () => {
		const out = renderClaudeOutput("PostToolUse", '{"score":40}', { reason: "regressed" });
		expect(out.decision).toBe("block");
		expect(out.reason).toBe("regressed");
	});
});

describe("Claude hook output per event", () => {
	let root: string;
	let output: string;
	const deps = (input: object) => ({
		stdin: async () => JSON.stringify({ cwd: root, ...input }),
		write: (text: string) => {
			output += text;
		},
	});

	beforeEach(() => {
		output = "";
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "aislop-claude-hook-")));
		fs.mkdirSync(path.join(root, ".git"));
		fs.writeFileSync(path.join(root, "app.py"), "def run():\n    return 1\n");
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it("names the Stop event when the quality gate blocks", async () => {
		await captureBaseline(root);
		const file = path.join(root, "app.py");
		fs.writeFileSync(file, "def run():\n    try:\n        return 1\n    except:\n        pass\n");
		appendSessionFiles(root, [file]);

		await runClaudeStopHook(deps({}));

		const parsed = JSON.parse(output);
		expect(parsed.decision).toBe("block");
		expect(parsed.hookSpecificOutput.hookEventName).toBe("Stop");
	});

	it("sends a user message without event output when a watched file changes", async () => {
		await runClaudeFileChangedHook(deps({ file_path: path.join(root, "package.json") }));

		const parsed = JSON.parse(output);
		expect(parsed.hookSpecificOutput).toBeUndefined();
		expect(parsed.systemMessage).toContain("package.json");
	});
});
