import path from "node:path";

interface HookNudgeContext {
	directory: string;
	installedAgentCount: number;
	isTty: boolean;
	isCi: boolean;
	invocation: string;
	gitRoot?: boolean;
}

export const shouldShowHookNudge = (ctx: HookNudgeContext): boolean =>
	ctx.isTty &&
	!ctx.isCi &&
	ctx.installedAgentCount === 0 &&
	path.relative(process.cwd(), ctx.directory) === "";

export const buildHookNudge = (ctx: HookNudgeContext): string | null => {
	if (!shouldShowHookNudge(ctx)) return null;
	if (ctx.gitRoot && ctx.invocation !== "aislop") {
		return `\nCheck staged files before committing\n  ${ctx.invocation} scan --staged\n`;
	}
	const install = ctx.invocation.startsWith("bunx ")
		? "bun add -g aislop"
		: "npm install -g aislop";
	const prefix = ctx.invocation === "aislop" ? "" : `${install} && `;
	return `\nCheck edits as your coding agent works\n  ${prefix}aislop hook install\n`;
};
