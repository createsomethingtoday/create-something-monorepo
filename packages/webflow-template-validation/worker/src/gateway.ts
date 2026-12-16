/**
 * Requests that come through the Marketplace Validator Gateway.
 *
 * The gateway is an app on Webflow Cloud that gives this worker a Webflow
 * address. It calls this worker from another Cloudflare Worker, so Cloudflare
 * sets one fixed CF-Connecting-IP on all its requests. Without more data, all
 * creators behind the gateway share one start limit.
 *
 * The gateway sends a shared key (the worker secret VALIDATOR_GATEWAY_KEY, a
 * comma list while a key is rotated) and the address of the creator. With a
 * valid key:
 * - the creator's address is the client address (start limit, client hash);
 * - links in an answer start with VALIDATOR_GATEWAY_PUBLIC_BASE, so the client
 *   stays on the Webflow address.
 *
 * With no secret set, or with a wrong key, the two headers are ignored and the
 * request is a direct request.
 */

import { readKeyMatches } from './latest-access';

export const GATEWAY_KEY_HEADER = 'X-Validator-Gateway-Key';
export const GATEWAY_CLIENT_ADDRESS_HEADER = 'X-Validator-Gateway-Client-Address';

export type RequestSource = {
	viaGateway: boolean;
	/** The network address that started the request. Null for a service binding. */
	clientAddress: string | null;
	/** Scheme, host and path prefix for links in an answer. No slash at the end. */
	linkBase: string;
};

/** IPv4 or IPv6 text. The value is only a counter key, so the test is on characters and length. */
const NETWORK_ADDRESS = /^[0-9a-f:.]{2,45}$/i;

function readString(env: unknown, key: string): string {
	const value = (env as Record<string, unknown> | undefined)?.[key];
	return typeof value === 'string' ? value.trim() : '';
}

export async function readRequestSource(request: Request, env: unknown): Promise<RequestSource> {
	const direct: RequestSource = {
		viaGateway: false,
		clientAddress: request.headers.get('CF-Connecting-IP'),
		linkBase: new URL(request.url).origin
	};
	if (!(await readKeyMatches(request.headers.get(GATEWAY_KEY_HEADER), readString(env, 'VALIDATOR_GATEWAY_KEY')))) return direct;

	const creatorAddress = request.headers.get(GATEWAY_CLIENT_ADDRESS_HEADER)?.trim() ?? '';
	const publicBase = readString(env, 'VALIDATOR_GATEWAY_PUBLIC_BASE').replace(/\/+$/, '');
	return {
		viaGateway: true,
		clientAddress: NETWORK_ADDRESS.test(creatorAddress) ? creatorAddress : direct.clientAddress,
		linkBase: publicBase.startsWith('https://') ? publicBase : direct.linkBase
	};
}
