import { maskBlood } from "./source-masker-blood.js";
import { maskCSharp, maskCStyle } from "./source-masker-cstyle.js";
import { maskJava } from "./source-masker-java.js";
import { maskRust } from "./source-masker-rust.js";
import { maskScala } from "./source-masker-scala.js";
import { maskSimple } from "./source-masker-simple.js";
import { consumeQuotedString } from "./string-literals.js";

type LangFamily =
	"js" | "py" | "rb" | "php" | "csharp" | "java" | "scala" | "cstyle" | "rust" | "blood" | "none";

const JS_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const PY_EXTS = new Set([".py"]);
const RB_EXTS = new Set([".rb"]);
const PHP_EXTS = new Set([".php"]);
// C# needs its own scanner: verbatim and raw string literals delimit their
// bodies differently from the generic quoted-string form, and getting the end
// of one wrong leaves its contents visible as code.
const CSHARP_EXTS = new Set([".cs"]);
const JAVA_EXTS = new Set([".java"]);
// Scala needs its own scanner: block comments nest, triple-quoted strings
// have no escapes, and apostrophes are often symbol literals, not chars.
const SCALA_EXTS = new Set([".scala", ".sc"]);
// C and C++ (including headers) share C-style string and character literals
// and `//` + `/* */` comments, so the cstyle masker handles them.
const CPP_EXTS = new Set([".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp", ".hxx"]);
const C_STYLE_COMMENT_EXTS = new Set([".go"]);
// Rust lifetimes (`'a`) would open a char literal in the cstyle masker.
const RUST_EXTS = new Set([".rs"]);

const familyForExt = (ext: string): LangFamily => {
	if (JS_EXTS.has(ext)) return "js";
	if (PY_EXTS.has(ext)) return "py";
	if (RB_EXTS.has(ext)) return "rb";
	if (PHP_EXTS.has(ext)) return "php";
	if (CSHARP_EXTS.has(ext)) return "csharp";
	if (JAVA_EXTS.has(ext)) return "java";
	if (SCALA_EXTS.has(ext)) return "scala";
	if (CPP_EXTS.has(ext)) return "cstyle";
	if (C_STYLE_COMMENT_EXTS.has(ext)) return "cstyle";
	if (RUST_EXTS.has(ext)) return "rust";
	if (ext === ".blood") return "blood";
	return "none";
};

const FULLY_MASKED_FAMILIES = new Set<LangFamily>([
	"js",
	"py",
	"csharp",
	"java",
	"cstyle",
	"rust",
	"blood",
	"scala",
]);

export const masksAllMultilineLiterals = (ext: string): boolean =>
	FULLY_MASKED_FAMILIES.has(familyForExt(ext));

export const maskStringsAndComments = (content: string, ext: string): string => {
	const family = familyForExt(ext);
	if (family === "none") return content;
	if (family === "js") return maskJs(content, true);
	if (family === "csharp") return maskCSharp(content, true);
	if (family === "java") return maskJava(content, true);
	if (family === "scala") return maskScala(content, true);
	if (family === "cstyle") return maskCStyle(content, true);
	if (family === "rust") return maskRust(content, true);
	if (family === "blood") return maskBlood(content, "both");
	return maskSimple(content, family, true);
};

// Mask comment bodies only; string and template contents stay readable.
export const maskComments = (content: string, ext: string): string => {
	const family = familyForExt(ext);
	if (family === "none") return content;
	if (family === "js") return maskJs(content, false);
	if (family === "csharp") return maskCSharp(content, false);
	if (family === "java") return maskJava(content, false);
	if (family === "scala") return maskScala(content, false);
	if (family === "cstyle") return maskCStyle(content, false);
	if (family === "rust") return maskRust(content, false);
	if (family === "blood") return maskBlood(content, "comments");
	return maskSimple(content, family, false);
};

interface MaskHandler {
	handled: boolean;
	nextI: number;
}

const handleQuotesAndComments = (
	content: string,
	i: number,
	tplStack: number[],
	mask: (start: number, end: number) => void,
	maskStrings: boolean,
): MaskHandler => {
	const len = content.length;
	const c = content[i];
	const next = content[i + 1];
	if (c === '"' || c === "'") {
		const strStart = i;
		const end = consumeQuotedString(content, i, c);
		if (maskStrings) mask(strStart + 1, end - 1);
		return { handled: true, nextI: end };
	}
	if (c === "`") {
		const scan = consumeTemplateString(content, i + 1);
		if (maskStrings) mask(i + 1, scan.maskEnd);
		if (scan.openedInterp) tplStack.push(0);
		return { handled: true, nextI: scan.resumeAt };
	}
	if (c === "/" && next === "/") {
		const strStart = i;
		let k = i;
		while (k < len && content[k] !== "\n") k++;
		mask(strStart, k);
		return { handled: true, nextI: k };
	}
	if (c === "/" && next === "*") {
		const strStart = i;
		let k = i + 2;
		while (k < len - 1 && !(content[k] === "*" && content[k + 1] === "/")) k++;
		if (k < len - 1) k += 2;
		mask(strStart, k);
		return { handled: true, nextI: k };
	}
	return { handled: false, nextI: i };
};

const REGEX_PRECEDING_KEYWORDS = new Set([
	"return",
	"typeof",
	"instanceof",
	"in",
	"of",
	"new",
	"delete",
	"void",
	"do",
	"else",
	"yield",
	"await",
	"case",
	"throw",
]);

const regexAllowedAt = (content: string, slashIndex: number): boolean => {
	let p = slashIndex - 1;
	while (
		p >= 0 &&
		(content[p] === " " || content[p] === "\t" || content[p] === "\n" || content[p] === "\r")
	) {
		p--;
	}
	if (p < 0) return true;
	const ch = content[p];
	// A JSX closing tag can otherwise consume everything up to the next closing slash.
	if (
		ch === "<" &&
		p === slashIndex - 1 &&
		/^\/(?:>|[A-Za-z_$][\w.$:-]*\s*>)/.test(content.slice(slashIndex))
	) {
		return false;
	}
	if (ch === ")" || ch === "]" || ch === "}" || ch === '"' || ch === "'" || ch === "`") {
		return false;
	}
	if (/[A-Za-z0-9_$]/.test(ch)) {
		let w = p;
		while (w >= 0 && /[A-Za-z0-9_$]/.test(content[w])) w--;
		return REGEX_PRECEDING_KEYWORDS.has(content.slice(w + 1, p + 1));
	}
	return true;
};

const consumeRegex = (content: string, start: number): number => {
	const len = content.length;
	let i = start + 1;
	let inClass = false;
	while (i < len) {
		const c = content[i];
		if (c === "\\") {
			i += 2;
			continue;
		}
		if (c === "\n") return -1;
		if (c === "[") inClass = true;
		else if (c === "]") inClass = false;
		else if (c === "/" && !inClass) {
			i++;
			while (i < len && /[a-z]/i.test(content[i])) i++;
			return i;
		}
		i++;
	}
	return -1;
};

const maskJs = (content: string, maskStrings: boolean): string => {
	const out = content.split("");
	const len = content.length;
	const tplStack: number[] = [];
	let i = 0;

	const mask = (start: number, end: number) => {
		for (let k = start; k < end; k++) {
			if (out[k] !== "\n") out[k] = " ";
		}
	};

	while (i < len) {
		const c = content[i];

		if (tplStack.length > 0) {
			if (c === "{") {
				tplStack[tplStack.length - 1]++;
				i++;
				continue;
			}
			if (c === "}") {
				const depth = tplStack[tplStack.length - 1];
				if (depth === 0) {
					tplStack.pop();
					const scan = consumeTemplateString(content, i + 1);
					if (maskStrings) mask(i + 1, scan.maskEnd);
					if (scan.openedInterp) tplStack.push(0);
					i = scan.resumeAt;
					continue;
				}
				tplStack[tplStack.length - 1]--;
				i++;
				continue;
			}
		}

		if (
			c === "/" &&
			content[i + 1] !== "/" &&
			content[i + 1] !== "*" &&
			regexAllowedAt(content, i)
		) {
			const regexEnd = consumeRegex(content, i);
			if (regexEnd !== -1) {
				// A regex body can contain braces and quotes; blank it like a string
				// so structural passes over the masked text never see them.
				if (maskStrings) mask(i + 1, regexEnd);
				i = regexEnd;
				continue;
			}
		}

		const handled = handleQuotesAndComments(content, i, tplStack, mask, maskStrings);
		if (handled.handled) {
			i = handled.nextI;
			continue;
		}

		i++;
	}

	return out.join("");
};

interface TemplateScan {
	maskEnd: number;
	resumeAt: number;
	openedInterp: boolean;
}

const consumeTemplateString = (content: string, start: number): TemplateScan => {
	const len = content.length;
	let i = start;
	while (i < len) {
		const c = content[i];
		if (c === "\\" && i + 1 < len) {
			i += 2;
			continue;
		}
		if (c === "`") return { maskEnd: i, resumeAt: i + 1, openedInterp: false };
		if (c === "$" && content[i + 1] === "{") {
			return { maskEnd: i, resumeAt: i + 2, openedInterp: true };
		}
		i++;
	}
	return { maskEnd: i, resumeAt: i, openedInterp: false };
};
