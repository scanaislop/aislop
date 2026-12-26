import { z } from "zod/v4";
import { parseWithoutInvalidValues } from "./drop-invalid.js";

export const JvmSecuritySchema = z.strictObject({
	spotbugs: z.boolean().default(false),
	findSecBugs: z.boolean().default(true),
	findSecBugsPlugin: z.string().min(1).optional(),
	dependencyCheck: z.boolean().default(false),
	bytecode: z.array(z.string().min(1)).default(() => []),
	dependencies: z.array(z.string().min(1)).default(() => []),
	classpath: z.array(z.string().min(1)).default(() => []),
	spotbugsReports: z.array(z.string().min(1)).default(() => []),
	dependencyCheckReports: z.array(z.string().min(1)).default(() => []),
	timeout: z.number().int().positive().max(3_600_000).default(120_000),
	dataDirectory: z.string().min(1).optional(),
	updateData: z.boolean().default(false),
});

export type JvmSecurityConfig = z.infer<typeof JvmSecuritySchema>;

export class InvalidConfigError extends Error {}

const validateJvmConfig = (raw: Record<string, unknown>): void => {
	const security = raw.security;
	if (!security || typeof security !== "object" || !("jvm" in security)) return;
	if (security.jvm === undefined) return;
	const result = JvmSecuritySchema.safeParse(security.jvm);
	if (!result.success)
		throw new InvalidConfigError(
			`Invalid security.jvm configuration: ${result.error.issues.map((issue) => issue.path.join(".") || "jvm").join(", ")}`,
		);
};

const DEFAULT_WEIGHTS: Record<string, number> = {
	format: 0.3,
	lint: 0.6,
	"code-quality": 0.8,
	"ai-slop": 1.0,
	architecture: 1.0,
	security: 1.5,
};

const EnginesSchema = z.object({
	format: z.boolean().default(true),
	lint: z.boolean().default(true),
	"code-quality": z.boolean().default(true),
	"ai-slop": z.boolean().default(true),
	architecture: z.boolean().default(false),
	security: z.boolean().default(true),
});

const QualitySchema = z.object({
	maxFunctionLoc: z.number().positive().default(80),
	maxFileLoc: z.number().positive().default(400),
	maxNesting: z.number().positive().default(5),
	maxParams: z.number().positive().default(6),
	/**
	 * Knip loads the project's config files, so by default ("auto") it only runs for projects
	 * that declare or configure it. "always" runs aislop's bundled Knip anyway.
	 */
	knip: z.enum(["auto", "always", "off"]).default("auto"),
});

const CsharpLintSchema = z.object({
	projectEvaluation: z.boolean().default(false),
	jb: z.boolean().default(true),
	roslynator: z.boolean().default(true),
	jbSeverityFloor: z.enum(["ERROR", "WARNING", "SUGGESTION", "HINT"]).default("WARNING"),
	jbExcludeTypes: z.array(z.string()).default(() => ["InconsistentNaming"]),
	jbProjects: z.string().optional(),
});

const CppLintSchema = z.object({
	cppcheck: z.boolean().default(true),
	clangTidy: z.boolean().default(true),
	cppcheckEnable: z.string().default("warning,performance,portability"),
	jb: z.boolean().default(false),
	jbProjects: z.string().optional(),
	jbSeverityFloor: z.enum(["ERROR", "WARNING", "SUGGESTION", "HINT"]).default("WARNING"),
	jbExcludeTypes: z.array(z.string()).default(() => []),
});

export const RUFF_MODES = ["packaged", "project"] as const;
export type RuffMode = (typeof RUFF_MODES)[number];

const LintConfigSchema = z.object({
	ruff: z.enum(RUFF_MODES).optional(),
	typecheck: z.boolean().default(false),
	/**
	 * Expo Doctor can evaluate Expo project configuration files. Keep it
	 * disabled by default so scans do not execute code from untrusted repos.
	 */
	expoDoctor: z.boolean().default(false),
	csharp: CsharpLintSchema.default(() => ({
		projectEvaluation: false,
		jb: true,
		roslynator: true,
		jbSeverityFloor: "WARNING" as const,
		jbExcludeTypes: ["InconsistentNaming"],
	})),
	cpp: CppLintSchema.default(() => ({
		cppcheck: true,
		clangTidy: true,
		cppcheckEnable: "warning,performance,portability",
		jb: false,
		jbSeverityFloor: "WARNING" as const,
		jbExcludeTypes: [],
	})),
});

const SecurityConfigSchema = z.object({
	audit: z.boolean().default(true),
	auditTimeout: z.number().positive().default(25000),
	jvm: JvmSecuritySchema.optional(),
});

const ImportsSchema = z.object({
	provided: z.array(z.string().min(1)).default(() => []),
});

const ThresholdsSchema = z.object({
	good: z.number().default(75),
	ok: z.number().default(50),
});

const ScoringSchema = z.object({
	weights: z.record(z.string(), z.number()).default(DEFAULT_WEIGHTS),
	thresholds: ThresholdsSchema.default(() => ({
		good: 75,
		ok: 50,
	})),
	smoothing: z.number().nonnegative().default(5),
	maxPerRule: z.number().positive().default(40),
});

const CiSchema = z.object({
	failBelow: z.number().default(70),
	format: z.enum(["json"]).default("json"),
	failOnMissingTools: z.boolean().default(false),
	baseline: z.string().min(1).optional(),
});

// No default: an unset value must stay distinguishable from an explicit opt-in,
// because only an explicit opt-in keeps telemetry on in CI.
const TelemetrySchema = z.object({
	enabled: z.boolean().optional(),
});

export const DEFAULT_CHECK_TIMEOUT_MS = 120_000;

const FixSchema = z.object({
	checks: z
		.array(z.string())
		.default(() => [])
		.describe(
			"Shell commands run after fixes only with explicit --run-checks, in listed order. Package scripts are never discovered.",
		),
	checkTimeoutMs: z
		.number()
		.positive()
		.default(DEFAULT_CHECK_TIMEOUT_MS)
		.describe("Per-command timeout in milliseconds for fix.checks."),
});

const RuleSeverityOverride = z.enum(["error", "warning", "off"]);

const RulesSchema = z.record(z.string(), RuleSeverityOverride).default(() => ({}));

const FileOverrideSchema = z.object({
	files: z.array(z.string().min(1)).min(1),
	quality: z
		.object({
			maxFunctionLoc: QualitySchema.shape.maxFunctionLoc.unwrap().optional(),
			maxFileLoc: QualitySchema.shape.maxFileLoc.unwrap().optional(),
			maxNesting: QualitySchema.shape.maxNesting.unwrap().optional(),
			maxParams: QualitySchema.shape.maxParams.unwrap().optional(),
		})
		.optional(),
	rules: z.record(z.string(), RuleSeverityOverride).optional(),
});

const AislopConfigSchema = z.object({
	version: z.number().default(1),
	engines: EnginesSchema.default(() => ({
		format: true,
		lint: true,
		"code-quality": true,
		"ai-slop": true,
		architecture: false,
		security: true,
	})),
	quality: QualitySchema.default(() => ({
		maxFunctionLoc: 80,
		maxFileLoc: 400,
		maxNesting: 5,
		maxParams: 6,
		knip: "auto" as const,
	})),
	lint: LintConfigSchema.default(() => ({
		typecheck: false,
		expoDoctor: false,
		csharp: {
			projectEvaluation: false,
			jb: true,
			roslynator: true,
			jbSeverityFloor: "WARNING" as const,
			jbExcludeTypes: ["InconsistentNaming"],
		},
		cpp: {
			cppcheck: true,
			clangTidy: true,
			cppcheckEnable: "warning,performance,portability",
			jb: false,
			jbSeverityFloor: "WARNING" as const,
			jbExcludeTypes: [],
		},
	})),
	security: SecurityConfigSchema.default(() => ({
		audit: true,
		auditTimeout: 25000,
	})),
	imports: ImportsSchema.default(() => ({
		provided: [],
	})),
	scoring: ScoringSchema.default(() => ({
		weights: { ...DEFAULT_WEIGHTS },
		thresholds: {
			good: 75,
			ok: 50,
		},
		smoothing: 5,
		maxPerRule: 40,
	})),
	ci: CiSchema.default(() => ({
		failBelow: 70,
		format: "json" as const,
		failOnMissingTools: false,
	})),
	telemetry: TelemetrySchema.default(() => ({})),
	fix: FixSchema.default(() => ({
		checks: [],
		checkTimeoutMs: DEFAULT_CHECK_TIMEOUT_MS,
	})),
	rules: RulesSchema,
	overrides: z.array(FileOverrideSchema).default(() => []),
	exclude: z.array(z.string()).default(() => ["node_modules", ".git", "dist", "build", "coverage"]),
	include: z.array(z.string()).default(() => []),
});

export type RuleSeverity = z.infer<typeof RuleSeverityOverride>;

export { AislopConfigSchema };

export type AislopConfig = z.infer<typeof AislopConfigSchema>;

const defaults: AislopConfig = AislopConfigSchema.parse({});

/**
 * Pre-merge scoring weights so partial overrides extend the defaults
 * rather than replacing them entirely (z.record replaces by default).
 */
const preNormalizeFixChecks = (raw: Record<string, unknown>): void => {
	const fix = raw.fix;
	if (!fix || typeof fix !== "object" || Array.isArray(fix)) return;
	const record = fix as Record<string, unknown>;
	if (typeof record.checks === "string") record.checks = [record.checks];
};

// Dropping an invalid telemetry value would turn telemetry on, so assume an opt-out instead.
const recoverTelemetry = (raw: Record<string, unknown>): AislopConfig["telemetry"] => {
	if (raw.telemetry === undefined) return defaults.telemetry;
	const result = TelemetrySchema.safeParse(raw.telemetry);
	return result.success ? result.data : { enabled: false };
};

const preMergeWeights = (raw: Record<string, unknown>): void => {
	const scoring = raw.scoring as Record<string, unknown> | undefined;
	if (!scoring) return;

	const userWeights = scoring.weights as Record<string, number> | undefined;
	if (!userWeights || typeof userWeights !== "object") return;

	scoring.weights = { ...DEFAULT_WEIGHTS, ...userWeights };
};

export const parseConfig = (
	raw: unknown,
	onInvalid: (issue: string) => void = () => undefined,
): AislopConfig => {
	if (!raw || typeof raw !== "object") return defaults;
	validateJvmConfig(raw as Record<string, unknown>);

	const input = raw as Record<string, unknown>;
	preMergeWeights(input);
	preNormalizeFixChecks(input);
	const result = AislopConfigSchema.safeParse(input);
	if (result.success) return result.data;
	if (result.error.issues.some((issue) => issue.path.join(".") === "lint.ruff")) {
		throw new InvalidConfigError("Invalid lint.ruff. Choose packaged or project.");
	}
	const config = parseWithoutInvalidValues(AislopConfigSchema, input, onInvalid);
	config.scoring.weights = { ...DEFAULT_WEIGHTS, ...config.scoring.weights };
	return { ...config, telemetry: recoverTelemetry(input) };
};
