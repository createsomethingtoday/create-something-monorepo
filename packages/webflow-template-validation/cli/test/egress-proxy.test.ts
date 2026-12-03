import { connect, createServer, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

import { applyCapturePolicy, type CapturePolicyPage, type CapturePolicyResponse } from '../../../webflow-template-review-mcp/src/capture-network-policy';
import { EGRESS_PROXY_LIMITS, decideEgress, egressProxyConnection, egressProxySwitches, startEgressProxy, type EgressProxy } from '../src/thumbnails/egress-proxy';

const PUBLIC = '93.184.216.34';
const resolver = (table: Record<string, string[]>) => async (hostname: string) => {
	if (!(hostname in table)) throw new Error('no such name');
	return table[hostname];
};

describe('the decision for one connection', () => {
	const resolve = resolver({
		'cdn.example.com': [PUBLIC],
		'two.example.com': [PUBLIC, '2606:4700:4700::1111'],
		'private.example.com': ['10.0.0.5'],
		'mixed.example.com': [PUBLIC, '192.168.1.10'],
		'loopback.example.com': ['127.0.0.1'],
		'loopback6.example.com': ['::1'],
		'metadata.example.com': ['169.254.169.254'],
		'mapped.example.com': ['::ffff:10.0.0.5'],
		'empty.example.com': []
	});
	const reason = async (target: string) => {
		const decision = await decideEgress(target, resolve);
		return decision.ok ? `ok ${decision.addresses.join(',')}` : decision.reason;
	};

	it('allows https on the default port to a name whose every address is public, and connects to the address it checked', async () => {
		expect(await reason('cdn.example.com:443')).toBe(`ok ${PUBLIC}`);
		expect(await reason('CDN.Example.com:443')).toBe(`ok ${PUBLIC}`);
		// Every checked answer is kept, in the order of the resolver, so that the proxy can try the next one.
		expect(await reason('two.example.com:443')).toBe(`ok ${PUBLIC},2606:4700:4700::1111`);
	});

	it('refuses a name that resolves to a private, loopback, link-local or mapped address, also when a public address is among the answers', async () => {
		for (const name of ['private', 'mixed', 'loopback', 'loopback6', 'metadata', 'mapped']) expect(await reason(`${name}.example.com:443`), name).toBe('special-use-address');
	});

	it('refuses an address literal, a local name, another port, a name with no address, and a target that is not host:port', async () => {
		expect(await reason('10.0.0.5:443')).toBe('address-literal');
		expect(await reason('93.184.216.34:443')).toBe('address-literal');
		expect(await reason('[::1]:443')).toBe('address-literal');
		expect(await reason('localhost:443')).toBe('local-name');
		expect(await reason('printer.local:443')).toBe('local-name');
		expect(await reason('intranet:443')).toBe('local-name');
		expect(await reason('cdn.example.com:80')).toBe('port');
		expect(await reason('cdn.example.com:8443')).toBe('port');
		expect(await reason('unknown.example.com:443')).toBe('no-address');
		expect(await reason('empty.example.com:443')).toBe('no-address');
		expect(await reason('cdn.example.com')).toBe('bad-target');
		expect(await reason('http://cdn.example.com/')).toBe('bad-target');
	});
});

describe('the proxy on this computer', () => {
	let proxy: EgressProxy | undefined;
	const servers: Array<{ close(): void }> = [];
	afterEach(async () => {
		await proxy?.close();
		proxy = undefined;
		servers.splice(0).forEach((server) => server.close());
	});

	/** A server that stands for the public destination: it answers every piece of data with the same data. */
	async function echoServer(): Promise<number> {
		const server = createServer((socket) => socket.pipe(socket));
		servers.push(server);
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
		return (server.address() as { port: number }).port;
	}

	/** Sends one request line to the proxy and returns what came back within a short time. */
	function ask(port: number, lines: string[], then?: string): Promise<string> {
		return new Promise((resolve) => {
			const socket: Socket = connect({ host: '127.0.0.1', port });
			let seen = '';
			socket.on('data', (chunk) => {
				seen += chunk.toString();
				if (then && seen.includes('200 Connection Established') && !seen.includes(then)) socket.write(then);
			});
			socket.on('connect', () => socket.write(`${lines.join('\r\n')}\r\n\r\n`));
			socket.on('error', () => resolve(seen));
			socket.on('close', () => resolve(seen));
			setTimeout(() => {
				socket.destroy();
				resolve(seen);
			}, 400);
		});
	}

	it('carries a connection to a public name, to the address that was checked, and counts it', async () => {
		const echo = await echoServer();
		const connected: string[] = [];
		proxy = await startEgressProxy({
			resolve: resolver({ 'cdn.example.com': [PUBLIC] }),
			connect: (address, port) => {
				connected.push(`${address}:${port}`);
				return connect({ host: '127.0.0.1', port: echo });
			}
		});
		const auth = `Proxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}`;
		const answer = await ask(proxy.port, ['CONNECT cdn.example.com:443 HTTP/1.1', 'Host: cdn.example.com:443', auth], 'hello through the tunnel');
		expect(answer).toContain('200 Connection Established');
		expect(answer).toContain('hello through the tunnel');
		// The outgoing connection went to the checked address, not to the name.
		expect(connected).toEqual([`${PUBLIC}:443`]);
		expect(proxy.connections).toBe(1);
		expect(proxy.refused).toEqual([]);
	});

	it('tries the next checked address when the first one cannot be reached, and connects to checked literals only', async () => {
		const echo = await echoServer();
		const SECOND = '93.184.216.35';
		const connected: string[] = [];
		proxy = await startEgressProxy({
			resolve: resolver({ 'two.example.com': ['2606:4700:4700::1111', SECOND] }),
			connect: (address, port) => {
				connected.push(`${address}:${port}`);
				// The first answer stands for an address that this network cannot reach: nothing listens on port 1.
				return connect({ host: '127.0.0.1', port: address === SECOND ? echo : 1 });
			}
		});
		const auth = `Proxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}`;
		const answer = await ask(proxy.port, ['CONNECT two.example.com:443 HTTP/1.1', 'Host: two.example.com:443', auth], 'hello through the second address');
		expect(answer).toContain('200 Connection Established');
		expect(answer).toContain('hello through the second address');
		expect(connected).toEqual(['2606:4700:4700::1111:443', `${SECOND}:443`]);
		expect(proxy.connections).toBe(1);
		expect(proxy.refused).toEqual([]);
	});

	it('answers 502 one time when no checked address can be reached, after one try for each', async () => {
		const connected: string[] = [];
		proxy = await startEgressProxy({
			resolve: resolver({ 'down.example.com': [PUBLIC, '93.184.216.35', PUBLIC] }),
			connect: (address) => {
				connected.push(address);
				return connect({ host: '127.0.0.1', port: 1 });
			}
		});
		const auth = `Proxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}`;
		const answer = await ask(proxy.port, ['CONNECT down.example.com:443 HTTP/1.1', auth]);
		expect(answer).toContain(' 502 ');
		expect(answer.match(/HTTP\/1\.1/g)).toHaveLength(1);
		// An answer that comes two times is tried one time.
		expect(connected).toEqual([PUBLIC, '93.184.216.35']);
		expect(proxy.connections).toBe(0);
		expect(proxy.refused).toEqual([{ host: 'down.example.com', reason: 'connect-failed' }]);
	});

	it('refuses the whole name when one answer of several is private, and tries none of its addresses', async () => {
		let opened = 0;
		proxy = await startEgressProxy({
			resolve: resolver({ 'mixed.example.com': [PUBLIC, '192.168.1.10', '93.184.216.35'], 'mixed-last.example.com': [PUBLIC, '93.184.216.35', '10.0.0.5'] }),
			connect: () => {
				opened += 1;
				return connect({ host: '127.0.0.1', port: 1 });
			}
		});
		const auth = `Proxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}`;
		expect(await ask(proxy.port, ['CONNECT mixed.example.com:443 HTTP/1.1', auth])).toContain(' 403 ');
		expect(await ask(proxy.port, ['CONNECT mixed-last.example.com:443 HTTP/1.1', auth])).toContain(' 403 ');
		expect(opened).toBe(0);
		expect(proxy.refused.map((entry) => entry.reason)).toEqual(['special-use-address', 'special-use-address']);
	});

	it('refuses private destinations, other ports, plain requests and a client without the password, and opens no connection for them', async () => {
		let opened = 0;
		proxy = await startEgressProxy({
			resolve: resolver({ 'private.example.com': ['192.168.0.20'], 'cdn.example.com': [PUBLIC] }),
			connect: () => {
				opened += 1;
				return connect({ host: '127.0.0.1', port: 1 });
			}
		});
		const auth = `Proxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}`;
		const cases: Array<[string, string[], string]> = [
			['a name that resolves to a private address', ['CONNECT private.example.com:443 HTTP/1.1', auth], '403'],
			['this computer by name', ['CONNECT localhost:443 HTTP/1.1', auth], '403'],
			['this computer by address', ['CONNECT 127.0.0.1:443 HTTP/1.1', auth], '403'],
			['a private address', ['CONNECT 10.0.0.1:443 HTTP/1.1', auth], '403'],
			['another port', ['CONNECT cdn.example.com:8443 HTTP/1.1', auth], '403'],
			['a plain request, not a tunnel', ['GET http://cdn.example.com/ HTTP/1.1', 'Host: cdn.example.com', auth], '403'],
			['no password', ['CONNECT cdn.example.com:443 HTTP/1.1'], '407'],
			['a wrong password', ['CONNECT cdn.example.com:443 HTTP/1.1', 'Proxy-Authorization: Basic Y2FwdHVyZTp3cm9uZw=='], '407']
		];
		for (const [label, lines, status] of cases) expect(await ask(proxy.port, lines), label).toContain(` ${status} `);
		expect(opened).toBe(0);
		expect(proxy.connections).toBe(0);
		expect(proxy.refused.map((entry) => entry.reason)).toEqual(['special-use-address', 'local-name', 'address-literal', 'address-literal', 'port', 'not-connect', 'not-authorized', 'not-authorized']);
		// The password is in no refusal record.
		expect(JSON.stringify(proxy.refused)).not.toContain(proxy.password);
	});

	it('gives Chrome switches that leave no direct path: all traffic to the proxy, this computer included, and no UDP outside it', async () => {
		const switches = egressProxySwitches(4321);
		expect(switches).toContain('--proxy-server=http://127.0.0.1:4321');
		expect(switches).toContain('--proxy-bypass-list=<-loopback>');
		expect(switches).toContain('--disable-quic');
		expect(switches.some((flag) => flag.includes('disable_non_proxied_udp'))).toBe(true);
	});

	it('tells the capture policy its exact address and port, and the policy then takes an answer from this proxy only', async () => {
		proxy = await startEgressProxy({ resolve: resolver({}) });
		const connection = egressProxyConnection(proxy);
		expect(connection).toEqual({ kind: 'local-filter-proxy', address: '127.0.0.1', port: proxy.port });
		// The address in the Chrome switch is the address that the policy is told.
		expect(egressProxySwitches(proxy.port)).toContain(`--proxy-server=http://${connection.address}:${connection.port}`);
		let onResponse: ((response: CapturePolicyResponse) => void) | undefined;
		const page = {
			setRequestInterception: async () => undefined,
			on: (event: string, handler: never) => void (event === 'response' ? (onResponse = handler) : undefined),
			mainFrame: () => ({})
		} as unknown as CapturePolicyPage;
		const report = await applyCapturePolicy(page, () => 'https://example-template.webflow.io', 'enforce', connection);
		const answer = (ip: string, port: number) => onResponse!({ url: () => 'https://cdn.example.com/a.png', remoteAddress: () => ({ ip, port }) });
		// What Chrome reports for each answer through the proxy: the proxy's own address and port.
		answer('127.0.0.1', proxy.port);
		expect(report.addressViolation).toBeNull();
		// Another program on this computer, on another port.
		answer('127.0.0.1', proxy.port === 65535 ? 65534 : proxy.port + 1);
		expect(report.addressViolation).toEqual({ host: 'cdn.example.com' });
	});

	it('opens nothing for a name lookup that answers after the close began, or after its client went away', async () => {
		let opened = 0;
		const answers: Array<() => void> = [];
		// A resolver that answers only when the test says so.
		const slow = (): Promise<string[]> => new Promise((done) => answers.push(() => done([PUBLIC])));
		const count = () => {
			opened += 1;
			return connect({ host: '127.0.0.1', port: 1 });
		};
		proxy = await startEgressProxy({ resolve: slow, connect: count });
		const auth = `Proxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}`;
		const open = (target: string): Socket => {
			const socket = connect({ host: '127.0.0.1', port: proxy!.port });
			socket.on('error', () => undefined);
			socket.write(`CONNECT ${target}:443 HTTP/1.1\r\n${auth}\r\n\r\n`);
			return socket;
		};
		const until = async (test: () => boolean) => {
			for (let tries = 0; tries < 200 && !test(); tries += 1) await new Promise((done) => setTimeout(done, 5));
		};
		// 1. The client goes away while its name is looked up. The answer comes later: no connection is opened.
		const gone = open('cdn.example.com');
		await until(() => answers.length === 1);
		expect(proxy.openTunnels).toBe(1);
		gone.destroy();
		await until(() => proxy!.openTunnels === 0);
		answers.splice(0).forEach((answer) => answer());
		await new Promise((done) => setTimeout(done, 30));
		expect(opened).toBe(0);

		// 2. The proxy closes while a name is looked up. The close comes back in its bound, and the late answer opens nothing.
		open('other.example.com');
		await until(() => answers.length === 1);
		const startedAt = Date.now();
		const closing = proxy.close();
		await new Promise((done) => setTimeout(done, 20));
		answers.splice(0).forEach((answer) => answer());
		await closing;
		expect(Date.now() - startedAt).toBeLessThan(EGRESS_PROXY_LIMITS.closeDrainMs + 1000);
		await new Promise((done) => setTimeout(done, 30));
		expect(opened).toBe(0);
		expect(proxy.connections).toBe(0);
		expect(proxy.openTunnels).toBe(0);
	});

	it('comes back from the close in its bound also when a name lookup never answers', async () => {
		let opened = 0;
		proxy = await startEgressProxy({ resolve: () => new Promise(() => undefined), connect: () => ((opened += 1), connect({ host: '127.0.0.1', port: 1 })) });
		const socket = connect({ host: '127.0.0.1', port: proxy.port });
		socket.on('error', () => undefined);
		socket.write(`CONNECT cdn.example.com:443 HTTP/1.1\r\nProxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}\r\n\r\n`);
		await new Promise((done) => setTimeout(done, 50));
		const startedAt = Date.now();
		await proxy.close();
		expect(Date.now() - startedAt).toBeLessThan(EGRESS_PROXY_LIMITS.closeDrainMs + 1000);
		expect(opened).toBe(0);
	});

	it('keeps a count of all refusals and a bounded sample of them, and has a limit for tunnels at one time', async () => {
		proxy = await startEgressProxy({ resolve: () => new Promise(() => undefined) });
		// Many requests with no password, as another program on this computer could send them.
		const total = EGRESS_PROXY_LIMITS.maxRefusedKept * 3;
		for (let index = 0; index < total; index += 1) expect(await ask(proxy.port, ['CONNECT cdn.example.com:443 HTTP/1.1'])).toContain(' 407 ');
		expect(proxy.refusedCount).toBe(total);
		expect(proxy.refused.length).toBe(EGRESS_PROXY_LIMITS.maxRefusedKept);

		// Tunnels at one time: the lookups never answer here, so each one stays open. One more than the limit is refused.
		const auth = `Proxy-Authorization: Basic ${Buffer.from(`capture:${proxy.password}`).toString('base64')}`;
		const held: Socket[] = [];
		for (let index = 0; index < EGRESS_PROXY_LIMITS.maxTunnels; index += 1) {
			const socket = connect({ host: '127.0.0.1', port: proxy.port });
			socket.on('error', () => undefined);
			socket.write(`CONNECT host-${index}.example.com:443 HTTP/1.1\r\n${auth}\r\n\r\n`);
			held.push(socket);
		}
		for (let tries = 0; tries < 200 && proxy.openTunnels < EGRESS_PROXY_LIMITS.maxTunnels; tries += 1) await new Promise((done) => setTimeout(done, 5));
		expect(proxy.openTunnels).toBe(EGRESS_PROXY_LIMITS.maxTunnels);
		expect(await ask(proxy.port, ['CONNECT one-more.example.com:443 HTTP/1.1', auth])).toContain(' 503 ');
		expect(proxy.refusedCount).toBe(total + 1);
		// A tunnel that ends gives its place back.
		held[0].destroy();
		for (let tries = 0; tries < 200 && proxy.openTunnels === EGRESS_PROXY_LIMITS.maxTunnels; tries += 1) await new Promise((done) => setTimeout(done, 5));
		expect(proxy.openTunnels).toBe(EGRESS_PROXY_LIMITS.maxTunnels - 1);
		held.forEach((socket) => socket.destroy());
	});
});
