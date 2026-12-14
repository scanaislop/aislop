import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadFile } from "../scripts/tool-downloads.mjs";

const url = "https://example.invalid/tool.zip";

describe("tool download retries", () => {
	const fetchTool = vi.fn<typeof fetch>();

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("fetch", fetchTool.mockReset());
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it.each(["5", new Date("2030-01-01T00:00:05Z").toUTCString()])(
		"respects Retry-After %s before retrying",
		async (retryAfter) => {
			vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
			fetchTool
				.mockResolvedValueOnce(
					new Response(null, { status: 429, headers: { "Retry-After": retryAfter } }),
				)
				.mockResolvedValueOnce(new Response(null, { status: 404 }));
			const failure = expect(downloadFile(url, "unused")).rejects.toThrow("(404)");
			await vi.advanceTimersByTimeAsync(4999);
			expect(fetchTool).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(1);
			await failure;
			expect(fetchTool).toHaveBeenCalledTimes(2);
		},
	);

	it("backs off after network and HTTP failures without sleeping after the last attempt", async () => {
		fetchTool
			.mockRejectedValueOnce(new Error("connection reset"))
			.mockImplementation(
				async () => new Response(null, { status: 503, headers: { "Retry-After": "invalid" } }),
			);
		const start = Date.now();
		const failure = expect(downloadFile(url, "unused")).rejects.toThrow("(503)");
		await vi.runAllTimersAsync();
		await failure;
		expect(fetchTool).toHaveBeenCalledTimes(4);
		expect(Date.now() - start).toBe(7000);
	});

	it("stops instead of retrying early when the wait exceeds the limit", async () => {
		fetchTool.mockResolvedValue(
			new Response(null, { status: 429, headers: { "Retry-After": "120" } }),
		);
		await expect(downloadFile(url, "unused")).rejects.toThrow("(429)");
		expect(fetchTool).toHaveBeenCalledTimes(1);
	});
});
