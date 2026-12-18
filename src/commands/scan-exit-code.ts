// Error diagnostics always fail CI; the score threshold only applies when the score is scoreable (a withheld score can't be compared to failBelow).
export const computeScanExitCode = (opts: {
	hasErrors: boolean;
	engineFailed?: boolean;
	coverageIncomplete?: boolean;
	scoreable: boolean;
	score: number;
	failBelow: number;
	missingTools?: boolean;
	failOnMissingTools?: boolean;
	newFindings?: number;
}): number => {
	const findingsFail = opts.newFindings === undefined ? opts.hasErrors : opts.newFindings > 0;
	return opts.engineFailed ||
		opts.coverageIncomplete ||
		findingsFail ||
		(opts.scoreable && opts.score < opts.failBelow) ||
		(opts.failOnMissingTools === true && opts.missingTools === true)
		? 1
		: 0;
};
