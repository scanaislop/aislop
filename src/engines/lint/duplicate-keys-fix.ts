import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { Diagnostic } from "../types.js";

const JS_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

interface DuplicateKey {
	key: string;
	line: number;
}

interface TextRange {
	start: number;
	end: number;
}

interface TextEdit extends TextRange {
	text: string;
}

// Dropping or moving an initializer is only safe when evaluating it has no effect. Even a bare
// name can throw or run a getter, so names do not count.
const isInert = (node: ts.Expression): boolean => {
	if (ts.isObjectLiteralExpression(node)) {
		return node.properties.every(
			(property) =>
				ts.isPropertyAssignment(property) &&
				!ts.isComputedPropertyName(property.name) &&
				isInert(property.initializer),
		);
	}
	if (ts.isArrayLiteralExpression(node)) return node.elements.every(isInert);
	if (ts.isPrefixUnaryExpression(node)) return ts.isNumericLiteral(node.operand);
	return (
		ts.isLiteralExpression(node) ||
		ts.isArrowFunction(node) ||
		ts.isFunctionExpression(node) ||
		node.kind === ts.SyntaxKind.TrueKeyword ||
		node.kind === ts.SyntaxKind.FalseKeyword ||
		node.kind === ts.SyntaxKind.NullKeyword
	);
};

const keyOf = (property: ts.ObjectLiteralElementLike): string | null => {
	const { name } = property;
	if (!name || (!ts.isIdentifier(name) && !ts.isStringLiteral(name) && !ts.isNumericLiteral(name)))
		return null;
	return name.text;
};

// Covers the property and its comma, plus the whole line when nothing else is on it.
const propertyRange = (
	content: string,
	source: ts.SourceFile,
	siblings: ts.NodeArray<ts.ObjectLiteralElementLike>,
	property: ts.ObjectLiteralElementLike,
): TextRange => {
	const next = siblings[siblings.indexOf(property) + 1];
	const start = property.getStart(source);
	const end = next?.pos ?? (siblings.hasTrailingComma ? siblings.end : property.end);
	const lineStart = content.lastIndexOf("\n", start - 1) + 1;
	const spacing = /^[ \t]*/.exec(content.slice(end))?.[0].length ?? 0;
	const lineBreak = /^\r?\n/.exec(content.slice(end + spacing))?.[0].length ?? 0;
	if (lineBreak > 0 && content.slice(lineStart, start).trim() === "") {
		return { start: lineStart, end: end + spacing + lineBreak };
	}
	return { start, end: lineBreak > 0 ? end : end + spacing };
};

const editsForKey = (
	content: string,
	source: ts.SourceFile,
	siblings: ts.NodeArray<ts.ObjectLiteralElementLike>,
	matches: ts.ObjectLiteralElementLike[],
): TextEdit[] => {
	// A data value between a getter and a setter resets the pair, so mixed groups stay.
	if (matches.some(ts.isAccessor)) return [];
	const remove = (property: ts.ObjectLiteralElementLike): TextEdit => ({
		...propertyRange(content, source, siblings, property),
		text: "",
	});
	const values = matches.filter(ts.isPropertyAssignment);
	const inert = values.filter((property) => isInert(property.initializer));
	const last = matches[matches.length - 1];
	const start = siblings.indexOf(matches[0]);
	const end = siblings.indexOf(last);
	const adjacent = end - start === matches.length - 1;
	// The last value is the one that takes effect, so earlier ones go.
	if (adjacent) return inert.filter((property) => property !== last).map(remove);

	// The key keeps its first position in the object, so the last value moves there.
	if (inert.length !== matches.length) return [];
	// A spread or computed property could overwrite the key if its final value moves earlier.
	for (let i = start + 1; i < end; i++) {
		if (keyOf(siblings[i]) === null) return [];
	}
	const first = inert[0].initializer;
	const effective = inert[inert.length - 1].initializer;
	return [
		{ start: first.getStart(source), end: first.end, text: effective.getText(source) },
		...inert.slice(1).map(remove),
	];
};

const collectEdits = (
	content: string,
	source: ts.SourceFile,
	duplicates: DuplicateKey[],
): TextEdit[] => {
	const edits: TextEdit[] = [];
	const lineOf = (node: ts.Node): number =>
		source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

	const visit = (node: ts.Node): void => {
		if (ts.isObjectLiteralExpression(node)) {
			const groups = new Map<string, ts.ObjectLiteralElementLike[]>();
			for (const { key, line } of duplicates) {
				const matches = node.properties.filter((property) => keyOf(property) === key);
				if (matches.length < 2 || !matches.some((property) => lineOf(property) === line)) continue;
				groups.set(key, matches);
			}
			const own = [...groups.values()].flatMap((matches) =>
				editsForKey(content, source, node.properties, matches),
			);
			edits.push(...own);
			// Edits inside a value that moves would overlap, so they wait for the next run.
			if (own.length > 0) return;
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return edits;
};

export const removeDuplicateKeys = (rootDirectory: string, diagnostics: Diagnostic[]): void => {
	const byFile = new Map<string, DuplicateKey[]>();
	for (const diagnostic of diagnostics) {
		const key = diagnostic.message.match(/Duplicate key '([^']+)'/)?.[1];
		if (key === undefined) continue;
		const filePath = path.resolve(rootDirectory, diagnostic.filePath);
		if (!JS_EXTENSIONS.has(path.extname(filePath))) continue;
		byFile.set(filePath, [...(byFile.get(filePath) ?? []), { key, line: diagnostic.line }]);
	}

	for (const [filePath, duplicates] of byFile) {
		if (!fs.existsSync(filePath)) continue;
		const content = fs.readFileSync(filePath, "utf-8");
		const source = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);
		const edits = collectEdits(content, source, duplicates).sort((a, b) => b.start - a.start);
		if (edits.length === 0) continue;

		let next = content;
		for (const { start, end, text } of edits) {
			next = next.slice(0, start) + text + next.slice(end);
		}
		fs.writeFileSync(filePath, next);
	}
};
