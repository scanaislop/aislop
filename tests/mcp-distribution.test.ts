import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, it } from "vitest";

it("runs scan, fix and rescan with the registry arguments offline", async () => {
	const manifest = JSON.parse(
		execFileSync(process.execPath, ["packaging/mcp/manifest.mjs"], { encoding: "utf8" }),
	);
	const [pkg] = manifest.packages;
	expect(pkg.identifier).toBe("aislop");
	expect(pkg.version).toBe(manifest.version);
	const client = new Client({ name: "distribution-test", version: "1.0.0" });
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "aislop registry "));
	const file = path.join(cwd, "demo.ts");
	const transport = new StdioClientTransport({
		cwd,
		command: process.execPath,
		args: [path.resolve("dist/cli.js"), pkg.packageArguments[0].value],
		env: { AISLOP_NO_TELEMETRY: "1", npm_config_offline: "true" },
	});
	try {
		fs.writeFileSync(file, 'import path from "node:path";\nexport const answer = 42;\n');
		await client.connect(transport);
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name)).toEqual(
			expect.arrayContaining(["aislop_scan", "aislop_fix", "aislop_why", "aislop_baseline"]),
		);
		const call = async (name: string) => {
			const result = await client.callTool({ name, arguments: {} });
			expect(result.isError).not.toBe(true);
			const [first] = result.content;
			if (first.type !== "text") throw new Error("Expected a JSON text result");
			return JSON.parse(first.text);
		};
		expect((await call("aislop_scan")).counts.total).toBeGreaterThan(0);
		expect(await call("aislop_fix")).toMatchObject({ ok: true, remaining: 0 });
		expect(fs.readFileSync(file, "utf8")).not.toContain("import path");
		expect((await call("aislop_scan")).counts.total).toBe(0);
	} finally {
		await client.close();
		fs.rmSync(cwd, { recursive: true, force: true });
	}
}, 60000);
