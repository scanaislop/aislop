import { rawStringAt } from "./source-masker-rust.js";

type Frame =
	{ kind: "literal"; delimiter: string; interpolated: boolean } | { kind: "hole"; depth: number };

// Keep delimiters so that a literal-only function never looks empty. Work in UTF-16
// indices like the other maskers, including for non-BMP characters in comments.
export const maskBlood = (text: string, mask: "comments" | "strings" | "both"): string => {
	const out = text.split("");
	const frames: Frame[] = [];
	let i = 0;
	const skip = (end: number, kind: "comments" | "strings") => {
		if (mask === "both" || mask === kind) {
			for (; i < end; i++) {
				if (text[i] !== "\n" && text[i] !== "\r") out[i] = " ";
			}
		} else i = end;
	};

	while (i < text.length) {
		const frame = frames.at(-1);
		const c = text[i];
		if (frame?.kind === "literal") {
			if (text.startsWith(frame.delimiter, i)) {
				i += frame.delimiter.length;
				frames.pop();
			} else if (c === "\\" || (frame.interpolated && text.startsWith("$$", i))) {
				skip(Math.min(i + 2, text.length), "strings");
			} else if (frame.interpolated && text.startsWith("${", i)) {
				skip(i + 2, "strings");
				frames.push({ kind: "hole", depth: 1 });
			} else if (frame.interpolated && c === "$" && /[A-Za-z_]/.test(text[i + 1] ?? "")) {
				skip(i + 1, "strings");
				while (i < text.length && /\w/.test(text[i])) i++;
			} else skip(i + 1, "strings");
			continue;
		}

		if (text.startsWith("//", i) || (i === 0 && text.startsWith("#!"))) {
			let end = i + 2;
			while (end < text.length && text[end] !== "\n" && text[end] !== "\r") end++;
			skip(end, "comments");
			continue;
		}
		const atWord = i === 0 || !/\w/.test(text[i - 1]);
		if (atWord && c === "r") {
			const raw = rawStringAt(text, i);
			if (raw) {
				i = raw.bodyStart;
				skip(raw.bodyEnd, "strings");
				i = raw.resumeAt;
				continue;
			}
			// An escaped identifier like r#r is not a raw prefix on the next quote.
			if (text[i + 1] === "#" && /[A-Za-z_]/.test(text[i + 2] ?? "")) {
				i += 3;
				while (i < text.length && /\w/.test(text[i])) i++;
				continue;
			}
		}
		if (atWord && (c === "b" || c === "c") && text[i + 1] === '"') {
			frames.push({ kind: "literal", delimiter: '"', interpolated: false });
			i += 2;
			continue;
		}
		if (c === '"' || c === "'") {
			const delimiter = text.startsWith('"""', i) ? '"""' : c;
			frames.push({ kind: "literal", delimiter, interpolated: c === '"' });
			i += delimiter.length;
			continue;
		}
		if (frame && c === "{") frame.depth++;
		if (frame && c === "}" && --frame.depth === 0) {
			frames.pop();
			skip(i + 1, "strings");
		} else i++;
	}
	return out.join("");
};
