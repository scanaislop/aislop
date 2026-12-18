import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

it.runIf(process.platform !== "win32")("only opts into strict coverage when requested", () => {
	const action = parse(fs.readFileSync("action.yml", "utf8"));
	const step = action.runs.steps.find((item: { run?: string }) => item.run);
	expect(step.env.AISLOP_STRICT_COVERAGE).toBe("${{ inputs.strict-coverage }}");
	for (const enabled of [action.inputs["strict-coverage"].default, "true"]) {
		const result = spawnSync("bash", ["-c", 'npm() { printf "%s\\n" "$@"; }\n' + step.run], {
			encoding: "utf8",
			env: {
				...process.env,
				GITHUB_ACTION_PATH: process.cwd(),
				GITHUB_WORKSPACE: process.cwd(),
				AISLOP_DIR: "project with spaces",
				AISLOP_VERSION_INPUT: "0.25.0",
				AISLOP_STRICT_COVERAGE: enabled,
			},
		});
		expect(result.status).toBe(0);
		expect(result.stdout.split("\n")).toContain(process.cwd() + "/project with spaces");
		expect(result.stdout.includes("--strict-coverage")).toBe(enabled === "true");
	}
});
