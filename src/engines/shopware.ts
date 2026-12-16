import path from "node:path";

// Shopware loads these two extension trees into different host applications.
const EXTENSION_PATH =
	/(?:^|\/)Resources\/(?:app\/(administration|storefront)\/src|public\/(administration|storefront))\//;
const ADMIN_MODULES = new Set([
	"vue",
	"vue-router",
	"vue-i18n",
	"shopware:utils",
	"shopware:data",
	"shopware:composables",
	"shopware:mixins",
	"shopware:stores",
]);

const extensionPath = (file: string, root: string) => {
	const relative = path.isAbsolute(file) ? path.relative(root, file) : file;
	const normalized = path.posix.normalize(relative.replaceAll("\\", "/"));
	return normalized.startsWith("../") ? null : EXTENSION_PATH.exec(normalized);
};

export const isShopwareGlobal = (name: string, file: string, root: string): boolean => {
	if (name !== "Shopware" && name !== "PluginManager" && name !== "PluginBaseClass") return false;
	const match = extensionPath(file, root);
	const host = match?.[1] ?? match?.[2];
	return host === (name === "Shopware" ? "administration" : "storefront");
};

export const isShopwareImport = (spec: string, file: string, root: string): boolean => {
	const alias =
		spec.startsWith("src/") &&
		spec.split("/").every((part) => part && part !== ".." && part !== ".");
	if (!alias && !ADMIN_MODULES.has(spec)) return false;
	const source = extensionPath(file, root)?.[1];
	return source === "administration" || (source === "storefront" && alias);
};
