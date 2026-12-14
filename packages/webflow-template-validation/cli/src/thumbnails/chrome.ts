/**
 * A small Chrome client for the `thumbnails` command.
 *
 * The CLI ships as one file with no dependencies, so it does not bundle a
 * browser library and never downloads a browser. It starts a Chrome (or Edge,
 * Chromium, Brave) that is already installed on this computer, headless and
 * with a temporary profile, and talks to it over the DevTools pipe
 * (`--remote-debugging-pipe`): no network port is opened.
 *
 * Only the page methods that the thumbnail core uses are implemented
 * (ThumbnailBrowser in webflow-template-review-mcp/src/thumbnail-options-capture.ts).
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import type {
	ThumbnailBrowser,
	ThumbnailBrowserResponse,
	ThumbnailBrowserPage,
	ThumbnailBrowserRequest
} from '../../../../webflow-template-review-mcp/src/thumbnail-options-capture.ts';

export class ChromeNotFoundError extends Error {
	constructor(readonly searched: string[]) {
		super('No Chrome, Edge, Chromium or Brave was found on this computer.');
		this.name = 'ChromeNotFoundError';
	}
}

/** Install paths of Chromium browsers, in the order they are tried. */
export function chromeCandidates(platform: NodeJS.Platform, env: Record<string, string | undefined>): string[] {
	if (platform === 'darwin') {
		const apps = [
			'Google Chrome.app/Contents/MacOS/Google Chrome',
			'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
			'Chromium.app/Contents/MacOS/Chromium',
			'Brave Browser.app/Contents/MacOS/Brave Browser'
		];
		const roots = ['/Applications', ...(env.HOME ? [`${env.HOME}/Applications`] : [])];
		return roots.flatMap((root) => apps.map((app) => `${root}/${app}`));
	}
	if (platform === 'win32') {
		const apps = [
			'Google\\Chrome\\Application\\chrome.exe',
			'Microsoft\\Edge\\Application\\msedge.exe',
			'Chromium\\Application\\chrome.exe',
			'BraveSoftware\\Brave-Browser\\Application\\brave.exe'
		];
		const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter((root): root is string => Boolean(root));
		return roots.flatMap((root) => apps.map((app) => `${root}\\${app}`));
	}
	return [
		'/usr/bin/google-chrome',
		'/usr/bin/google-chrome-stable',
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser',
		'/snap/bin/chromium',
		'/usr/bin/microsoft-edge',
		'/usr/bin/brave-browser'
	];
}

/**
 * The browser to start: --chrome, then the CHROME_PATH variable, then the
 * install paths. A path that was given but does not exist is an error; the
 * command does not fall back to another browser without a word.
 */
export function findChrome(options: {
	explicit?: string;
	env?: Record<string, string | undefined>;
	platform?: NodeJS.Platform;
	exists?: (path: string) => boolean;
}): string {
	const env = options.env ?? process.env;
	const exists = options.exists ?? existsSync;
	const given = options.explicit ?? env.CHROME_PATH;
	if (given) {
		if (exists(given)) return given;
		throw new ChromeNotFoundError([given]);
	}
	const candidates = chromeCandidates(options.platform ?? process.platform, env);
	const found = candidates.find((candidate) => exists(candidate));
	if (!found) throw new ChromeNotFoundError(candidates);
	return found;
}

interface Pending {
	resolve: (value: Record<string, unknown>) => void;
	reject: (error: Error) => void;
}

type Listener = (params: Record<string, unknown>) => void;

/** JSON messages over the DevTools pipe, each ended by a zero byte. */
class Connection {
	private nextId = 1;
	private readonly pending = new Map<number, Pending>();
	private readonly listeners = new Map<string, Set<Listener>>();
	private buffer = '';
	private closed = false;

	constructor(
		private readonly input: Writable,
		output: Readable
	) {
		output.setEncoding('utf8');
		output.on('data', (chunk: string) => this.read(chunk));
		output.on('close', () => this.close(new Error('The browser closed.')));
		input.on('error', () => undefined);
	}

	private read(chunk: string): void {
		this.buffer += chunk;
		let end = this.buffer.indexOf('\0');
		while (end >= 0) {
			const raw = this.buffer.slice(0, end);
			this.buffer = this.buffer.slice(end + 1);
			end = this.buffer.indexOf('\0');
			let message: { id?: number; method?: string; sessionId?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message?: string } };
			try {
				message = JSON.parse(raw);
			} catch {
				continue;
			}
			if (typeof message.id === 'number') {
				const waiter = this.pending.get(message.id);
				this.pending.delete(message.id);
				if (!waiter) continue;
				if (message.error) waiter.reject(new Error(message.error.message ?? 'Browser command failed.'));
				else waiter.resolve(message.result ?? {});
			} else if (message.method) {
				for (const listener of this.listeners.get(`${message.sessionId ?? ''}:${message.method}`) ?? []) listener(message.params ?? {});
			}
		}
	}

	send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
		if (this.closed) return Promise.reject(new Error('The browser closed.'));
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.input.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
		});
	}

	on(sessionId: string, method: string, listener: Listener): () => void {
		const key = `${sessionId}:${method}`;
		const set = this.listeners.get(key) ?? new Set<Listener>();
		set.add(listener);
		this.listeners.set(key, set);
		return () => set.delete(listener);
	}

	close(error: Error): void {
		if (this.closed) return;
		this.closed = true;
		for (const waiter of this.pending.values()) waiter.reject(error);
		this.pending.clear();
	}
}

function timeoutError(message: string): Error {
	const error = new Error(message);
	error.name = 'TimeoutError'; // the name that the thumbnail core reads as "page did not reach network idle"
	return error;
}

class Page implements ThumbnailBrowserPage {
	private currentUrl = 'about:blank';
	private mainFrameId = '';
	private readonly requestHandlers: Array<(request: ThumbnailBrowserRequest) => void> = [];
	private readonly responseHandlers: Array<(response: ThumbnailBrowserResponse) => void> = [];

	constructor(
		private readonly connection: Connection,
		private readonly targetId: string,
		private readonly sessionId: string,
		private readonly proxyAuth?: { username: string; password: string }
	) {}

	private send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
		return this.connection.send(method, params, this.sessionId);
	}

	async init(): Promise<void> {
		await this.send('Page.enable');
		await this.send('Runtime.enable');
		await this.send('Page.setLifecycleEventsEnabled', { enabled: true });
		const tree = (await this.send('Page.getFrameTree')) as { frameTree?: { frame?: { id?: string } } };
		this.mainFrameId = tree.frameTree?.frame?.id ?? '';
		this.connection.on(this.sessionId, 'Page.frameNavigated', (params) => {
			const frame = params.frame as { id?: string; parentId?: string; url?: string } | undefined;
			if (frame && !frame.parentId && frame.url) this.currentUrl = frame.url;
		});
		// The address that answered each request, for the check of the network policy.
		await this.send('Network.enable');
		// Chrome names the answers that it took from its cache: the memory cache by this event, the disk and
		// prefetch caches by a field of the answer. Such an answer made no connection and has no peer address.
		const servedFromCache = new Set<string>();
		this.connection.on(this.sessionId, 'Network.requestServedFromCache', (params) => {
			if (servedFromCache.size < 5000) servedFromCache.add(String(params.requestId));
		});
		this.connection.on(this.sessionId, 'Network.responseReceived', (params) => {
			const response = params.response as { url?: string; remoteIPAddress?: string; remotePort?: number; fromDiskCache?: boolean; fromPrefetchCache?: boolean } | undefined;
			const cached = response?.fromDiskCache === true || response?.fromPrefetchCache === true || servedFromCache.has(String(params.requestId));
			const seen: ThumbnailBrowserResponse = {
				url: () => String(response?.url ?? ''),
				remoteAddress: () => ({ ip: response?.remoteIPAddress, port: response?.remotePort }),
				fromCache: () => cached
			};
			for (const handler of this.responseHandlers) handler(seen);
		});
		if (this.proxyAuth) {
			const auth = this.proxyAuth;
			this.connection.on(this.sessionId, 'Fetch.authRequired', (params) => {
				const fromProxy = (params.authChallenge as { source?: string } | undefined)?.source === 'Proxy';
				// Only the proxy of this run gets the password. A site that asks for a login gets no answer.
				void this.send('Fetch.continueWithAuth', {
					requestId: String(params.requestId),
					authChallengeResponse: fromProxy ? { response: 'ProvideCredentials', username: auth.username, password: auth.password } : { response: 'CancelAuth' }
				}).catch(() => undefined);
			});
		}
		this.connection.on(this.sessionId, 'Page.navigatedWithinDocument', (params) => {
			if (params.frameId === this.mainFrameId && typeof params.url === 'string') this.currentUrl = params.url;
		});
	}

	async setViewport(viewport: { width: number; height: number; deviceScaleFactor: number }): Promise<void> {
		await this.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: false });
	}

	async setRequestInterception(enabled: boolean): Promise<void> {
		if (!enabled) {
			await this.send('Fetch.disable');
			return;
		}
		this.connection.on(this.sessionId, 'Fetch.requestPaused', (params) => {
			const requestId = String(params.requestId);
			const request: ThumbnailBrowserRequest = {
				isNavigationRequest: () => params.resourceType === 'Document',
				resourceType: () => String(params.resourceType ?? 'other').toLowerCase(),
				frame: () => params.frameId,
				url: () => String((params.request as { url?: string } | undefined)?.url ?? ''),
				abort: async () => {
					await this.send('Fetch.failRequest', { requestId, errorReason: 'Aborted' });
				},
				continue: async () => {
					await this.send('Fetch.continueRequest', { requestId });
				}
			};
			if (this.requestHandlers.length === 0) void request.continue().catch(() => undefined);
			for (const handler of this.requestHandlers) handler(request);
		});
		// With a proxy that asks for a password, Chrome hands the question to this client.
		await this.send('Fetch.enable', { patterns: [{ urlPattern: '*' }], handleAuthRequests: Boolean(this.proxyAuth) });
	}

	on(event: 'request', handler: (request: ThumbnailBrowserRequest) => void): void;
	on(event: 'response', handler: (response: ThumbnailBrowserResponse) => void): void;
	on(event: 'request' | 'response', handler: ((request: ThumbnailBrowserRequest) => void) | ((response: ThumbnailBrowserResponse) => void)): void {
		if (event === 'request') this.requestHandlers.push(handler as (request: ThumbnailBrowserRequest) => void);
		else this.responseHandlers.push(handler as (response: ThumbnailBrowserResponse) => void);
	}

	/** Adds a script that runs in every document of this page before the page's own code. */
	async evaluateOnNewDocument(script: string): Promise<void> {
		await this.send('Page.addScriptToEvaluateOnNewDocument', { source: script });
	}

	mainFrame(): unknown {
		return this.mainFrameId;
	}

	/** Loads the page and waits for the load event and for Chrome's "network idle" (no connection for 500 ms). */
	async goto(url: string, options: { waitUntil: 'networkidle0'; timeout: number }): Promise<void> {
		const seen = new Map<string, Set<string>>();
		let loaderId = '';
		let done: (() => void) | undefined;
		const check = () => {
			const names = seen.get(loaderId);
			if (loaderId && names?.has('load') && names.has('networkIdle')) done?.();
		};
		const off = this.connection.on(this.sessionId, 'Page.lifecycleEvent', (params) => {
			if (params.frameId !== this.mainFrameId) return;
			const key = String(params.loaderId);
			const names = seen.get(key) ?? new Set<string>();
			names.add(String(params.name));
			seen.set(key, names);
			check();
		});
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const idle = new Promise<void>((resolve) => {
				done = resolve;
			});
			const limit = new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(timeoutError(`Navigation timeout of ${options.timeout} ms exceeded`)), options.timeout);
			});
			const navigated = (await Promise.race([this.send('Page.navigate', { url }), limit])) as { loaderId?: string; errorText?: string };
			if (navigated.errorText) throw new Error(`${navigated.errorText} at ${url}`);
			loaderId = navigated.loaderId ?? '';
			check();
			await Promise.race([idle, limit]);
		} finally {
			if (timer) clearTimeout(timer);
			off();
		}
	}

	async setContent(html: string): Promise<void> {
		await this.evaluate(`(function (html) { document.open(); document.write(html); document.close(); return true; })(${JSON.stringify(html)})`);
	}

	async evaluate(script: string): Promise<unknown> {
		const response = (await this.send('Runtime.evaluate', { expression: script, awaitPromise: true, returnByValue: true })) as {
			result?: { value?: unknown };
			exceptionDetails?: { text?: string; exception?: { description?: string } };
		};
		if (response.exceptionDetails) {
			throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text ?? 'Page script failed.');
		}
		return response.result?.value;
	}

	async screenshot(options: {
		type: 'png' | 'webp';
		quality?: number;
		encoding: 'base64';
		clip?: { x: number; y: number; width: number; height: number };
		captureBeyondViewport?: boolean;
	}): Promise<string> {
		const response = (await this.send('Page.captureScreenshot', {
			format: options.type,
			...(options.quality === undefined ? {} : { quality: options.quality }),
			...(options.clip ? { clip: { ...options.clip, scale: 1 } } : {}),
			...(options.captureBeyondViewport === undefined ? {} : { captureBeyondViewport: options.captureBeyondViewport })
		})) as { data?: string };
		return response.data ?? '';
	}

	async bringToFront(): Promise<void> {
		await this.send('Page.bringToFront');
	}

	url(): string {
		return this.currentUrl;
	}

	async title(): Promise<string> {
		return String((await this.evaluate('document.title')) ?? '');
	}

	async close(): Promise<void> {
		await this.connection.send('Target.closeTarget', { targetId: this.targetId });
	}
}

export interface LaunchedChrome extends ThumbnailBrowser {
	close(): Promise<void>;
}

/** Starts the browser at `executablePath`, headless, with a temporary profile that is deleted on close. */
export async function launchChrome(executablePath: string, options: { extraSwitches?: string[]; proxyAuth?: { username: string; password: string } } = {}): Promise<LaunchedChrome> {
	const profile = mkdtempSync(join(tmpdir(), 'wf-template-thumbnails-'));
	let child: ChildProcess;
	try {
		child = spawn(
			executablePath,
			[
				'--headless=new',
				'--remote-debugging-pipe',
				`--user-data-dir=${profile}`,
				'--no-first-run',
				'--no-default-browser-check',
				'--disable-extensions',
				'--disable-sync',
				'--mute-audio',
				'--hide-scrollbars',
				// A page in the background must keep its animations running while the other page is in use.
				'--disable-background-timer-throttling',
				'--disable-renderer-backgrounding',
				'--disable-backgrounding-occluded-windows',
				...(options.extraSwitches ?? []),
				'about:blank'
			],
			{ stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] }
		);
	} catch (error) {
		rmSync(profile, { recursive: true, force: true });
		throw error;
	}
	const started = new Promise<void>((resolve, reject) => {
		child.once('spawn', () => resolve());
		child.once('error', (error) => reject(error));
	});
	const cleanup = () => {
		if (child.exitCode === null) child.kill();
		try {
			rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
		} catch {
			// A locked temporary profile is left for the system to clear.
		}
	};
	try {
		await started;
	} catch (error) {
		cleanup();
		throw error;
	}
	const connection = new Connection(child.stdio[3] as Writable, child.stdio[4] as Readable);
	child.once('exit', () => connection.close(new Error('The browser closed.')));
	return {
		async newPage(): Promise<ThumbnailBrowserPage> {
			const { targetId } = (await connection.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
			const { sessionId } = (await connection.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
			const page = new Page(connection, targetId, sessionId, options.proxyAuth);
			await page.init();
			return page;
		},
		async close(): Promise<void> {
			await Promise.race([connection.send('Browser.close').catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2000))]);
			await new Promise<void>((resolve) => {
				if (child.exitCode !== null) resolve();
				else {
					child.once('exit', () => resolve());
					setTimeout(resolve, 2000);
				}
			});
			cleanup();
		}
	};
}
