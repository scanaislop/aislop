import type { z } from "zod/v4";

const childOf = (value: unknown, key: PropertyKey): unknown =>
	typeof value === "object" && value !== null
		? (value as Record<PropertyKey, unknown>)[key]
		: undefined;

const removeAt = (root: Record<string, unknown>, path: PropertyKey[]): void => {
	if (path.length === 0) throw new Error("no setting to remove");
	const parent = path.slice(0, -1).reduce<unknown>(childOf, root);
	const key = path[path.length - 1];
	if (childOf(parent, key) === undefined) {
		// A required value is missing, so the entry that needs it cannot be used.
		removeAt(root, path.slice(0, -1));
	} else if (Array.isArray(parent)) {
		parent.splice(Number(key), 1);
	} else {
		delete (parent as Record<PropertyKey, unknown>)[key];
	}
};

/**
 * Parses `raw`, removing one invalid value at a time so a single mistake does not discard the
 * other settings. Each removed value is reported through `onInvalid`.
 */
export const parseWithoutInvalidValues = <T>(
	schema: z.ZodType<T>,
	raw: Record<string, unknown>,
	onInvalid: (issue: string) => void,
): T => {
	const input = structuredClone(raw);
	const reported = new Set<string>();
	while (true) {
		const result = schema.safeParse(input);
		if (result.success) return result.data;
		const [issue] = result.error.issues;
		const setting = issue.path.join(".");
		if (!reported.has(setting)) onInvalid(`${setting}: ${issue.message}`);
		reported.add(setting);
		removeAt(input, issue.path);
	}
};
