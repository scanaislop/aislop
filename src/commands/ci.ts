import type { AislopConfig } from "../config/index.js";
import { renderError } from "../ui/error.js";
import { scanCommand } from "./scan.js";

interface CiOptions {
	human?: boolean;
	sarif?: boolean;
	changes?: boolean;
	staged?: boolean;
	base?: string;
	jvmSecurity?: boolean;
	strictCoverage?: boolean;
}

export const ciCommand = async (
	directory: string,
	config: AislopConfig,
	options: CiOptions = {},
): Promise<{ exitCode: number }> => {
	try {
		return await scanCommand(directory, config, {
			changes: Boolean(options.changes),
			staged: Boolean(options.staged),
			base: options.base,
			jvmSecurity: options.jvmSecurity,
			verbose: false,
			json: !options.human && !options.sarif,
			sarif: options.sarif,
			command: "ci",
			strictCoverage: options.strictCoverage,
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		process.stderr.write(
			renderError({
				message: "ci command failed",
				cause: message,
			}),
		);
		return { exitCode: 1 };
	}
};
