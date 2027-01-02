import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--disable-background-networking'] });
try {
  const page = await browser.newPage();
  // A secure local origin for WebCrypto; fulfill locally, with all other requests blocked.
  await page.route('**/*', route => route.request().url() === 'http://localhost/' ? route.fulfill({ body: '<html></html>', contentType: 'text/html' }) : route.abort());
  await page.goto('http://localhost/');
  await page.addScriptTag({ content: (await readFile(new URL('./adapter.mjs', import.meta.url), 'utf8')).replace('export class BrowserPeer', 'window.BrowserPeer = class BrowserPeer') });
  const result = await page.evaluate(async () => {
    const a = 'a'.repeat(64), b = 'b'.repeat(64), failures = [], received = [];
    let receiver;
    const tx = new BrowserPeer({ signaling: { authed: true, peerId: a, sendSignal: m => { receiver.handleSignal({ ...m, from: a }).catch(e => failures.push(e.message)); return true; } }, binding: { localPeerKey: a, remotePeerKey: b, sessionId: 's' }, onFrame() {}, onFallback: r => failures.push(r) });
    receiver = new BrowserPeer({ signaling: { authed: true, peerId: b, sendSignal: m => { tx.handleSignal({ ...m, from: b }).catch(e => failures.push(e.message)); return true; } }, binding: { localPeerKey: b, remotePeerKey: a, sessionId: 's' }, onFrame: bytes => received.push(new TextDecoder().decode(bytes)), onFallback: r => failures.push(r) });
    try {
      await tx.connect();
      const until = Date.now() + 10000;
      while (tx.dc.readyState !== 'open') { if (Date.now() > until || failures.length) throw Error(JSON.stringify(failures)); await new Promise(r => setTimeout(r, 25)); }
      const text = JSON.stringify({ type: 'cipher', sessionId: 's', seq: 1, nonce: 'opaque', ciphertext: 'opaque' });
      tx.dc.send(new TextEncoder().encode(text));
      while (!receiver.pending.size) { if (Date.now() > until || failures.length) throw Error('receive timeout ' + failures); await new Promise(r => setTimeout(r, 25)); }
      if (received.length) throw Error('delivered without relay authority');
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(n => n.toString(16).padStart(2, '0')).join('');
      receiver.authorize({ peerKey: a, sessionId: 's', digest });
      if (received[0] !== text || failures.length) throw Error('delivery mismatch ' + failures);
      return { browser: navigator.userAgent, rawChannel: tx.dc.label, withheldBeforeAuthorization: true, exactBytesDelivered: true, iceServers: tx.pc.getConfiguration().iceServers };
    } finally { tx.revoke(); receiver.revoke(); }
  });
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
