import path from "node:path";
import { safeProjectFilePath } from "../../utils/project-path-safety.js";
import { readJsoncFile } from "../../utils/read-jsonc.js";
import { type AliasMatcher, buildAliasMatcher } from "./js-alias-matcher.js";
import { hasValidPackageImportTarget } from "./js-import-alias-targets.js";

export const collectPackageJsonImportMatchers = (
	packagePath: string,
	matchers: AliasMatcher[],
	rootDirectory: string,
): void => {
	const safePath = safeProjectFilePath(packagePath, rootDirectory);
	if (!safePath) return;
	const pkg = readJsoncFile(safePath) as Record<string, unknown> | null;
	if (!pkg || typeof pkg !== "object") return;
	const imports = pkg.imports;
	if (!imports || typeof imports !== "object") return;
	const packageDirectory = path.dirname(safePath);
	for (const [key, value] of Object.entries(imports as Record<string, unknown>)) {
		if (key === "#" || key.startsWith("#/") || !key.startsWith("#")) continue;
		if (!hasValidPackageImportTarget(value, packageDirectory, rootDirectory)) continue;
		matchers.push(buildAliasMatcher(key, packageDirectory));
	}
};
