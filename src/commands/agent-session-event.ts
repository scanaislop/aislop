import { formatToolCalls } from "../agents/session-activity.js";
import type { AgentSessionEvent } from "../agents/session-store.js";

export const renderSessionEvent = (
	event: AgentSessionEvent,
	view: "show" | "watch",
): string | null => {
	if (event.type === "session.queued") {
		return `queued background run with ${event.providerSelection ?? "auto"} provider`;
	}
	if (event.type === "background.started") {
		return `background process started${event.pid ? ` pid ${event.pid}` : ""}`;
	}
	if (event.type === "background.stopped") {
		return `background process stopped${event.signal ? ` with ${event.signal}` : ""}`;
	}
	if (event.type === "session.started") {
		return `started ${event.providerLabel ?? event.provider ?? "provider"} in ${event.mode ?? "session"} mode`;
	}
	if (event.type === "worktree.prepared") {
		return `worktree ${event.created ? "created" : "selected"} ${event.path ?? ""}`.trim();
	}
	if (event.type === "scan.baseline") {
		return `baseline${view === "show" ? " scan" : ""} score ${event.score ?? "n/a"} with ${event.diagnostics ?? "n/a"} findings`;
	}
	if (event.type === "fix.safe.finished") return "safe fixes finished";
	if (event.type === "fix.safe.skipped") return "safe fixes skipped";
	if (event.type === "findings.selected")
		return `pass ${event.pass ?? "?"} selected ${event.count ?? 0} findings`;
	if (event.type === "provider.started")
		return `pass ${event.pass ?? "?"} provider started with ${event.findings ?? 0} findings`;
	if (event.type === "provider.skipped")
		return `provider skipped${event.reason ? `: ${event.reason}` : ""}`;
	if (event.type === "provider.finished") {
		const exitCode =
			event.exitCode === 0 ? "finished" : `finished with exit ${event.exitCode ?? "unknown"}`;
		const tools =
			typeof event.toolCalls === "number" ? ` · ${formatToolCalls(event.toolCalls)}` : "";
		return `pass ${event.pass ?? "?"} provider ${exitCode}${tools}`;
	}
	if (event.type === "diff.verified") {
		const files = Array.isArray(event.changedFiles) ? event.changedFiles.length : 0;
		if (view === "watch")
			return `pass ${event.pass ?? "?"} diff verified with ${files} changed file${files === 1 ? "" : "s"}`;
		const score =
			typeof event.scoreBefore === "number" && typeof event.scan === "object" && event.scan !== null
				? ` · ${event.scoreBefore} -> ${(event.scan as { score?: unknown }).score ?? "n/a"}`
				: "";
		return `pass ${event.pass ?? "?"} diff verified${score} · ${files} changed file${files === 1 ? "" : "s"}`;
	}
	if (event.type === "diff.applied") return "diff applied to original worktree";
	if (event.type === "diff.apply_skipped") return "diff apply skipped";
	if (event.type === "publish.started")
		return event.pr ? "publish started for PR" : "publish started";
	if (event.type === "publish.finished") return "publish finished";
	if (event.type === "publish.skipped")
		return `publish skipped${event.reason ? `: ${event.reason}` : ""}`;
	if (event.type === "session.completed") return "session completed";
	if (event.type === "session.failed") return `session failed: ${event.message ?? "unknown error"}`;
	if (event.type === "worktree.removed") return "worktree removed";
	return null;
};
