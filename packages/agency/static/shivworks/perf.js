// What a frame costs in a browser. host.js fetches this for BONES_PROFILE=1 in the address, or at Ctrl+Alt+P, and never otherwise.
// It hooks itself into the browser's WebGPU classes, into requestAnimationFrame and around the host's functions, so that host.js needs no
// code of its own for it. Nothing here needs a page: it also runs in a worker. What `perf()` gives stands in docs/PERFORMANCE.md.
const [IDLE, GAME, ENCODE, UPLOAD, SUBMIT, PRESENT, HOST] = [0, 1, 2, 3, 4, 5, 6], KEEP = 18000, PAUSE = 34, HZ = [30, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240]
// The timer slots of the engine's passes, as in engine/agent/profile.blood.
const SLOTS = { 1: 'opaque', 2: 'late', 3: 'post', 13: 'effects', 14: 'effect light', 15: 'effect sorting', 16: 'behind glass', 18: 'before glass', 19: 'sky cube', 20: 'sky air', 21: 'sky clouds', 22: 'sky shadow', 23: 'sky fog', 24: 'sky capture', 25: 'light cells', 26: 'ambient occlusion', 27: 'resolve', 28: 'bloom', 29: 'exposure', 30: 'final', 47: 'bounce probe rays', 48: 'bounce probes', 49: 'bounce surface', 50: 'bounce screen rays', 51: 'bounce filter', 52: 'mesh culling', 53: 'mesh depth', 54: 'mesh culling again', 55: 'mesh shadows', 56: 'water', 57: 'forest', 58: 'grass', 59: 'copies for late', 60: 'roofs', 61: 'ui', 62: 'ui blur', 63: 'sprite lights', 64: 'sprites' }
for (let i = 0; i < 4; i++) SLOTS[31 + i] = `sun shadow ${i + 1}`
for (let i = 0; i < 12; i++) SLOTS[35 + i] = `lamp shadow ${i + 1}`
const blank = () => ({ submits: 0, passes: 0, draws: 0, dispatches: 0, pipelines: 0, groups: 0, writes: 0, bytes: 0, buffers: 0, textures: 0, pipelinesMade: 0, groupsMade: 0, viewsMade: 0, shadersMade: 0 })
const round = x => Math.round(x * 1000) / 1000, G = globalThis
// The files that came over the line, by name and then together. A worker's page fetches them for it, so there the page asks for this itself.
const came = () => { const l = (performance.getEntriesByType?.('resource') ?? []).map(e => ({ name: e.name.split('/').pop().split('?')[0] || 'page', at: e.startTime, end: e.responseEnd })), big = l.filter(e => /\.(wasm|pack)$/.test(e.name)), rest = l.filter(e => !big.includes(e)); if (rest.length) big.push({ name: `${rest.length} other files`, at: Math.min(...rest.map(e => e.at)), end: Math.max(...rest.map(e => e.end)) }); return big.map(e => ({ ...e, name: 'fetch ' + e.name })) }
/** The panel over the game, for `source` (perf-overlay.js). */
export const panel = source => import('./perf-overlay.js' + new URL(import.meta.url).search).then(m => m.overlay(source))
export const files = () => came().map(s => ({ name: s.name, at: round(s.at), ms: round(s.end - s.at) }))

/** Measures from now on. `origin` is the page's performance.timeOrigin, for a worker, so that all times count from the navigation. `early`: steps of the start that are over, name to seconds since `begun`. */
export function start({ origin = performance.timeOrigin, early = [], begun = 0 } = {}) {
  const zero = performance.timeOrigin - origin, now = () => performance.now(), spent = new Float64Array(7), frames = [], long = [], load = new Map(), beats = []
  // The page thread is always in one of the seven states; whoever changes it books the time since the last change.
  let state = IDLE, since = now(), dropped = 0, ctx = null, shown = 0, clock = null, open = null, last = zero + begun, quality = null; const deep = []
  const enter = k => { const t = now(), was = state; spent[was] += t - since; since = t; state = k; return was }
  const inside = (k, f) => function (...a) { const was = enter(k); try { return f.apply(this, a) } finally { enter(was); open = null } }
  const fresh = at => ({ n: 0, at, ran: 0, pictures: 0, gap: 0, wait: false, zones: [], calls: blank(), gpu: null, passes: {}, spans: null })
  let rec = fresh(now())

  // What the game tells of itself: `mark` in plat/plat.blood. Zones that were left open end with their frame.
  const mark = (kind, a, b, name) => { if (kind === 1) { const z = { name, at: now(), ms: 0, depth: deep.length }; deep.push(z); rec.zones.push(z) } else if (!kind) { const z = deep.pop(); if (z) z.ms = now() - z.at } else if (kind === 2) quality = { tier: a, scale: round(b) }; else if (kind === 3) SLOTS[a] = name }
  const close = () => {
    enter(state); const [, game, encode, upload, submit, present, host] = spent; spent.fill(0)
    Object.assign(rec, { n: frames.length + dropped + 1, game, encode, upload, submit, present, host, page: game + encode + upload + submit + present + host, late: ctx?.late() ?? 0, loading: ctx?.loading() ?? true, quality, heap: performance.memory?.usedJSHeapSize ?? 0, wasm: ctx?.memory() ?? 0 })
    frames.push(rec); if (rec.gap > PAUSE && long.push(rec) > 1000) long.splice(0, 500)
    if (frames.length > KEEP * 1.2) { const n = frames.length - KEEP; frames.splice(0, n); dropped += n }
  }
  // Every call of a beat of the screen gets the same time. A beat in which the game did not run belongs to the frame before it.
  const beat = t0 => { if (beats.length > 240) beats.splice(0, 120); if (beats.at(-1) !== t0) beats.push(t0); if (t0 === rec.at || !rec.ran && !rec.pictures) return; close(); rec = fresh(t0) }
  const raf = G.requestAnimationFrame?.bind(G)
  if (raf) G.requestAnimationFrame = f => raf(t0 => { beat(t0); enter(HOST); try { f(t0) } finally { timers(); enter(IDLE); open = null } })
  const picture = () => { const t = state === IDLE ? now() : rec.at; rec.pictures++; if (shown) rec.gap += t - shown; shown = t }

  // WebGPU itself. A call that is not timed costs one more call and an addition.
  const hook = (on, name, make) => { const real = on?.[name]; if (real) on[name] = make(real) }, kind = C => G[C]?.prototype
  const counted = k => real => function (...a) { rec.calls[k]++; return real.apply(this, a) }
  const passes = P => { for (const [k, l] of [['draws', ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']], ['dispatches', ['dispatchWorkgroups', 'dispatchWorkgroupsIndirect']], ['pipelines', ['setPipeline']], ['groups', ['setBindGroup']]]) for (const f of l) hook(P, f, counted(k)) }
  const sized = v => v.BYTES_PER_ELEMENT ?? 1
  const queues = Q => {
    hook(Q, 'writeBuffer', real => inside(UPLOAD, function (...a) { rec.calls.writes++; rec.calls.bytes += a[4] !== undefined ? a[4] * sized(a[2]) : a[2].byteLength - (a[3] ?? 0) * sized(a[2]); return real.apply(this, a) }))
    hook(Q, 'writeTexture', real => inside(UPLOAD, function (...a) { rec.calls.writes++; rec.calls.bytes += a[1].byteLength; return real.apply(this, a) }))
    hook(Q, 'submit', real => inside(SUBMIT, function (l) { rec.calls.submits++; return real.call(this, l) }))
  }
  const plainly = { createBuffer: kind('GPUDevice')?.createBuffer, createCommandEncoder: kind('GPUDevice')?.createCommandEncoder, submit: kind('GPUQueue')?.submit, finish: kind('GPUCommandEncoder')?.finish }
  // From the making of an encoder to its end the page writes down commands, also where `functions` came too late or a submit waited for its pipelines.
  const encoders = E => {
    for (const f of ['beginRenderPass', 'beginComputePass']) hook(E, f, real => function (d) { rec.calls.passes++; const w = d?.timestampWrites; if (w) { if (!used.size) asked = now(); set = w.querySet; used.add(w.beginningOfPassWriteIndex) } return real.call(this, d) })
    hook(E, 'finish', real => function (d) { const r = real.call(this, d); if (open?.[0] === this) { enter(open[1]); open = null } return r })
  }
  const devices = D => {
    for (const [f, k] of [['createBuffer', 'buffers'], ['createTexture', 'textures'], ['createBindGroup', 'groupsMade'], ['createShaderModule', 'shadersMade'], ['createRenderPipeline', 'pipelinesMade'], ['createComputePipeline', 'pipelinesMade'], ['createRenderPipelineAsync', 'pipelinesMade'], ['createComputePipelineAsync', 'pipelinesMade']]) hook(D, f, counted(k))
    hook(D, 'createCommandEncoder', real => function (d) { const E = real.call(this, d); open = [E, enter(ENCODE)]; if (open[1] === IDLE) queueMicrotask(() => { if (open?.[0] === E) { enter(IDLE); open = null } }); return E })
  }
  for (const C of ['GPURenderPassEncoder', 'GPUComputePassEncoder', 'GPURenderBundleEncoder']) passes(kind(C))
  queues(kind('GPUQueue')); encoders(kind('GPUCommandEncoder')); devices(kind('GPUDevice')); hook(kind('GPUTexture'), 'createView', counted('viewsMade'))
  hook(kind('GPUCanvasContext'), 'getCurrentTexture', real => function () { picture(); return real.call(this) })
  // The GPU's own clock. The host reads its timers when the last reading has come, which may take many frames; here every frame has a buffer for
  // its own, so that none is without. The clock's zero is unknown, but no pass runs before it was written down: `shift` is the least that must be
  // added to the GPU's time for that, and the frame that waited least brings it nearest to the truth.
  let set = null, used = new Set(), asked = 0, shift = -Infinity, device = null, table = null, lost = false; const spare = []
  // Not while submits wait for their pipelines: passes were then written down and thrown away, and to read a timer that never ran stops the GPU for good.
  const timers = () => {
    const r = rec, slots = used, begun = asked; if (slots.size) used = new Set(); if (!set || !device || lost || !slots.size || ctx.late()) return; const size = set.count * 8
    const b = spare.pop() ?? plainly.createBuffer.call(device, { size, usage: 9 }), E = plainly.createCommandEncoder.call(device); table ??= plainly.createBuffer.call(device, { size, usage: 0x204 })
    E.resolveQuerySet(set, 0, set.count, table, 0); E.copyBufferToBuffer(table, 0, b, 0, size); plainly.submit.call(device.queue, [plainly.finish.call(E)]); r.wait = true
    b.mapAsync(1).then(() => { const t = new BigUint64Array(b.getMappedRange()), l = []
      for (const k of slots) { const a = t[k], z = t[k + 1]; if (z < a || !a) continue; clock ??= a; const s = [Number(a - clock) / 1e6, Number(z - clock) / 1e6]; r.spans ??= {}; r.spans[k / 2 + 1] = s; r.passes[k / 2 + 1] = round(s[1] - s[0]); l.push(s) }
      // Passes may overlap: what runs side by side counts once.
      let sum = 0, at = -Infinity; for (const [a, z] of l.sort((p, q) => p[0] - q[0])) if (z > at) { sum += z - Math.max(a, at); at = z }
      if (l.length) { r.gpu = round(sum); shift = Math.max(shift, begun - l[0][0]) } b.unmap(); spare.push(b); r.wait = false }, () => { r.wait = false; lost = true })
  }
  // What the browser itself says of a long frame: which script ran in it. A script is told by its address, and the page's own by the page's: without what stands behind its `?`, for that may hold a secret.
  const frays = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) { if (frays.length > 400) frays.splice(0, 200); frays.push({ at: e.startTime, end: e.startTime + e.duration, ran: (e.scripts ?? []).filter(s => s.duration > 5).map(s => `${(s.invoker || s.invokerType).replace(/^(\w+:[^?#\s]*)[?#].*/, '$1')} ${Math.round(s.duration)} ms`) }) } }).observe({ type: 'long-animation-frame', buffered: true }) } catch { }

  /** The start: `name` is over now. A step that comes again grows. */
  const step = (name, t = now()) => { const s = load.get(name), end = t + zero; if (s) s.end = end; else load.set(name, { at: last, end }); last = end }
  step('page', begun); for (const [n, s] of early) step(n, begun + s * 1000)

  // Why a pause was as long as it was, the dearest first.
  const why = r => {
    const i = r.n - dropped - 1; let from = Math.max(0, i); while (from > 0 && !frames[from - 1].pictures) from--; const l = frames.slice(Math.max(0, from - 1), i + 1), sum = k => l.reduce((s, x) => s + (x[k] ?? 0), 0), all = k => l.reduce((s, x) => s + x.calls[k], 0), ms = r.gap, out = []
    for (const [k, name] of [['game', 'the game'], ['encode', 'writing commands'], ['upload', 'uploads'], ['submit', 'submitting'], ['present', 'showing'], ['host', 'the host'], ['gpu', 'the GPU']]) if (sum(k) > 4 && sum(k) > ms / 10) out.push([sum(k), `${name} ${Math.round(sum(k))} ms`])
    out.sort((a, b) => b[0] - a[0]); const text = out.map(x => x[1]), known = Math.max(sum('page'), sum('gpu'))
    for (const [k, name] of [['pipelinesMade', 'pipelines'], ['shadersMade', 'shaders'], ['textures', 'textures'], ['buffers', 'buffers']]) if (all(k)) text.push(`${all(k)} ${name} made`)
    if (all('bytes') > 1 << 20) text.push(`${(all('bytes') / 1048576).toFixed(1)} MB sent`); if (l.some(x => x.late)) text.push('waited for pipelines')
    const top = l.reduce((m, x) => Math.max(m, x.heap), 0); if (top - r.heap > 1 << 20) text.push(`memory cleared of ${((top - r.heap) / 1048576).toFixed(0)} MB`)
    if (known < ms / 2) { const f = frays.filter(f => f.at < r.at && f.end > r.at - ms).flatMap(f => f.ran); text.push(...f.slice(0, 3)); if (!f.length) text.push('neither the page nor its GPU work: the browser, or other programs') }
    return { at: round(r.at + zero), ms: round(ms), what: text.join(', '), loading: r.loading } }
  const plain = r => { const o = { n: r.n, at: round(r.at + zero), gap: round(r.gap) }; for (const k of ['game', 'encode', 'upload', 'submit', 'present', 'host', 'page']) o[k] = round(r[k]); o.gpu = r.gpu; o.passes = r.passes; o.late = r.late; o.calls = r.calls; o.quality = r.quality; o.heap = r.heap; o.wasm = r.wasm; o.loading = r.loading; o.pictures = r.pictures; if (r.zones.length) o.zones = r.zones.map(z => [z.name, round(z.at + zero), round(z.ms), z.depth]); if (r.spans) o.spans = Object.fromEntries(Object.entries(r.spans).map(([k, [a, b]]) => [k, [round(a + shift + zero), round(b - a)]])); return o }
  const hz = () => { const d = beats.slice(1).map((t, i) => t - beats[i]).sort((a, b) => a - b); if (d.length < 20) return 0; const f = 1000 / d[d.length >> 2]; return HZ.find(h => Math.abs(h - f) < h * .04) ?? Math.round(f) }
  const info = () => { const a = ctx?.adapter, [width, height] = ctx?.size() ?? [0, 0]; return { adapter: a ? [a.vendor, a.architecture, a.description].filter(Boolean).join(' ') : '', cores: G.navigator?.hardwareConcurrency ?? 0, dpr: ctx?.dpr?.() ?? G.devicePixelRatio ?? 1, width, height, threads: ctx?.threads() ?? 1, worker: typeof document === 'undefined', hz: hz() } }
  const told = (frames, pauses) => ({ v: 1, info: info(), load: [...(typeof document === 'undefined' ? [] : came()), ...[...load].map(([name, s]) => ({ name, at: s.at, end: s.end }))].map(s => ({ name: s.name, at: round(s.at), ms: round(s.end - s.at) })), slots: SLOTS, frames, long: pauses.map(why) }), whole = () => told([], long.slice(-50))
  /** Gives a function that gives what gathered since it was last called. Each has a place of its own. A frame whose GPU times are still on their way comes the next time. */
  const reader = () => { let at = 0, before = 0; return () => {
    const end = frames.length + dropped, out = []; let hold = Math.max(at, dropped); while (hold < end && (!frames[hold - dropped].wait || end - hold > 600)) hold++
    for (at = Math.max(at, dropped); at < hold; at++) out.push(frames[at - dropped]); const p = long.filter(r => r.n > before && r.n <= hold); before = hold
    return told(out.map(plain), p) } }
  return {
    step, mark,
    /** Times the host's functions, before the game gets them. */
    functions: env => { for (const k in env) if (!/_(now_ms|frame_ms|mark)$/.test(k)) env[k] = inside(/_gpu_write/.test(k) ? UPLOAD : /_gpu_submit$/.test(k) ? ENCODE : /_present$/.test(k) ? PRESENT : HOST, env[k]) },
    /** The game's own functions, timed. */
    game: X => ({ ...X, bones_frame: (...a) => { rec.ran++; const was = enter(GAME); try { return X.bones_frame(...a) } finally { enter(was); open = null } } }),
    /** The game runs: how to ask the host for the rest. Gives `perf`. */
    join: c => { ctx = c; const D = device = c.device
      // webgl.js has a device of plain objects, whose commands run at `submit`.
      if (D.webgl) { devices(D); queues(D.queue); hook(D.context, 'getCurrentTexture', real => function () { picture(); return real.call(this) }); hook(D, 'createCommandEncoder', real => function (d) { const E = real.call(this, d); encoders(E); for (const f of ['beginRenderPass', 'beginComputePass']) hook(E, f, real => function (d) { const P = real.call(this, d); passes(P); return P }); return E }) }
      // The panel, unless a tool measures: BONES_OVERLAY=0. A game in a worker passes what it needs to the page, which shows it.
      const source = { recent: n => frames.slice(-n), info, all: whole, errors: c.errors, slots: SLOTS }; if (c.source) c.source(source)
      else if (typeof document !== 'undefined' && !/[?&]BONES_OVERLAY=0/.test(location.search)) panel(source).catch(e => console.warn('[bones] no panel: ' + (e.message || e)))
      return reader() }
  }
}
