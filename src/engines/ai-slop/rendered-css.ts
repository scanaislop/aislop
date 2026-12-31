import path from "node:path";

// A view can assign a class from the document type and then insert remote HTML.
// Require both operations on the same receiver, not just an interpolated class.
const RENDERED_VIEW =
	/^[ \t]*([\w$]+)\.addClass\(\s*`([a-zA-Z_-][\w-]*)\$\{(?:[\w$]+\.)*([\w$]+)\}`\s*\)\s*;?\s*\}?\s*\1\.html\(\s*[\w$.]+\s*\)/gm;

const addValue = (map: Map<string, Set<string>>, key: string, value: string): void => {
	const values = map.get(key) ?? new Set<string>();
	values.add(value);
	map.set(key, values);
};

// An interpolation such as "_${doc.type}" is too broad on its own. Pair it
// with literal model assignments to the same field before resolving a wrapper.
export class RenderedViews {
	private patterns = new Map<string, Set<string>>();
	private values = new Map<string, Set<string>>();

	collect(source: string, file: string): void {
		if (/\.[cm]?[jt]sx?$/.test(file) && source.includes(".addClass(")) {
			for (const m of source.matchAll(RENDERED_VIEW)) addValue(this.patterns, m[2], m[3]);
		}
		if (!/\.(?:rb|[cm]?[jt]sx?)$/.test(file)) return;
		for (const m of source.matchAll(/^\s*(?:self|this)\.([\w$]+)\s*=\s*["']([\w-]+)["']/gm)) {
			addValue(this.values, m[1], m[2]);
		}
	}

	matches(name: string): boolean {
		for (const [prefix, fields] of this.patterns) {
			if (!name.startsWith(prefix)) continue;
			for (const field of fields) {
				if (this.values.get(field)?.has(name.slice(prefix.length))) return true;
			}
		}
		return false;
	}
}

const QUOTED_OR_COMMENT = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*/g;

interface Scope {
	selector: string;
	start: number;
	end: number;
}

// Limit the exception to a single top-level class or Sass placeholder.
// Strings and line comments may contain braces that do not close a rule.
const scopes = (css: string): Scope[] => {
	const result: Scope[] = [];
	let depth = 0;
	let current: Omit<Scope, "end"> | undefined;
	let boundary = 0;
	const masked = css.replace(QUOTED_OR_COMMENT, (token) => " ".repeat(token.length));
	for (const token of masked.matchAll(/[{};]/g)) {
		const symbol = token[0];
		if (symbol === "{") {
			if (depth++ === 0) {
				const selector = masked.slice(boundary, token.index).trim();
				if (/^[.%][\w-]+$/.test(selector))
					current = { selector, start: masked.lastIndexOf(selector, token.index) };
			}
		} else if (symbol === "}" && depth > 0) {
			if (--depth === 0) {
				if (current) result.push({ ...current, end: token.index + 1 });
				current = undefined;
				boundary = token.index + 1;
			}
		} else if (symbol === ";" && depth === 0) boundary = token.index + 1;
	}
	return result;
};

export const omitRenderedView = (css: string, file: string, views: RenderedViews): string => {
	if (!file.endsWith(".scss")) return css;
	const name = path.basename(file, ".scss");
	if (!views.matches(name)) return css;
	const rules = scopes(css);
	const hidden = new Set([`.${name}`]);
	for (const rule of rules) {
		if (rule.selector !== `.${name}`) continue;
		const body = css.slice(rule.start, rule.end).replace(QUOTED_OR_COMMENT, " ");
		for (const match of body.matchAll(/@extend\s+(%[\w-]+)\s*;/g)) hidden.add(match[1]);
	}
	let start = 0;
	const parts: string[] = [];
	for (const rule of rules) {
		if (!hidden.has(rule.selector)) continue;
		parts.push(
			css.slice(start, rule.start),
			css.slice(rule.start, rule.end).replace(/[^\n]/g, " "),
		);
		start = rule.end;
	}
	return parts.join("") + css.slice(start);
};
