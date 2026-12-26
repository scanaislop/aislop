/** Returns null when the file is not a plain JSON object, so callers never overwrite it. */
export const parseSettingsJson = (raw: string | null): Record<string, unknown> | null => {
	if (raw == null || raw.trim().length === 0) return {};
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
		return parsed as Record<string, unknown>;
	} catch {
		return null;
	}
};
