/**
 * Access check for GET /app-validator/submission/latest.
 *
 * The route was open. Callers:
 * - server callers (the submission form, the Template Review MCP) send a shared
 *   read key in X-Validator-Read-Key. The key is a worker secret (VALIDATOR_READ_KEY,
 *   a comma list while a key is rotated).
 * - the Template CLI sends the site's Webflow OAuth token in X-Site-Access-Token.
 *   The route verifies it for the site that it resolved, as /app-validator/submit does.
 *
 * VALIDATOR_LATEST_ACCESS_POLICY: "off" (default) = no check, no log. "shadow" =
 * every call goes through, a call with no valid credential is logged. "enforce" =
 * a call with no valid credential is refused (401, or 403 for a token that does not fit the site).
 */

export type LatestAccessPolicy = 'off' | 'shadow' | 'enforce';

export const READ_KEY_HEADER = 'X-Validator-Read-Key';
export const SITE_TOKEN_HEADER = 'X-Site-Access-Token';

export function parseLatestAccessPolicy(raw: string | undefined): LatestAccessPolicy {
	const value = raw?.trim().toLowerCase();
	return value === 'shadow' || value === 'enforce' ? value : 'off';
}

async function digest(value: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

/** True when the provided key equals one of the configured keys (comma list). Constant time per key; no key set = false. */
export async function readKeyMatches(provided: string | null | undefined, configured: string | undefined): Promise<boolean> {
	const keys = (configured ?? '')
		.split(',')
		.map((key) => key.trim())
		.filter(Boolean);
	const candidate = provided?.trim();
	if (!candidate || keys.length === 0) return false;
	const left = await digest(candidate);
	let matched = false;
	for (const key of keys) {
		const right = await digest(key);
		let difference = 0;
		for (let i = 0; i < left.length; i += 1) difference |= left[i] ^ right[i];
		if (difference === 0) matched = true;
	}
	return matched;
}

/** What a request offers, for the log. Never the values. */
export function describeLatestCaller(request: Request, lookup: 'siteId' | 'bridgeTokenSha256' | 'publishedUrl' | 'none') {
	return {
		lookup,
		hasReadKey: Boolean(request.headers.get(READ_KEY_HEADER)),
		hasSiteToken: Boolean(request.headers.get(SITE_TOKEN_HEADER)),
		cliVersion: request.headers.get('X-Template-Cli-Version')?.slice(0, 20) || null,
		userAgent: request.headers.get('User-Agent')?.slice(0, 80) || null,
		origin: request.headers.get('Origin')?.slice(0, 120) || null
	};
}
