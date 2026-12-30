import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectUnusedCss } from "../src/engines/ai-slop/unused-css.js";
import type { EngineContext } from "../src/engines/types.js";

let tmpDir: string;

const writeFile = (relative: string, content: string): string => {
	const absolute = path.join(tmpDir, relative);
	fs.mkdirSync(path.dirname(absolute), { recursive: true });
	fs.writeFileSync(absolute, content, "utf-8");
	return absolute;
};

// Use a whole-root scan (no explicit `files`) so getSourceFilesWithExtras walks
// the tree and discovers both stylesheets and reference files together.
const buildContext = (): EngineContext => ({
	rootDirectory: tmpDir,
	languages: ["typescript"],
	frameworks: [],
	installedTools: {},
	config: {
		quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
		security: { audit: false, auditTimeout: 0 },
		lint: { typecheck: false },
	},
});

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-unused-css-"));
	// git ls-files is used for discovery; init a repo so the walker sees the files.
	spawnSync("git", ["init", "-q"], { cwd: tmpDir });
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

const unused = (diags: Awaited<ReturnType<typeof detectUnusedCss>>) =>
	diags.filter((d) => d.rule === "ai-slop/unused-css");

describe("ai-slop/unused-css", () => {
	it("does NOT flag a class that is defined and used in a className string", async () => {
		writeFile("src/index.css", ".card { padding: 8px; }\n");
		writeFile("src/App.tsx", `export const A = () => <div className="card" />;\n`);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(0);
	});

	it("flags a class that is defined but referenced nowhere", async () => {
		writeFile("src/index.css", ".card { padding: 8px; }\n.table-row { display: flex; }\n");
		writeFile("src/App.tsx", `export const A = () => <div className="card" />;\n`);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(1);
		const [d] = diags;
		expect(d.rule).toBe("ai-slop/unused-css");
		expect(d.severity).toBe("warning");
		expect(d.message).toContain("table-row");
		expect(d.line).toBe(2);
		expect(d.filePath).toBe("src/index.css");
	});

	it("does NOT flag a class referenced only via a dynamic/interpolated prefix (false-positive guard)", async () => {
		writeFile(
			"src/index.css",
			[".ui-toggle { color: red; }", ".ui-panel { color: blue; }", ""].join("\n"),
		);
		// The class names never appear in full — only the `ui-` prefix does, inside a
		// template literal. Conservative substring matching must spare both classes.
		writeFile(
			"src/dynamic.tsx",
			[
				"export const C = ({ kind }: { kind: string }) => (",
				"  <div className={`ui-${kind}`} />",
				");",
				"",
			].join("\n"),
		);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(0);
	});

	it("does NOT flag Tailwind-looking utility classes even when undefined elsewhere", async () => {
		writeFile(
			"src/index.css",
			[
				".flex { display: flex; }",
				".mt-4 { margin-top: 1rem; }",
				".text-red-500 { color: red; }",
				".hover\\:bg-blue-500:hover { background: blue; }",
				"",
			].join("\n"),
		);
		writeFile("src/App.tsx", `export const A = () => <div />;\n`);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(0);
	});

	it("does NOT flag classes a build step adds to generated markup", async () => {
		writeFile(
			"src/styles/code.css",
			".astro-code { overflow-x: auto; }\n.astro-j7pv25f6 { margin: 0; }\n.shiki { padding: 1rem; }\n.code-legacy { color: red; }\n",
		);
		writeFile("src/index.ts", "export const ready = true;\n");

		const names = unused(await detectUnusedCss(buildContext())).map((d) => d.message);
		expect(names).toHaveLength(1);
		expect(names[0]).toContain(".code-legacy");
	});

	it("treats cn()/clsx() argument strings as references", async () => {
		writeFile("src/index.css", ".btn-primary { color: white; }\n");
		writeFile(
			"src/Button.tsx",
			[
				`import { cn } from "./cn";`,
				`export const B = () => <button className={cn("btn-primary")} />;`,
				"",
			].join("\n"),
		);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(0);
	});

	it("counts references inside HTML files", async () => {
		writeFile("styles.css", ".hero { font-size: 2rem; }\n");
		writeFile("index.html", `<section class="hero">Hi</section>\n`);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(0);
	});

	it("does not count a class's own selector as a reference (cross-stylesheet)", async () => {
		// Two stylesheets, one defines `.lonely`, nothing uses it. The selector token
		// in its own file must not register as a reference.
		writeFile("a.css", ".lonely { color: red; }\n");
		writeFile("b.css", ".used { color: blue; }\n");
		writeFile("page.tsx", `export const P = () => <div className="used" />;\n`);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(1);
		expect(diags[0].message).toContain("lonely");
	});

	it("collects classes from grouped selectors and reports each unused one", async () => {
		writeFile("src/index.css", ".alpha,\n.beta { color: red; }\n");
		writeFile("src/App.tsx", `export const A = () => <div className="alpha" />;\n`);

		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(1);
		expect(diags[0].message).toContain("beta");
	});

	it("returns nothing when there are no stylesheets", async () => {
		writeFile("src/App.tsx", `export const A = () => <div className="card" />;\n`);
		const diags = unused(await detectUnusedCss(buildContext()));
		expect(diags).toHaveLength(0);
	});
});

it("keeps original selector lines and sees classes emitted by Ruby filters", async () => {
	writeFile(
		"theme.scss",
		"/* header\n * details\n */\n.live { color: red; }\n.dead { color: blue; }\n",
	);
	writeFile("filter.rb", `node["class"] = "live"\n`);
	expect(unused(await detectUnusedCss(buildContext()))).toMatchObject([
		{ line: 5, message: expect.stringContaining(".dead") },
	]);
});

it("recognizes Twig template references without counting comments or unrelated selectors", async () => {
	writeFile("src/styles.scss", ".cartpanel {}\n.unusedwidget {}\n.retiredlink {}\n");
	writeFile(
		"src/Resources/views/widget.html.twig",
		'<div class="cartpanel">{{ title }}</div>\n{# <a class="retiredlink"></a> #}',
	);
	const findings = unused(await detectUnusedCss(buildContext()));
	expect(findings.map((d) => d.line)).toEqual([2, 3]);
});

describe("Mintlify-generated selectors", () => {
	const schema = "https://mintlify.com/docs.json";
	const styles = ".mdx-content {}\n.card {}\n.callout {}\n.obsolete {}";

	it("uses unchanged MDX components when scanning a changed stylesheet", async () => {
		writeFile("docs.json", JSON.stringify({ $schema: schema }));
		writeFile("guide.mdx", '# Hello\n<Card title="Start" />\n<Tip>Try it</Tip>');
		const sheet = writeFile("style.css", styles);
		const findings = await detectUnusedCss({ ...buildContext(), files: [sheet] });
		expect(unused(findings).map((d) => d.line)).toEqual([4]);
	});

	it("does not exempt components absent from the docs", async () => {
		writeFile("docs.json", JSON.stringify({ $schema: schema }));
		writeFile("guide.mdx", "# Hello\n<CardGroup />");
		writeFile("style.css", styles);
		expect(unused(await detectUnusedCss(buildContext())).map((d) => d.line)).toEqual([2, 3, 4]);
	});

	it.each(["{", '{"$schema":"https://example.org/docs.json"}'])(
		"ignores unrelated config %s",
		async (config) => {
			writeFile("docs.json", config);
			writeFile("guide.mdx", "<Card /><Note />");
			writeFile("style.css", styles);
			expect(unused(await detectUnusedCss(buildContext()))).toHaveLength(4);
		},
	);
});

it("does not define classes inside negations, but keeps positive selectors and line numbers", async () => {
	writeFile(
		"style.css",
		"a:not(.excluded):not(:is(.one, .two)) {}\n:not(\n.other\n).active {}\n.excluded {}",
	);
	const findings = unused(await detectUnusedCss(buildContext()));
	expect(findings.map((d) => d.line)).toEqual([4, 5]);
});

it("handles quoted parentheses and only excludes the negated part of a selector", async () => {
	writeFile(
		"style.css",
		'.box:NOT([data-icon=")"], .hiddenIcon).selected {}\n.child:not(.skip\\() {}',
	);
	const findings = unused(await detectUnusedCss(buildContext()));
	expect(findings.map((d) => d.message.split("'")[1])).toEqual([".box", ".selected", ".child"]);
});

it("does not count a shared prefix in documentation or a sibling class as interpolation", async () => {
	writeFile("page.mdx", 'No release-blocking issues. <span className="release-ready" />');
	writeFile("ui.css", ".release-ready {}\n.release-review-unused-control {}");
	const findings = unused(await detectUnusedCss(buildContext()));
	expect(findings.map((d) => d.line)).toEqual([2]);
});

it("preserves concatenated and templated class prefixes", async () => {
	writeFile("view.js", "const label = 'release-' + status;");
	writeFile("page.html", '<div class="notice-{{ level }}"></div>');
	writeFile("ui.css", ".release-ready {}\n.notice-error {}");
	expect(unused(await detectUnusedCss(buildContext()))).toEqual([]);
});

it("recognizes Mintlify navigation and code markup without masking unused siblings", async () => {
	writeFile("docs.json", '{"$schema":"https://mintlify.com/docs.json"}');
	writeFile("page.mdx", "<CodeGroup>\n```ts\nconst n = 1;\n```\n</CodeGroup>");
	writeFile(
		"style.css",
		".text-primary {}\n.sidebar-group {}\n.code-block {}\n.code-group {}\n.code-obsolete {}",
	);
	expect(unused(await detectUnusedCss(buildContext())).map((d) => d.line)).toEqual([5]);
});

it("does not assume every Mintlify site uses code components", async () => {
	writeFile("docs.json", '{"$schema":"https://mintlify.com/docs.json"}');
	writeFile("page.mdx", "# Plain text");
	writeFile("style.css", ".code-block {}\n.code-group {}");
	expect(unused(await detectUnusedCss(buildContext()))).toHaveLength(2);
});

it("recognizes Go template references and interpolated partial class names", async () => {
	writeFile("article.html.tmpl", '<p class="article-header">');
	writeFile("list.gohtml", '<span class="list-item">');
	writeFile("icons.tsx", "const label = `aglyph-f${family}`;");
	writeFile("icons.css", ".article-header {}\n.list-item {}\n.aglyph-f7 {}\n.aglyph-old {}");
	expect(unused(await detectUnusedCss(buildContext())).map((d) => d.line)).toEqual([4]);
});

it.each([false, true])(
	"checks generated component classes with integrations enabled = %s",
	async (enabled) => {
		writeFile(
			"app.css",
			".navbar-sidebar {}\n.dv-inactive-tab {}\n.ds-cursor {}\n.navbar-obsolete {}",
		);
		if (!enabled) {
			expect(unused(await detectUnusedCss(buildContext()))).toHaveLength(4);
			return;
		}
		writeFile("docusaurus.config.ts", "export default {}");
		writeFile("app.tsx", 'import { DockviewReact } from "dockview-react";');
		writeFile(
			"search.html",
			'<script src="/docsearch.js@2"></script><script>docsearch({})</script>',
		);
		expect(unused(await detectUnusedCss(buildContext())).map((d) => d.line)).toEqual([4]);
	},
);

it("scopes Docsy to its Hugo site and retains unrelated theme and token classes", async () => {
	writeFile("docs/hugo.yaml", "module:\n  imports:\n    - path: github.com/google/docsy");
	writeFile("docs/theme.scss", ".td-main {}\n.td-unused {}");
	writeFile(
		"app.ts",
		"import {classHighlighter} from '@lezer/highlight';\nimport remarkGfm from 'remark-gfm';",
	);
	writeFile("app.css", ".td-main {}\n.tok-keyword {}\n.tok-obsolete {}\n.task-list-item {}");
	const hits = unused(await detectUnusedCss(buildContext()));
	expect(hits.map((d) => [d.filePath, d.line]).sort()).toEqual([
		["app.css", 1],
		["app.css", 3],
		["docs/theme.scss", 2],
	]);
});

describe("runtime HTML in Sass views", () => {
	const view = "this.addClass(`_${this.doc.type}`);\nthis.html(content);";
	it("limits generated descendants to the registered view and its direct placeholder", async () => {
		writeFile("model.rb", "self.type = 'guide'");
		writeFile("view.js", view);
		const style = writeFile(
			"_guide.scss",
			[
				"@use 'base';",
				"%article { .remote-title {} }",
				"%other { .old-note {} }",
				"._guide {",
				" @extend %article;",
				' .rendered { content: "}"; } // }',
				" .nested { .remote-code {} }",
				"}",
				".unused-footer {}",
				".rendered {}",
			].join("\n"),
		);
		const hits = unused(await detectUnusedCss({ ...buildContext(), files: [style] }));
		expect(hits.map((d) => d.line)).toEqual([3, 9, 10]);
	});
	it.each([
		["unregistered type", view, "self.type = 'other'"],
		["different property", view, "self.kind = 'guide'"],
		["different receiver", view.replace("this.html", "other.html"), "self.type = 'guide'"],
		["no inserted HTML", view.split(";")[0], "self.type = 'guide'"],
	])("keeps local classes for %s", async (_, code, model) => {
		writeFile("view.js", code);
		writeFile("model.rb", model);
		writeFile("_guide.scss", "._guide { .local-unused {} }");
		expect(
			unused(await detectUnusedCss(buildContext())).some((d) =>
				d.message.includes(".local-unused"),
			),
		).toBe(true);
	});
});

it("ignores HTML error responses saved as stylesheets for definitions and references", async () => {
	writeFile(
		"bad.css",
		'<!DOCTYPE html><html><script>const x = arr.length-1;</script><div class="unused-only">',
	);
	writeFile("app.css", ".unused-only {}");
	expect(unused(await detectUnusedCss(buildContext())).map((d) => d.filePath)).toEqual(["app.css"]);
});

it.each([true, false])(
	"checks Prism compound selectors with highlighting enabled = %s",
	async (active) => {
		writeFile("app.js", active ? "Prism.highlightElement(el);" : "const name='Prism';");
		writeFile(
			"style.css",
			".token.attr-name {}\n.token.prolog {}\n.token.attr-name-old {}\n.attr-name {}",
		);
		writeFile("index.html", '<span class="token"></span>');
		const hits = unused(await detectUnusedCss(buildContext()));
		expect(hits.map((d) => d.line)).toEqual(active ? [3, 4] : [1, 2, 3]);
	},
);

it("preserves PHP template class prefixes without protecting static siblings", async () => {
	writeFile(
		"view.php",
		'<div class="status-<?= $status ?> badge-v<?php echo $version; ?> notice-ready"></div>',
	);
	writeFile("ui.css", ".status-success {}\n.badge-v2 {}\n.notice-old {}\n.badge-old {}");
	expect(unused(await detectUnusedCss(buildContext())).map((d) => d.line)).toEqual([3, 4]);
});
