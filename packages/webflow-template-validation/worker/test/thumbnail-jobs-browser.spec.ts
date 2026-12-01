import { describe, expect, it, vi } from 'vitest';

const seen: unknown[][] = [];
vi.mock('@cloudflare/puppeteer', () => ({ default: { launch: async () => ({ close: async () => undefined }) } }));
vi.mock('../../../webflow-template-review-mcp/src/thumbnail-options-capture', () => ({
	captureThumbnailOptions: async (...args: unknown[]) => {
		seen.push(args);
		return { files: [] };
	},
	withThumbnailRunLimit: (run: () => Promise<unknown>) => run()
}));

import { browserRenderingThumbnailCapture } from '../src/thumbnail-jobs';

describe('the capture of a thumbnail job on the hosted browser', () => {
	it('tells the capture policy that the browser is the hosted one, for each policy setting', async () => {
		for (const [setting, mode] of [
			[undefined, 'enforce'],
			['report', 'report']
		] as const) {
			seen.length = 0;
			await browserRenderingThumbnailCapture({ BROWSER: {}, CAPTURE_NETWORK_POLICY: setting })({ url: 'https://example-template.webflow.io/' } as never);
			// With "direct" here, the policy would read the service's own proxy address as the address of every answer and refuse each page.
			expect(seen[0].slice(2)).toEqual([mode, 'hosted-proxy']);
		}
	});
});
