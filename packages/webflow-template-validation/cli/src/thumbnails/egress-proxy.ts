/**
 * A filtering proxy for the `thumbnails` command.
 *
 * A published template is not trusted content, and the capture runs on the
 * creator's own computer, which sits inside a home or office network. The
 * request rules of the capture (capture-network-policy.ts) look at addresses
 * as text; they cannot know what a public name resolves to. This proxy closes
 * that gap. Chrome is started so that every connection of every page, frame
 * and worker goes through it, and for each connection the proxy:
 *
 * - takes `CONNECT host:443` only (https on the default port);
 * - refuses an address literal and a name for local use;
 * - resolves the name itself, refuses when any answer is an address for
 *   private, loopback, link-local or other special use, and then connects to
 *   the address it checked, not to the name. So a name cannot give a public
 *   address for the check and another one for the connection.
 *
 * It listens on 127.0.0.1 on a port chosen by the system, for the time of one
 * run, and it serves only a client that knows the run's own password.
 */

import { lookup as dnsLookup } from 'node:dns';
import { createServer, type Server } from 'node:http';
import { connect as netConnect, type Socket } from 'node:net';
import { randomBytes } from 'node:crypto';

import { checkCaptureRequest, isSpecialUseAddress, type LocalFilterProxyConnection } from '../../../../webflow-template-review-mcp/src/capture-network-policy';

export type EgressRefusal = 'not-connect' | 'not-authorized' | 'bad-target' | 'port' | 'address-literal' | 'local-name' | 'no-address' | 'special-use-address' | 'connect-failed';

export interface EgressProxy {
	port: number;
	/** The password that Chrome must send. It is made for this run and is never written to a file. */
	password: string;
	/** Hosts and reasons of refused connections. No path: a tunnel hides it. */
	refused: Array<{ host: string; reason: EgressRefusal }>;
	connections: number;
	close(): Promise<void>;
}

export interface EgressProxyOptions {
	/** All addresses of a name. The default asks the system resolver. */
	resolve?: (hostname: string) => Promise<string[]>;
	/** Opens the outgoing connection. The default is a TCP connection. */
	connect?: (address: string, port: number) => Socket;
	connectTimeoutMs?: number;
}

function systemResolve(hostname: string): Promise<string[]> {
	return new Promise((resolve, reject) => {
		dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
			if (error) reject(error);
			else resolve(addresses.map((entry) => entry.address));
		});
	});
}

/** The decision for one CONNECT target, and the address to connect to when it is allowed. */
export async function decideEgress(target: string, resolve: (hostname: string) => Promise<string[]>): Promise<{ ok: true; host: string; address: string } | { ok: false; host: string; reason: EgressRefusal }> {
	const match = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(target);
	if (!match) return { ok: false, host: '', reason: 'bad-target' };
	const host = match[1].toLowerCase();
	if (match[2] !== '443') return { ok: false, host, reason: 'port' };
	// The same text rules as for a request of the page: no address literal, no local name.
	const verdict = checkCaptureRequest(`https://${host}/`);
	if (!verdict.allowed) return { ok: false, host, reason: verdict.reason === 'address-literal' ? 'address-literal' : verdict.reason === 'local-name' ? 'local-name' : 'bad-target' };
	let addresses: string[];
	try {
		addresses = await resolve(host);
	} catch {
		return { ok: false, host, reason: 'no-address' };
	}
	if (addresses.length === 0) return { ok: false, host, reason: 'no-address' };
	// Every answer must be public. One private answer among public ones is enough to refuse the name.
	if (addresses.some((address) => isSpecialUseAddress(address))) return { ok: false, host, reason: 'special-use-address' };
	return { ok: true, host, address: addresses[0] };
}

/** The one address that the proxy listens on. */
export const EGRESS_PROXY_ADDRESS = '127.0.0.1';

/**
 * What the capture policy is told about this proxy: its exact address and
 * port. The policy then takes an answer only from this proxy, and from no
 * other address or port of this computer.
 */
export function egressProxyConnection(proxy: Pick<EgressProxy, 'port'>): LocalFilterProxyConnection {
	return { kind: 'local-filter-proxy', address: EGRESS_PROXY_ADDRESS, port: proxy.port };
}

/** Starts the proxy on 127.0.0.1. */
export async function startEgressProxy(options: EgressProxyOptions = {}): Promise<EgressProxy> {
	const resolve = options.resolve ?? systemResolve;
	const connect = options.connect ?? ((address: string, port: number) => netConnect({ host: address, port }));
	const password = randomBytes(24).toString('hex');
	const expected = `Basic ${Buffer.from(`capture:${password}`).toString('base64')}`;
	const refused: EgressProxy['refused'] = [];
	const sockets = new Set<Socket>();
	const state = { connections: 0 };

	// A plain HTTP request through the proxy (not a tunnel) is never served.
	const server: Server = createServer((_request, response) => {
		refused.push({ host: '', reason: 'not-connect' });
		response.writeHead(403, { Connection: 'close' });
		response.end();
	});
	server.on('connect', (request, client: Socket) => {
		sockets.add(client);
		client.on('close', () => sockets.delete(client));
		client.on('error', () => client.destroy());
		const deny = (host: string, reason: EgressRefusal, status = '403 Forbidden', extra = ''): void => {
			refused.push({ host, reason });
			client.end(`HTTP/1.1 ${status}\r\n${extra}Connection: close\r\n\r\n`);
		};
		if (request.headers['proxy-authorization'] !== expected) {
			// Another program on this computer cannot use the proxy as an open relay.
			deny('', 'not-authorized', '407 Proxy Authentication Required', 'Proxy-Authenticate: Basic realm="capture"\r\n');
			return;
		}
		void decideEgress(request.url ?? '', resolve).then((decision) => {
			if (!decision.ok) {
				deny(decision.host, decision.reason);
				return;
			}
			const upstream = connect(decision.address, 443);
			sockets.add(upstream);
			upstream.on('close', () => sockets.delete(upstream));
			const timer = setTimeout(() => upstream.destroy(new Error('connect timeout')), options.connectTimeoutMs ?? 15_000);
			upstream.once('connect', () => {
				clearTimeout(timer);
				state.connections += 1;
				client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
				upstream.pipe(client);
				client.pipe(upstream);
			});
			upstream.on('error', () => {
				clearTimeout(timer);
				if (!client.destroyed && client.bytesWritten === 0) deny(decision.host, 'connect-failed', '502 Bad Gateway');
				else client.destroy();
			});
			client.on('close', () => upstream.destroy());
		});
	});
	await new Promise<void>((resolveListen, reject) => {
		server.once('error', reject);
		server.listen(0, EGRESS_PROXY_ADDRESS, () => resolveListen());
	});
	const address = server.address();
	const port = typeof address === 'object' && address ? address.port : 0;
	return {
		port,
		password,
		refused,
		get connections() {
			return state.connections;
		},
		async close() {
			for (const socket of sockets) socket.destroy();
			await new Promise<void>((done) => server.close(() => done()));
		}
	};
}

/**
 * The Chrome switches that send every connection through the proxy:
 * - `--proxy-server`: all http and https traffic, of every page, frame and worker;
 * - `--proxy-bypass-list=<-loopback>`: also the names and addresses of this
 *   computer, which Chrome would otherwise reach directly;
 * - no QUIC and no peer connection outside the proxy: they use UDP, which an
 *   HTTP proxy does not carry.
 */
export function egressProxySwitches(port: number): string[] {
	return [`--proxy-server=http://${EGRESS_PROXY_ADDRESS}:${port}`, '--proxy-bypass-list=<-loopback>', '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp'];
}
