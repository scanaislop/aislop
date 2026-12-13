import type { AgentProviderSelectionSource } from "../agents/provider-preference.js";
import type { AgentProviderId, AgentProviderSelection } from "../agents/providers.js";
import type { Diagnostic } from "../engines/types.js";

export interface AgentOptions {
	provider: AgentProviderSelection;
	providerSource: AgentProviderSelectionSource;
	providerPreference?: AgentProviderId;
	targetScore: number;
	maxTurns: number;
	limit: number;
	inPlace: boolean;
	keepWorktree: boolean;
	apply: boolean;
	yes: boolean;
	dryRun: boolean;
	background: boolean;
	noFix: boolean;
	cleanup: boolean;
	commit: boolean;
	pr: boolean;
	branch?: string;
	base?: string;
	commitMessage: string;
	prTitle?: string;
	ready: boolean;
}

export interface AgentSessionRunTelemetry {
	[key: string]: unknown;
	agent_result: "completed" | "no_agent_findings" | "failed";
	score_before?: number | null;
	score_after?: number | null;
	score_delta?: number;
	changed_files?: number;
	provider_passes?: number;
	tool_calls?: number;
	output_events?: number;
	total_tokens?: number;
	cost_usd?: number;
	applied?: boolean;
	published?: boolean;
	target_met?: boolean;
}

export interface AgentScanJson {
	score: number | null;
	label: string;
	diagnostics: Diagnostic[];
	summary: {
		errors: number;
		warnings: number;
		fixable: number;
		files: number;
	};
}

export const summarizeAgentScan = (scan: AgentScanJson): Record<string, unknown> => ({
	score: scan.score,
	label: scan.label,
	diagnostics: scan.diagnostics.length,
	summary: scan.summary,
});
