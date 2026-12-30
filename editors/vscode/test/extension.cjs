const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const vscode = require("vscode");

async function waitFor(check, message) {
	for (let attempt = 0; attempt < 120; attempt++) {
		if (check()) return;
		await delay(250);
	}
	throw new Error(message);
}

exports.run = async () => {
	const extension = vscode.extensions.getExtension("scanaislop.aislop-vscode");
	assert(extension, "Install the VSIX in the isolated extensions directory first");
	await extension.activate();
	const root = vscode.workspace.workspaceFolders[0].uri;
	const uri = vscode.Uri.joinPath(root, "demo.ts");
	const findings = () => vscode.languages.getDiagnostics(uri).filter((d) => d.source === "aislop");
	await vscode.commands.executeCommand("aislop.scanWorkspace");
	await waitFor(
		() => findings().some((d) => String(d.code).includes("unused")),
		"No unused import reported on the workspace file",
	);
	const document = await vscode.workspace.openTextDocument(uri);
	const edit = new vscode.WorkspaceEdit();
	edit.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), "export const answer = 42;\n");
	assert(await vscode.workspace.applyEdit(edit));
	await document.save();
	assert(!document.isDirty);
	await waitFor(() => findings().length === 0, "Stale diagnostics after saving a clean file");
	await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root, "passed"), Buffer.from("ok"));
};
