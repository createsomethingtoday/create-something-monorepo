const key = /^[0-9a-f]{64}$/;
const digestPattern = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/** Headless raw_datachannel adapter. Signaling and relay authority are trusted injected capabilities. */
export class BrowserPeer {
  constructor({ signaling, binding, onFrame, onFallback, createPeer = c => new RTCPeerConnection(c), maxBytes = 1048576, maxFrames = 64, ttlMs = 15000, timeoutMs = 15000 }) {
    if (!signaling?.authed || !key.test(binding?.localPeerKey) || !key.test(binding?.remotePeerKey) || !binding?.sessionId || (signaling.identity?.id ?? signaling.peerId) !== binding.localPeerKey) throw Error('authenticated identity binding required');
    if (![maxBytes, maxFrames, ttlMs, timeoutMs].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('invalid limits');
    this.signal = signaling; this.binding = Object.freeze({ ...binding });
    this.onFrame = onFrame; this.onFallback = onFallback;
    this.maxBytes = maxBytes; this.maxFrames = maxFrames; this.ttlMs = ttlMs;
    this.pending = new Map(); this.authorized = new Map(); this.seen = new Set(); this.bytes = 0; this.closed = false;
    this.chain = Promise.resolve(); this.queuedBytes = 0; this.queuedFrames = 0; this.candidates = [];
    this.pc = createPeer({ iceServers: [] });
    this.pc.onicecandidate = e => { if (e.candidate) this.sendSignal({ type: 'candidate', candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid ?? '0' }); };
    this.pc.ondatachannel = e => this.attach(e.channel);
    this.pc.onconnectionstatechange = () => { if (['failed', 'disconnected', 'closed'].includes(this.pc.connectionState)) this.stop('connection-lost'); };
    this.timer = setTimeout(() => this.stop('open-timeout'), timeoutMs);
    this.sweep = setInterval(() => { if (!this.signal.authed) this.stop('authentication-lost'); else this.expire(); }, Math.min(ttlMs, 1000));
  }
  alive() { if (this.closed) throw Error('peer closed'); if (!this.signal.authed || (this.signal.identity?.id ?? this.signal.peerId) !== this.binding.localPeerKey) { this.stop('authentication-lost'); throw Error('authentication lost'); } }
  sendSignal(message) {
    if (this.closed) return;
    try { this.alive(); if (this.signal.sendSignal({ ...message, to: this.binding.remotePeerKey }) === false) this.stop('signaling-unavailable'); }
    catch { this.stop('signaling-unavailable'); }
  }
  async connect() {
    this.alive(); this.attach(this.pc.createDataChannel('p2p', { ordered: true }));
    await this.pc.setLocalDescription(await this.pc.createOffer()); this.alive();
    this.sendSignal({ type: 'offer', sdp: this.pc.localDescription.sdp });
  }
  /** Call only with relay-verified SDK InboundSignal; never raw untrusted JSON. */
  async handleSignal(message) {
    this.alive();
    if (message.from !== this.binding.remotePeerKey || (message.to !== undefined && message.to !== this.binding.localPeerKey)) throw Error('signaling identity mismatch');
    if (message.type === 'offer' || message.type === 'answer') {
      await this.pc.setRemoteDescription({ type: message.type, sdp: message.sdp }); this.alive();
      for (const c of this.candidates.splice(0)) await this.pc.addIceCandidate(c);
      if (message.type === 'offer') { await this.pc.setLocalDescription(await this.pc.createAnswer()); this.alive(); this.sendSignal({ type: 'answer', sdp: this.pc.localDescription.sdp }); }
    } else if (message.type === 'candidate') {
      const c = { candidate: message.candidate, sdpMid: message.sdpMid ?? '0' };
      if (this.pc.remoteDescription) await this.pc.addIceCandidate(c);
      else { if (this.candidates.length >= 64) { this.stop('candidate-overflow'); throw Error('candidate overflow'); } this.candidates.push(c); }
    } else if (message.type === 'reject' && this.dc?.readyState !== 'open') this.stop('rejected');
  }
  attach(dc) {
    if (this.closed || this.dc || dc.label !== 'p2p' || !dc.ordered || dc.maxRetransmits != null || dc.maxPacketLifeTime != null) { dc.close(); return; }
    this.dc = dc; dc.binaryType = 'arraybuffer';
    dc.onopen = () => clearTimeout(this.timer);
    dc.onclose = () => this.stop('channel-closed'); dc.onerror = () => this.stop('channel-error');
    dc.onmessage = e => {
      if (this.closed) return;
      const size = typeof e.data === 'string' ? encoder.encode(e.data).length : e.data instanceof ArrayBuffer ? e.data.byteLength : Infinity;
      if (this.queuedBytes + this.bytes + size > this.maxBytes || this.queuedFrames + this.pending.size >= this.maxFrames) { this.stop('receive-overflow'); return; }
      this.queuedBytes += size; this.queuedFrames++;
      this.chain = this.chain.then(() => this.receive(e.data)).catch(() => this.stop('invalid-frame')).finally(() => { this.queuedBytes -= size; this.queuedFrames--; });
    };
  }
  expire() {
    const now = Date.now();
    for (const [d, f] of this.pending) if (f.until <= now) { this.pending.delete(d); this.bytes -= f.bytes.length; }
    for (const [d, until] of this.authorized) if (until <= now) this.authorized.delete(d);
  }
  async receive(data) {
    this.alive(); this.expire();
    const bytes = typeof data === 'string' ? encoder.encode(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : null;
    if (!bytes || bytes.length > Math.min(this.maxBytes, 262144)) throw Error('invalid frame size/type');
    const frame = JSON.parse(decoder.decode(bytes));
    if (frame.type !== 'cipher' || frame.sessionId !== this.binding.sessionId || !Number.isSafeInteger(frame.seq) || frame.seq < 0 || typeof frame.nonce !== 'string' || typeof frame.ciphertext !== 'string') throw Error('invalid cipher frame');
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    this.alive(); this.expire();
    if (this.seen.has(digest) || this.pending.has(digest)) return;
    if (this.pending.size >= this.maxFrames || this.bytes + bytes.length > this.maxBytes) throw Error('buffer overflow');
    this.pending.set(digest, { bytes, until: Date.now() + this.ttlMs }); this.bytes += bytes.length;
    this.flush(digest);
  }
  /** Invoke only from the authenticated Substrate relay authorization path, never from P2P. */
  authorize({ peerKey, sessionId, digest }) {
    this.alive(); this.expire();
    if (peerKey !== this.binding.remotePeerKey || sessionId !== this.binding.sessionId || !digestPattern.test(digest)) throw Error('invalid relay authorization');
    if (this.seen.has(digest)) return;
    if (this.authorized.size >= this.maxFrames && !this.authorized.has(digest)) throw Error('authorization overflow');
    this.authorized.set(digest, Date.now() + this.ttlMs); this.flush(digest);
  }
  flush(digest) {
    const frame = this.pending.get(digest);
    if (!frame || !this.authorized.has(digest)) return;
    this.alive(); this.pending.delete(digest); this.authorized.delete(digest); this.bytes -= frame.bytes.length;
    // Bound replay history by ending this connection rather than forgetting delivered digests.
    if (this.seen.size >= this.maxFrames) { this.stop('delivery-budget-exhausted'); return; }
    this.seen.add(digest); this.onFrame(frame.bytes, digest);
  }
  revoke() { this.stop('revoked'); }
  stop(reason = 'closed') {
    if (this.closed) return; this.closed = true; clearTimeout(this.timer); clearInterval(this.sweep);
    this.pending.clear(); this.authorized.clear(); this.seen.clear(); this.candidates.length = 0; this.bytes = 0;
    this.dc?.close(); this.pc.close(); this.onFallback(reason);
  }
}
