import { formatProviderOutputLine } from "../agents/provider-output.js";
import {
	type AgentSessionEvent,
	isTerminalAgentSession,
	readAgentSessionEvents,
	summarizeAgentSession,
} from "../agents/session-store.js";
import { renderDisplayRows, renderDisplaySection } from "../ui/display.js";
import { renderHeader } from "../ui/header.js";
import { log } from "../ui/logger.js";
import { style, theme } from "../ui/theme.js";
import { APP_VERSION } from "../version.js";
import { displayAgentPath } from "./agent-display-path.js";
import { renderSessionEvent } from "./agent-session-event.js";
import { renderAgentSessionReview } from "./agent-session-review.js";
import { resolveAgentSession } from "./agent-session-root.js";

interface AgentWatchOptions {
	root: string;
	interval: number;
	once: boolean;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const compactLine = (line: string): string =>
	line.length > 180 ? `${line.slice(0, 177)}...` : line;

export const renderAgentWatchEvent = (event: AgentSessionEvent): string | null => {
	if (event.type === "provider.output" && typeof event.line === "string") {
		const line =
			typeof event.displayLine === "string"
				? event.displayLine
				: formatProviderOutputLine(event.line);
		if (!line) return null;
		return `${style(theme, "muted", String(event.provider ?? "provider").padEnd(8))} ${style(theme, "dim", compactLine(line))}`;
	}
	return renderSessionEvent(event, "watch");
};

export const renderAgentWatchSnapshot = (input: {
	root: string;
	sessionPath: string;
	events: AgentSessionEvent[];
	fromIndex?: number;
}): string => {
	const summary = summarizeAgentSession(input.sessionPath, input.events);
	const lines = [
		renderHeader({
			version: APP_VERSION,
			command: "Agent watch",
			context: [summary.id],
		}).trimEnd(),
		"",
		renderDisplaySection("Details"),
		...renderDisplayRows(
			[
				{ label: "Status", value: summary.status },
				{
					label: "Provider",
					value: summary.providerLabel ?? summary.provider ?? "unknown provider",
				},
				{ label: "Transcript", value: displayAgentPath(input.root, input.sessionPath) },
			],
			{ indent: 3, labelWidth: 10 },
		),
		"",
	];
	for (const event of input.events.slice(input.fromIndex ?? 0)) {
		const line = renderAgentWatchEvent(event);
		if (line) lines.push(` ${style(theme, "muted", event.timestamp)}  ${line}`);
	}
	if ((input.fromIndex ?? 0) === 0 && isTerminalAgentSession(input.events)) {
		lines.push("", ...renderAgentSessionReview({ summary, events: input.events }));
	}
	return `${lines.join("\n")}\n`;
};

export const agentWatchCommand = async (
	session: string | undefined,
	options: AgentWatchOptions,
): Promise<void> => {
	try {
		const { root, sessionPath } = await resolveAgentSession(options.root, session);
		let emitted = 0;
		let printedHeader = false;
		let printedReview = false;
		while (true) {
			const events = readAgentSessionEvents(sessionPath);
			if (!printedHeader) {
				process.stdout.write(renderAgentWatchSnapshot({ root, sessionPath, events }));
				printedHeader = true;
				emitted = events.length;
				printedReview = isTerminalAgentSession(events);
			} else if (events.length > emitted) {
				for (const event of events.slice(emitted)) {
					const line = renderAgentWatchEvent(event);
					if (line) process.stdout.write(` ${style(theme, "muted", event.timestamp)}  ${line}\n`);
				}
				emitted = events.length;
			}
			if (options.once || isTerminalAgentSession(events)) {
				if (!printedReview && emitted > 0 && isTerminalAgentSession(events)) {
					process.stdout.write(
						`\n${renderAgentSessionReview({
							summary: summarizeAgentSession(sessionPath, events),
							events,
						}).join("\n")}\n`,
					);
				}
				return;
			}
			await sleep(Math.max(250, options.interval));
		}
	} catch (error) {
		log.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
};
