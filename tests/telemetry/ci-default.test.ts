import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CI_ENV_KEYS } from "../../src/telemetry/env.js";

let root: string;
let home: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-ci-telemetry-"));
	home = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-ci-telemetry-home-"));
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
	fs.rmSync(home, { recursive: true, force: true });
});

const writeConfig = (content: string): void => {
	fs.mkdirSync(path.join(root, ".aislop"));
	fs.writeFileSync(path.join(root, ".aislop", "config.yml"), content);
};

const emitsTelemetry = (ciEnv: NodeJS.ProcessEnv): boolean => {
	const env: NodeJS.ProcessEnv = { ...process.env };
	for (const key of [...CI_ENV_KEYS, "AISLOP_NO_TELEMETRY", "DO_NOT_TRACK", "XDG_STATE_HOME"]) {
		delete env[key];
	}
	const result = spawnSync(process.execPath, [path.resolve("dist/cli.js"), "rules"], {
		cwd: root,
		encoding: "utf8",
		env: {
			...env,
			HOME: home,
			USERPROFILE: home,
			AISLOP_TELEMETRY_DEBUG: "1",
			AISLOP_TELEMETRY_DRY_RUN: "1",
			AISLOP_NO_UPDATE_NOTIFIER: "1",
			...ciEnv,
		},
	});
	expect(result.error).toBeUndefined();
	expect(result.status).toBe(0);
	return result.stderr.includes("[telemetry]");
};

describe("CLI telemetry in CI", () => {
	it("is off by default in CI and on locally when there is no config", () => {
		expect(emitsTelemetry({ CI: "true" })).toBe(false);
		expect(emitsTelemetry({ TF_BUILD: "True" })).toBe(false);
		expect(emitsTelemetry({})).toBe(true);
	});

	it.each(["version: 1\n", "telemetry: {}\n"])(
		"is off in CI when the config leaves telemetry.enabled unset (%j)",
		(config) => {
			writeConfig(config);
			expect(emitsTelemetry({ CI: "true" })).toBe(false);
			expect(emitsTelemetry({})).toBe(true);
		},
	);

	it("stays on in CI with an explicit opt-in", () => {
		writeConfig("telemetry:\n  enabled: true\n");
		expect(emitsTelemetry({ CI: "true" })).toBe(true);
	});

	it("is off everywhere with an explicit opt-out", () => {
		writeConfig("telemetry:\n  enabled: false\n");
		expect(emitsTelemetry({ CI: "true" })).toBe(false);
		expect(emitsTelemetry({})).toBe(false);
	});
});
