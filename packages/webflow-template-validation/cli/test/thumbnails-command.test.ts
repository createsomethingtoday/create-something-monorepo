import { describe, expect, it, vi } from 'vitest';

const seen: { capture: unknown[][]; switches: string[][]; closed: number } = { capture: [], switches: [], closed: 0 };
vi.mock('../src/thumbnails/chrome', async (original) => ({
	...(await original<typeof import('../src/thumbnails/chrome')>()),
	findChrome: () => '/chrome',
	launchChrome: async (_path: string, options: { extraSwitches?: string[] }) => {
		seen.switches.push(options.extraSwitches ?? []);
		return { close: async () => undefined };
	}
}));
vi.mock('../src/thumbnails/egress-proxy', async (original) => ({
	...(await original<typeof import('../src/thumbnails/egress-proxy')>()),
	startEgressProxy: async () => ({ port: 43210, password: 'p', refused: [{ host: 'intranet.example.com', reason: 'special-use-address' }, { host: 'intranet.example.com', reason: 'special-use-address' }, { host: '', reason: 'not-connect' }], refusedCount: 3, openTunnels: 0, connections: 0, close: async () => void (seen.closed += 1) })
}));
vi.mock('../../../webflow-template-review-mcp/src/thumbnail-options-capture', async (original) => ({
	...(await original<typeof import('../../../webflow-template-review-mcp/src/thumbnail-options-capture')>()),
	withThumbnailRunLimit: (run: () => Promise<unknown>) => run(),
	captureThumbnailOptions: async (...args: unknown[]) => {
		seen.capture.push(args);
		throw new Error('stop here: the test only reads what the capture was given');
	}
}));

import { refusedConnectionsText, runThumbnails } from '../src/thumbnails/command';

describe('the thumbnails command and the capture policy', () => {
	it('states its own proxy to the capture: the policy is enforced, with the exact address and port of the proxy of this run', async () => {
		const errors: string[] = [];
		const code = await runThumbnails({ publishedUrl: 'https://example-template.webflow.io', json: true, print: () => undefined, printError: (text) => void errors.push(text) });
		expect(code).toBe(2);
		expect(seen.capture.length).toBe(1);
		// With no connection stated here, the policy takes the browser as a direct one and stops every run:
		// each answer then has the proxy's loopback address.
		expect(seen.capture[0].slice(2)).toEqual(['enforce', { kind: 'local-filter-proxy', address: '127.0.0.1', port: 43210 }]);
		expect(seen.switches[0]).toContain('--proxy-server=http://127.0.0.1:43210');
		expect(seen.closed).toBe(1);
		// The command says which connection its proxy refused, one line for a host, and nothing for a refusal with no host.
		expect(errors.join('\n')).toContain('It refused a connection that the page asked for:\n  intranet.example.com: the name leads to an address that is not public');
		expect(refusedConnectionsText([])).toBe('');
		expect(refusedConnectionsText([{ host: '', reason: 'not-authorized' }])).toBe('');
	});
});
