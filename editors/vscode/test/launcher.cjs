const assert = require("node:assert/strict");
const { test } = require("node:test");
const { windowsEntry } = require("../out/launcher.js");

for (const [shim, entry] of [
	["C:/Program Files/node/aislop.cmd", "C:/Program Files/node/node_modules/aislop/dist/cli.js"],
	["C:/repo/node_modules/.bin/aislop.cmd", "C:/repo/node_modules/@scanaislop/aislop/dist/cli.js"],
]) {
	test(shim, () => {
		const expected = entry.replaceAll("/", "\\");
		assert.equal(windowsEntry(shim, (file) => file === expected), expected);
		assert.equal(windowsEntry(shim, () => false), undefined);
	});
}
