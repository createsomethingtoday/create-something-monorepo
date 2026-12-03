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
 *   an address it checked, not to the name. So a name cannot give a public
 *   address for the check and another one for the connection. When the first
 *   checked address cannot be reached (an IPv6 answer on a network with no
 *   IPv6, for example), it tries the next checked address: the browser cannot
 *   do that itself, because it sees only the proxy.
 *
 * It listens on 127.0.0.1 on a port chosen by the system, for the time of one
 * run, and it serves only a client that knows the run's own password.
 */

import { lookup as dnsLookup } from 'node:dns';
import { createServer, type Server } from 'node:http';
import { connect as netConnect, type Socket } from 'node:net';
import { randomBytes } from 'node:crypto';

import { checkCaptureRequest, isSpecialUseAddress, type LocalFilterProxyConnection } from '../../../../webflow-template-review-mcp/src/capture-network-policy';

export type EgressRefusal = 'not-connect' | 'not-authorized' | 'bad-target' | 'port' | 'address-literal' | 'local-name' | 'no-address' | 'special-use-address' | 'connect-failed' | 'too-many-tunnels';

export interface EgressProxy {
	port: number;
	/** The password that Chrome must send. It is made for this run and is never written to a file. */
	password: string;
	/** Hosts and reasons of refused connections: a sample of at most EGRESS_PROXY_LIMITS.maxRefusedKept. No path: a tunnel hides it. */
	refused: Array<{ host: string; reason: EgressRefusal }>;
	/** All refusals, also the ones that are not in the sample. */
	refusedCount: number;
	connections: number;
	/** Tunnels that are open or wait for their name lookup now. */
	openTunnels: number;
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

/**
 * The decision for one CONNECT target, and the addresses to connect to when it is allowed: every answer of the
 * name, each one checked, in the order of the resolver. The proxy connects to these literals only.
 */
export async function decideEgress(target: string, resolve: (hostname: string) => Promise<string[]>): Promise<{ ok: true; host: string; addresses: string[] } | { ok: false; host: string; reason: EgressRefusal }> {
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
	return { ok: true, host, addresses: [...new Set(addresses)].slice(0, EGRESS_PROXY_LIMITS.maxAddressesTried) };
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

/** Limits of one proxy. */
export const EGRESS_PROXY_LIMITS = {
	/** Tunnels at one time, the ones that still wait for their name lookup included. Chrome opens at most 32 connections to one proxy. */
	maxTunnels: 64,
	/** Refusals that are kept for the report. All are counted. */
	maxRefusedKept: 50,
	/** Checked addresses of one name that are tried in turn. More answers than this are not tried. */
	maxAddressesTried: 6,
	/** The time for one address when another checked address is left to try. The last address gets the full connect time. */
	connectAttemptMs: 5_000,
	/** The close waits this long for the name lookups that are under way. Their answers open nothing after the close has begun. */
	closeDrainMs: 2_000
} as const;

/** Starts the proxy on 127.0.0.1. */
export async function startEgressProxy(options: EgressProxyOptions = {}): Promise<EgressProxy> {
	const resolve = options.resolve ?? systemResolve;
	const connect = options.connect ?? ((address: string, port: number) => netConnect({ host: address, port }));
	const password = randomBytes(24).toString('hex');
	const expected = `Basic ${Buffer.from(`capture:${password}`).toString('base64')}`;
	const refused: EgressProxy['refused'] = [];
	const sockets = new Set<Socket>();
	const pending = new Set<Promise<void>>();
	const state = { connections: 0, refusedCount: 0, tunnels: 0, closing: false };
	// Every refusal is counted. Only a bounded sample is kept, so a flood of refused requests cannot fill the memory.
	const note = (host: string, reason: EgressRefusal): void => {
		state.refusedCount += 1;
		if (refused.length < EGRESS_PROXY_LIMITS.maxRefusedKept) refused.push({ host, reason });
	};

	// A plain HTTP request through the proxy (not a tunnel) is never served.
	const server: Server = createServer((_request, response) => {
		note('', 'not-connect');
		response.writeHead(403, { Connection: 'close' });
		response.end();
	});
	server.on('connect', (request, client: Socket) => {
		let clientGone = false;
		let upstream: Socket | undefined;
		let counted = false;
		const leave = (): void => {
			if (counted) state.tunnels -= 1;
			counted = false;
		};
		sockets.add(client);
		// The listener is here from the first moment: a client that closes while its name is looked up is seen.
		client.on('close', () => {
			clientGone = true;
			sockets.delete(client);
			leave();
			upstream?.destroy();
		});
		client.on('error', () => client.destroy());
		// The proxy reads from the client from the first moment. A connection that is not read does not show that its
		// other side closed. A client sends nothing before the tunnel is open, so bytes that come now end the connection.
		const early = (): void => void client.destroy();
		client.on('data', early);
		// The server keeps a connection half open when the other side ends it. Here the end of the client is the end of the tunnel.
		client.on('end', () => client.destroy());
		client.resume();
		const deny = (host: string, reason: EgressRefusal, status = '403 Forbidden', extra = ''): void => {
			note(host, reason);
			if (!client.destroyed) client.end(`HTTP/1.1 ${status}\r\n${extra}Connection: close\r\n\r\n`);
		};
		if (state.closing) {
			client.destroy();
			return;
		}
		if (request.headers['proxy-authorization'] !== expected) {
			// Another program on this computer cannot use the proxy as an open relay.
			deny('', 'not-authorized', '407 Proxy Authentication Required', 'Proxy-Authenticate: Basic realm="capture"\r\n');
			return;
		}
		if (state.tunnels >= EGRESS_PROXY_LIMITS.maxTunnels) {
			deny('', 'too-many-tunnels', '503 Service Unavailable');
			return;
		}
		state.tunnels += 1;
		counted = true;
		const work: Promise<void> = decideEgress(request.url ?? '', resolve)
			.then((decision) => {
				// The lookup took time. Nothing is opened for a client that is gone, or after the close has begun.
				if (clientGone || state.closing || client.destroyed) {
					client.destroy();
					return;
				}
				if (!decision.ok) {
					deny(decision.host, decision.reason);
					return;
				}
				// One checked address after the other, until one connects. Each is a literal that passed the check above;
				// the name is not resolved again, so no address that was not checked is ever used.
				const tryAddress = (index: number): void => {
					const last = index === decision.addresses.length - 1;
					const outgoing = connect(decision.addresses[index], 443);
					let settled = false;
					upstream = outgoing;
					sockets.add(outgoing);
					outgoing.on('close', () => sockets.delete(outgoing));
					const timer = setTimeout(() => outgoing.destroy(new Error('connect timeout')), last ? (options.connectTimeoutMs ?? 15_000) : Math.min(options.connectTimeoutMs ?? 15_000, EGRESS_PROXY_LIMITS.connectAttemptMs));
					outgoing.once('connect', () => {
						settled = true;
						clearTimeout(timer);
						if (clientGone || state.closing) {
							outgoing.destroy();
							return;
						}
						state.connections += 1;
						client.off('data', early);
						client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
						outgoing.pipe(client);
						client.pipe(outgoing);
					});
					outgoing.on('error', () => {
						clearTimeout(timer);
						if (settled) {
							client.destroy();
							return;
						}
						settled = true;
						outgoing.destroy();
						// This address did not connect. The next checked one is tried, but not for a client that is gone or after the close has begun.
						if (clientGone || state.closing || client.destroyed) {
							client.destroy();
							return;
						}
						if (!last) tryAddress(index + 1);
						else deny(decision.host, 'connect-failed', '502 Bad Gateway');
					});
					outgoing.on('close', () => clearTimeout(timer));
				};
				tryAddress(0);
			})
			.catch(() => {
				client.destroy();
			})
			.finally(() => pending.delete(work));
		pending.add(work);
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
		get refusedCount() {
			return state.refusedCount;
		},
		get connections() {
			return state.connections;
		},
		get openTunnels() {
			return state.tunnels;
		},
		async close() {
			// From here nothing new is opened: a lookup that answers later finds the flag.
			state.closing = true;
			for (const socket of sockets) socket.destroy();
			const closed = new Promise<void>((done) => server.close(() => done()));
			let timer: ReturnType<typeof setTimeout> | undefined;
			const bound = new Promise<void>((done) => {
				timer = setTimeout(done, EGRESS_PROXY_LIMITS.closeDrainMs);
			});
			// The lookups that are under way get a bounded time. What they open after it is nothing: the flag holds.
			await Promise.race([Promise.all([...pending]).then(() => closed), bound]);
			if (timer) clearTimeout(timer);
			for (const socket of sockets) socket.destroy();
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
