import { win32 } from "node:path";

// npm creates command shims on Windows. Invoke the installed JS directly without a shell.
export const windowsEntry = (shim: string, exists: (file: string) => boolean): string | undefined => {
	const dir = win32.dirname(shim);
	const root = win32.basename(dir) === ".bin" ? win32.dirname(dir) : win32.join(dir, "node_modules");
	return ["aislop", "@scanaislop/aislop"]
		.map((name) => win32.join(root, name, "dist", "cli.js"))
		.find(exists);
};
