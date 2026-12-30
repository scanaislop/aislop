import ts from "typescript";

export interface ConsoleStatement {
	text: string;
	/** 1-based lines the statement covers, or null when deleting them would change other code. */
	removableLines: number[] | null;
}

const isConsoleCall = (node: ts.Node): node is ts.ExpressionStatement =>
	ts.isExpressionStatement(node) &&
	ts.isCallExpression(node.expression) &&
	ts.isPropertyAccessExpression(node.expression.expression) &&
	ts.isIdentifier(node.expression.expression.expression) &&
	node.expression.expression.expression.text === "console";

// An unbraced `if`, loop or `else` body is not in a statement list: deleting it
// would make the next statement the body instead.
const isInStatementList = (node: ts.Statement): boolean =>
	ts.isSourceFile(node.parent) ||
	ts.isBlock(node.parent) ||
	ts.isModuleBlock(node.parent) ||
	ts.isCaseOrDefaultClause(node.parent);

const safeToDiscard = (arg: ts.Expression): boolean => {
	if (ts.isIdentifier(arg) || ts.isLiteralExpression(arg)) return true;
	if (ts.isTemplateExpression(arg))
		return arg.templateSpans.every((span) => safeToDiscard(span.expression));
	if (ts.isArrayLiteralExpression(arg)) return arg.elements.every(safeToDiscard);
	if (ts.isObjectLiteralExpression(arg)) {
		return arg.properties.every(
			(prop) =>
				ts.isShorthandPropertyAssignment(prop) ||
				(ts.isPropertyAssignment(prop) &&
					!ts.isComputedPropertyName(prop.name) &&
					safeToDiscard(prop.initializer)),
		);
	}
	if (ts.isCallExpression(arg) && ts.isPropertyAccessExpression(arg.expression)) {
		return (
			ts.isRegularExpressionLiteral(arg.expression.expression) &&
			arg.expression.name.text === "test" &&
			arg.arguments.every(safeToDiscard)
		);
	}
	return [
		ts.SyntaxKind.TrueKeyword,
		ts.SyntaxKind.FalseKeyword,
		ts.SyntaxKind.NullKeyword,
	].includes(arg.kind);
};

export const findConsoleStatements = (
	filePath: string,
	content: string,
): Map<number, ConsoleStatement> => {
	const source = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);
	const lines = content.split("\n");
	const statements = new Map<number, ConsoleStatement>();

	const removableLines = (node: ts.ExpressionStatement): number[] | null => {
		if (!ts.isCallExpression(node.expression) || !node.expression.arguments.every(safeToDiscard))
			return null;
		const start = source.getLineAndCharacterOfPosition(node.getStart(source));
		const end = source.getLineAndCharacterOfPosition(node.end);
		const before = lines[start.line].slice(0, start.character);
		const after = lines[end.line].slice(end.character);
		if (!isInStatementList(node) || before.trim() !== "" || !/^\s*(?:\/\/.*)?$/.test(after)) {
			return null;
		}
		return Array.from({ length: end.line - start.line + 1 }, (_, i) => start.line + 1 + i);
	};

	const visit = (node: ts.Node): void => {
		if (isConsoleCall(node)) {
			const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
			if (!statements.has(line)) {
				statements.set(line, {
					text: node.getText(source),
					removableLines: removableLines(node),
				});
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return statements;
};
