import { oneOffRunner } from "../telemetry/env.js";

export const detectInvocation = (): string => {
	const runner =
		oneOffRunner(process.env, process.argv[1] ?? "") ?? oneOffRunner({}, import.meta.url);
	return runner ? `${runner} aislop@latest` : "aislop";
};
