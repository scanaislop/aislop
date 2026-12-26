import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineContext } from "../src/engines/types.js";

vi.mock("../src/engines/ai-slop/unused-css.js", () => ({
	detectUnusedCss: async () => {
		throw new Error("stylesheet could not be read");
	},
}));

const { aiSlopEngine } = await import("../src/engines/ai-slop/index.js");

let root: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-check-failure-"));
	fs.writeFileSync(path.join(root, "app.ts"), 'import { join } from "node:path";\n\nrun();\n');
});

afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

describe("ai-slop engine when one check throws", () => {
	it("reports the failure and keeps the other findings", async () => {
		const context: EngineContext = {
			rootDirectory: root,
			languages: ["typescript"],
			frameworks: [],
			installedTools: {},
			config: {
				quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
				security: { audit: false, auditTimeout: 0 },
				lint: { typecheck: false, expoDoctor: false },
			},
		};

		const result = await aiSlopEngine.run(context);

		expect(result.failed).toBe(true);
		expect(result.skipped).toBe(false);
		expect(result.skipReason).toContain("stylesheet could not be read");
		expect(result.diagnostics.map((d) => d.rule)).toContain("ai-slop/unused-import");
	});
});
