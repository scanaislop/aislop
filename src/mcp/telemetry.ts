import { loadConfig } from "../config/index.js";
import type { TelemetryConfig } from "../telemetry/client.js";
import { resolveCwd } from "./tools.js";

// An opt-out in either the server's project or the project a tool targets wins.
// If the config cannot be resolved, an opt-out cannot be ruled out, so send nothing.
export const telemetryConfigFor = (projectPath?: string): TelemetryConfig => {
	try {
		const serverConfig = loadConfig(process.cwd()).telemetry;
		if (serverConfig.enabled === false || !projectPath) return serverConfig;
		return loadConfig(resolveCwd(projectPath)).telemetry;
	} catch {
		return { enabled: false };
	}
};
