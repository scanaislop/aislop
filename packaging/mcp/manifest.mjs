import { readFileSync } from "node:fs";

const { name, mcpName, version } = JSON.parse(
	readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
const manifest = {
	...JSON.parse(readFileSync(new URL("./server-base.json", import.meta.url), "utf8")),
	name: mcpName,
	version,
	packages: [
		{
			registryType: "npm",
			identifier: name,
			version,
			transport: { type: "stdio" },
			packageArguments: [{ type: "positional", value: "mcp" }],
		},
	],
};
process.stdout.write(JSON.stringify(manifest, null, 2) + "\n");
