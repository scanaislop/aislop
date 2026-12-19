import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installJavaTools } from "../scripts/install-java-tools.mjs";
import { findsecbugs } from "../scripts/java-security-tools.json";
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

	it.each(["verified", "tampered"])(
		"checks the %s mirror artifact after Maven Central rate limiting",
		async (body) => {
			vi.useRealTimers();
			const root = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-mirror-"));
			const sha256 = createHash("sha256").update("verified").digest("hex");
			const jar = path.join(
				root,
				"tools",
				"java",
				`findsecbugs-${findsecbugs.version}`,
				findsecbugs.entry,
			);
			fetchTool
				.mockResolvedValueOnce(
					new Response(null, { status: 429, headers: { "Retry-After": "120" } }),
				)
				.mockResolvedValueOnce(new Response(body));
			try {
				const install = installJavaTools(root, { findsecbugs: { ...findsecbugs, sha256 } });
				if (body === "verified") {
					await install;
					expect(fs.readFileSync(jar, "utf8")).toBe(body);
				} else {
					await expect(install).rejects.toThrow("SHA-256 mismatch");
					expect(fs.existsSync(jar)).toBe(false);
				}
				expect(fetchTool.mock.calls.map(([url]) => url)).toEqual([
					findsecbugs.url,
					findsecbugs.url.replace(
						"repo.maven.apache.org",
						"maven-central.storage-download.googleapis.com",
					),
				]);
			} finally {
				fs.rmSync(root, { recursive: true, force: true });
			}
		},
	);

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
