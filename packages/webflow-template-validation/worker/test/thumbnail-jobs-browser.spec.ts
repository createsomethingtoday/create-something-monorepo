import { describe, expect, it, vi } from 'vitest';

const seen: unknown[][] = [];
vi.mock('@cloudflare/puppeteer', () => ({ default: { launch: async () => ({ close: async () => undefined, sessionId: () => 's-default' }), sessions: async () => [] } }));
vi.mock('../../../webflow-template-review-mcp/src/thumbnail-options-capture', () => ({
	captureThumbnailOptions: async (...args: unknown[]) => {
		seen.push(args);
		return { files: [] };
	},
	withThumbnailRunLimit: (run: () => Promise<unknown>) => run()
}));

import { HOSTED_SESSION_IDLE_MS, browserRenderingThumbnailCapture, endHostedBrowserSession, type HostedBrowserApi, type ThumbnailCaptureSession } from '../src/thumbnail-jobs';

const REQUEST = { url: 'https://example-template.webflow.io/' } as never;
const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

describe('the capture of a thumbnail job on the hosted browser', () => {
	it('tells the capture policy that the browser is the hosted one, and always enforces the policy, whatever the setting of the Worker says', async () => {
		// "report" and "off" are a rollback switch of the reviewer tools and the validation rendering. A capture for a creator does not take them.
		for (const setting of [undefined, 'enforce', 'report', 'off', 'anything']) {
			seen.length = 0;
			await browserRenderingThumbnailCapture({ BROWSER: {}, CAPTURE_NETWORK_POLICY: setting })(REQUEST);
			// With "direct" here, the policy would read the service's own proxy address as the address of every answer and refuse each page.
			expect(seen[0].slice(2), String(setting)).toEqual(['enforce', 'hosted-proxy']);
		}
	});

	it('launches each browser with the stated idle time, so the time after which the service ends a session is known', async () => {
		const options: unknown[] = [];
		const api: HostedBrowserApi = { launch: async (_binding, given) => (options.push(given), { close: async () => undefined, sessionId: () => 's1' }), sessions: async () => [] };
		await browserRenderingThumbnailCapture({ BROWSER: {} }, api)(REQUEST);
		expect(options).toEqual([{ keep_alive: HOSTED_SESSION_IDLE_MS }]);
		expect(HOSTED_SESSION_IDLE_MS).toBe(60_000);
	});
});

describe('the end of a browser session after a run', () => {
	const binding = {} as never;

	it('is confirmed only when the close came back and the service no longer lists the session', async () => {
		let closed = 0;
		const browser = { close: async () => void (closed += 1), sessionId: () => 's1' };
		expect(await endHostedBrowserSession(Promise.resolve(browser), binding, { sessions: async () => [{ sessionId: 'other' }] }, 500)).toBe('confirmed');
		expect(closed).toBe(1);
	});

	it('is not confirmed, and comes back inside its own bound, when the launch never comes back, the close never comes back, the list never answers, or the session is still listed', async () => {
		const cases: Array<[string, () => Promise<{ close(): Promise<void>; sessionId?(): string }>, () => Promise<Array<{ sessionId: string }>>]> = [
			['a launch that never comes back', () => never(), async () => []],
			['a launch that fails', () => Promise.reject(new Error('no browser')), async () => []],
			['a close that never comes back', () => Promise.resolve({ close: () => never<void>(), sessionId: () => 's1' }), async () => []],
			['a close that fails', () => Promise.resolve({ close: async () => {
					throw new Error('closed badly');
				}, sessionId: () => 's1' }), async () => []],
			['a list that never answers', () => Promise.resolve({ close: async () => undefined, sessionId: () => 's1' }), () => never()],
			['a list that fails', () => Promise.resolve({ close: async () => undefined, sessionId: () => 's1' }), async () => {
				throw new Error('no list');
			}],
			['a session that is still listed', () => Promise.resolve({ close: async () => undefined, sessionId: () => 's1' }), async () => [{ sessionId: 's1' }]],
			['a browser with no session id', () => Promise.resolve({ close: async () => undefined }), async () => []]
		];
		for (const [label, launch, sessions] of cases) {
			const startedAt = Date.now();
			expect(await endHostedBrowserSession(launch(), binding, { sessions }, 80), label).toBe('unconfirmed');
			expect(Date.now() - startedAt, label).toBeLessThan(1500);
		}
	});

	it('gives the job the state of the session: not confirmed when the cleanup did not end in its bound, also when the capture itself failed', async () => {
		const hanging: HostedBrowserApi = { launch: async () => ({ close: () => never<void>(), sessionId: () => 's1' }), sessions: async () => [] };
		const session: ThumbnailCaptureSession = { end: 'confirmed' };
		const startedAt = Date.now();
		await browserRenderingThumbnailCapture({ BROWSER: {} }, hanging, 60)(REQUEST, session);
		// The old code waited for the close with no bound: this call did not come back.
		expect(Date.now() - startedAt).toBeLessThan(1500);
		expect(session.end).toBe('unconfirmed');

		const good: HostedBrowserApi = { launch: async () => ({ close: async () => undefined, sessionId: () => 's2' }), sessions: async () => [] };
		const closed: ThumbnailCaptureSession = { end: 'unconfirmed' };
		await browserRenderingThumbnailCapture({ BROWSER: {} }, good, 500)(REQUEST, closed);
		expect(closed.end).toBe('confirmed');

		const failing: HostedBrowserApi = { launch: () => Promise.reject(new Error('no browser')), sessions: async () => [] };
		const failed: ThumbnailCaptureSession = { end: 'confirmed' };
		await expect(browserRenderingThumbnailCapture({ BROWSER: {} }, failing, 60)(REQUEST, failed)).rejects.toThrow();
		expect(failed.end).toBe('unconfirmed');
	});
});
