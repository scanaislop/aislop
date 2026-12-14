import { createHash } from "node:crypto";
import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const USER_AGENT = "aislop-installer";
const DOWNLOAD_ATTEMPTS = 4;
const MAX_RETRY_WAIT_MS = 60_000;
const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const retryAfterMs = (value) => {
	if (!value) return 0;
	if (/^\d+$/.test(value)) return Number(value) * 1000;
	const date = Date.parse(value);
	return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
};

export const downloadFile = async (url, destination) => {
	for (let attempt = 1; ; attempt++) {
		let response;
		const backoff = 1000 * 2 ** (attempt - 1);
		try {
			response = await fetch(url, {
				headers: { "User-Agent": USER_AGENT },
			});
			if (response.ok && response.body) {
				await pipeline(
					Readable.fromWeb(response.body),
					fs.createWriteStream(destination),
				);
				return;
			}
		} catch (error) {
			if (attempt >= DOWNLOAD_ATTEMPTS) throw error;
			await sleep(backoff);
			continue;
		}

		await response.body?.cancel();
		const delay = Math.max(backoff, retryAfterMs(response.headers.get("retry-after")));
		if (
			!RETRYABLE_HTTP_STATUSES.has(response.status) ||
			attempt >= DOWNLOAD_ATTEMPTS ||
			delay > MAX_RETRY_WAIT_MS
		) {
			throw new Error(`Failed to download ${url} (${response.status})`);
		}
		await sleep(delay);
	}
};

export const digestOf = async (filePath, algorithm, encoding) => {
	const hash = createHash(algorithm);
	for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
	return hash.digest(encoding);
};

