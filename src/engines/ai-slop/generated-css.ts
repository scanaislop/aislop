import path from "node:path";

export const DOCSY_CLASSES = new Set([
	"td-404",
	"td-breadcrumbs",
	"td-breadcrumbs__single",
	"td-default",
	"td-main",
	"td-outer",
	"td-sidebar-nav__section",
	"td-sidebar-toc",
]);

export const collectIntegrationClasses = (
	filePath: string,
	content: string,
	generated: Set<string>,
) => {
	if (/^docusaurus\.config\.[cm]?[jt]s$/.test(path.basename(filePath))) {
		for (const name of [
			"navbar-sidebar",
			"navbar-sidebar__items",
			"navbar-sidebar__item",
			"navbar-sidebar__brand",
			"theme-doc-sidebar-container",
			"menu__link--sublist-caret",
			"prism-code",
			"table-of-contents__link",
			"table-of-contents__link--active",
		])
			generated.add(name);
		if (content.includes("@docusaurus/theme-mermaid"))
			generated.add("docusaurus-mermaid-container");
	}
	if (/\bdocsearch\s*\(/.test(content) && content.includes("docsearch.js@2")) {
		for (const name of ["ds-cursor", "ds-dropdown-menu", "ds-suggestion", "ds-suggestions"])
			generated.add(name);
	}
	if (/from\s*["']dockview(?:-react)?["']/.test(content)) {
		for (const name of ["dv-dockview", "dv-inactive-tab", "dv-right-actions-container"])
			generated.add(name);
	}

	if (content.includes("classHighlighter") && /from\s*["']@lezer\/highlight["']/.test(content)) {
		for (const token of [
			"keyword",
			"string",
			"string2",
			"inserted",
			"number",
			"bool",
			"atom",
			"typeName",
			"className",
			"comment",
			"punctuation",
			"propertyName",
			"definition",
			"macroName",
			"deleted",
		])
			generated.add(`tok-${token}`);
	}
	if (/from\s*["']remark-gfm["']/.test(content)) generated.add("task-list-item");
};

// Prism emits pairs like class="token attr-name". A standalone .attr-name
// elsewhere in the stylesheet can still be unused.
const PRISM_PAIR =
	/\.token\.(?:prolog|doctype|cdata|punctuation|property|tag|boolean|number|constant|symbol|deleted|selector|attr-name|string|char|builtin|inserted|operator|entity|url|atrule|attr-value|keyword|function|class-name|regex|important|variable|comment)(?![\w-])/g;

export const omitPrismPairs = (css: string): string => css.replace(PRISM_PAIR, ".token");
