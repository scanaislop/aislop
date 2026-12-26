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

// Dropping an initializer is only safe when evaluating it has no effect.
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
		ts.isIdentifier(node) ||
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
	property: ts.Node,
	next: ts.Node,
): TextRange => {
	const start = property.getStart(source);
	const end = next.pos;
	const lineStart = content.lastIndexOf("\n", start - 1) + 1;
	const spacing = /^[ \t]*/.exec(content.slice(end))?.[0].length ?? 0;
	const lineBreak = /^\r?\n/.exec(content.slice(end + spacing))?.[0].length ?? 0;
	if (lineBreak > 0 && content.slice(lineStart, start).trim() === "") {
		return { start: lineStart, end: end + spacing + lineBreak };
	}
	return { start, end: lineBreak > 0 ? end : end + spacing };
};

const collectRanges = (
	content: string,
	source: ts.SourceFile,
	duplicates: DuplicateKey[],
): TextRange[] => {
	const ranges = new Map<number, TextRange>();
	const lineOf = (node: ts.Node): number =>
		source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

	const visit = (node: ts.Node): void => {
		if (ts.isObjectLiteralExpression(node)) {
			for (const { key, line } of duplicates) {
				const matches = node.properties.filter((property) => keyOf(property) === key);
				if (matches.length < 2 || !matches.some((property) => lineOf(property) === line)) continue;
				// The last value is the one that takes effect, so earlier ones go.
				for (const property of matches.slice(0, -1)) {
					if (!ts.isPropertyAssignment(property) || !isInert(property.initializer)) continue;
					const next = node.properties[node.properties.indexOf(property) + 1];
					const range = propertyRange(content, source, property, next);
					ranges.set(range.start, range);
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return [...ranges.values()];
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
		const ranges = collectRanges(content, source, duplicates).sort((a, b) => b.start - a.start);
		if (ranges.length === 0) continue;

		let next = content;
		let boundary = content.length;
		for (const { start, end } of ranges) {
			// A range nested in or touching a later one is left for the next run.
			if (end > boundary) continue;
			next = next.slice(0, start) + next.slice(end);
			boundary = start;
		}
		fs.writeFileSync(filePath, next);
	}
};
