// The panel over a running game: BONES_PROFILE=1 in the address, or Ctrl+Alt+P. perf.js measures; this only shows it, four times a second.
// `source` has recent(n) (the last n frames), info() and all() (as `bones.perf()`), errors() and slots; each may also give a promise, as from a worker.
const mean = l => l.reduce((a, b) => a + b, 0) / (l.length || 1), at = (l, q) => l.length ? l[Math.min(l.length - 1, Math.floor(l.length * q))] : 0, sorted = l => [...l].sort((a, b) => a - b)
const TIER = ['low', 'medium', 'high', 'ultra'], FLAG = 'chrome://flags/#enable-webgpu-developer-features'
const STYLE = `#bones-perf{position:fixed;left:8px;top:8px;z-index:9999;width:272px;box-sizing:border-box;padding:8px 10px;border-radius:6px;background:#101218e0;color:#e9e7e2;font:11px/15px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;pointer-events:none;user-select:none;contain:content}
#bones-perf b{font-weight:600;font-size:17px;line-height:20px}#bones-perf canvas{display:block;width:252px;height:44px;margin:4px 0;image-rendering:auto}#bones-perf pre{margin:0;font:inherit;white-space:pre-wrap}#bones-perf i{font-style:normal;color:#a9a7b0}
#bones-perf u{display:inline-block;height:5px;vertical-align:1px;background:#79b8d6}
#bones-perf button{pointer-events:auto;margin-top:6px;width:100%;padding:4px;border:1px solid #ffffff33;border-radius:4px;background:#ffffff14;color:inherit;font:inherit;cursor:pointer}#bones-perf button:hover,#bones-perf button:focus-visible{background:#ffffff2e}`

/// What the panel shows, from frames of perf.js.
export const sum = (l, hz) => {
  const gaps = sorted(l.filter(f => f.gap > 0).map(f => f.gap)), timed = l.filter(f => f.gpu !== null), passes = {}; for (const f of timed) for (const k in f.passes) passes[k] = (passes[k] ?? 0) + f.passes[k] / timed.length
  // Browsers may round the GPU's clock, to 0.1 ms or 2^16 ns. The mean of many frames is right all the same, a single one is not.
  const each = timed.flatMap(f => Object.values(f.passes)), rough = each.length > 20 && [.1, .065536].some(step => each.every(v => Math.abs(v - Math.round(v / step) * step) < 6e-4))
  return { fps: gaps.length ? 1000 / mean(gaps) : 0, p50: at(gaps, .5), p95: at(gaps, .95), worst: gaps.at(-1) ?? 0, late: gaps.filter(g => g > 1500 / (hz || 60)).length, game: mean(l.map(f => f.game)), host: mean(l.map(f => f.page - f.game)), gpu: timed.length ? mean(timed.map(f => f.gpu)) : null, rough,
    passes: Object.entries(passes).sort((a, b) => b[1] - a[1]), draws: mean(l.map(f => f.calls.draws)), bytes: mean(l.map(f => f.calls.bytes)), submits: mean(l.map(f => f.calls.submits)), quality: l.at(-1)?.quality ?? null, memory: l.at(-1)?.wasm ?? 0 } }
const kb = n => n > 1 << 20 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(0) + ' KB', scale = q => q ? `${TIER[q.tier] ?? q.tier} at ${q.scale.toFixed(2)}` : 'set by the game'

/// The text for an issue. Of the address it names only settings that say how the game was drawn, never a room or a token.
export const text = (s, r, errors) => { const i = r.info, set = [...new URLSearchParams(location.search)].filter(([k]) => /^(BONES_(QUALITY|GPU|THREADS|LIGHT|SIZE|HEADLESS)|gpu)$/.test(k)).map(x => x.join('=')).join(' ')
  return [`Bones, measured in a browser: ${document.title}`, navigator.userAgent, `${i.adapter || 'no WebGPU'}; ${i.width}x${i.height} pixels, ${i.dpr} to one of the page; ${i.hz} Hz; ${i.cores} cores, ${i.threads} threads${i.worker ? ', in a worker' : ''}${set ? `; ${set}` : ''}`,
    `fps ${s.fps.toFixed(1)}; between pictures ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)}, worst ${s.worst.toFixed(1)}, ${s.late} late`, `a frame: game ${s.game.toFixed(2)} ms, host ${s.host.toFixed(2)} ms, GPU ${s.gpu === null ? 'not told' : s.gpu.toFixed(2) + ' ms'}`,
    `passes: ${s.passes.slice(0, 12).map(([k, v]) => `${r.slots[k] ?? 'slot ' + k} ${v.toFixed(2)}`).join(', ') || 'not told'}`, `${Math.round(s.draws)} draws, ${kb(s.bytes)} sent, ${s.submits.toFixed(1)} submits; quality ${scale(s.quality)}; game memory ${kb(s.memory)}; GPU errors ${errors}`,
    `start, ms: ${r.load.filter(x => x.ms >= 5).map(x => `${x.name} ${Math.round(x.at)}+${Math.round(x.ms)}`).join(', ')}`, ...r.long.slice(-8).map(l => `pause of ${Math.round(l.ms)} ms at ${(l.at / 1000).toFixed(1)} s${l.loading ? ' (start)' : ''}: ${l.what}`)].join('\n') }

export function overlay(source) {
  const box = document.createElement('div'), style = document.createElement('style'), make = (tag, into = box) => into.appendChild(document.createElement(tag)); box.id = 'bones-perf'; style.textContent = STYLE; box.append(style)
  const head = make('div'), graph = make('canvas'), body = make('pre'), button = make('button'), g = graph.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), [w, h] = [252, 44]; graph.width = w * dpr; graph.height = h * dpr; button.type = 'button'; button.textContent = 'Copy a report (Ctrl+Alt+C)'; document.body.append(box)
  let timer = 0, cost = 0, info = null, turn = 0, told = 0
  const draw = async () => {
    const l = await source.recent(240); if (!l.length) return; if (!info || turn++ % 8 === 0) info = await source.info(); const slots = await source.slots, t = performance.now(), s = sum(l.slice(-120), info.hz), budget = 1000 / (info.hz || 60)
    const line = (n, v) => `<i>${n}</i> ${v}`, safe = x => String(x).replace(/[&<]/g, c => c === '&' ? '&amp;' : '&lt;')
    head.innerHTML = `<b>${s.fps.toFixed(0)}</b> fps  <i>p95</i> ${s.p95.toFixed(1)}  <i>worst</i> ${s.worst.toFixed(0)} ms`
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); const gaps = l.filter(f => f.gap > 0).slice(-126), y = ms => Math.min(h, ms / (budget * 3) * h)
    gaps.forEach((f, i) => { g.fillStyle = f.gap > 50 ? '#ff6b5e' : f.gap > budget * 1.5 ? '#f2b04c' : '#79b8d6'; g.fillRect(i * 2, h - y(f.gap), 1.5, y(f.gap)) }); g.fillStyle = '#ffffff66'; g.fillRect(0, h - y(budget), w, 1)
    const top = s.passes.slice(0, 5), most = top[0]?.[1] || 1
    body.innerHTML = [`${line('game', s.game.toFixed(1))}  ${line('host', s.host.toFixed(1))}  ${line('GPU', s.gpu === null ? 'not told' : s.gpu.toFixed(1))} ms`, ...top.map(([k, v]) => `${v.toFixed(2).padStart(6)} ${safe((slots[k] ?? 'slot ' + k).slice(0, 18)).padEnd(18)} <u style="width:${Math.max(1, Math.round(v / most * 62))}px"></u>`),
      `${line('draws', Math.round(s.draws))}  ${line('sent', kb(s.bytes))}  ${line('threads', info.threads)}`, line('quality', scale(s.quality)), line(`${info.width}x${info.height}`, `${info.hz} Hz`), ...(s.rough ? [`<i>This browser rounds GPU times. Whole ones:\n${FLAG}</i>`] : []), `<i>This panel: ${cost.toFixed(2)} ms, 4 times a second.\nCtrl+Alt+P hides it.</i>`].join('\n')
    cost = cost ? cost * .8 + (performance.now() - t) * .2 : performance.now() - t }
  const show = on => { box.style.display = on ? '' : 'none'; clearInterval(timer); timer = on ? setInterval(() => { draw().catch(e => { clearInterval(timer); console.warn('[bones] the panel stopped: ' + e.message) }) }, 250) : 0 }
  const say = t => { button.textContent = t; clearTimeout(told); told = setTimeout(() => { button.textContent = 'Copy a report (Ctrl+Alt+C)' }, 2000) }
  const copy = async () => { const r = await source.all(), s = sum(await source.recent(600), r.info.hz), t = text(s, r, await source.errors()); try { await navigator.clipboard.writeText(t); say('Copied') } catch { console.log(t); say('No clipboard here: see the console') } }
  // Clicks and keys for the panel are none for the game.
  button.addEventListener('click', e => { e.stopPropagation(); button.blur(); copy() }); for (const n of ['pointerdown', 'pointerup']) button.addEventListener(n, e => e.stopPropagation())
  addEventListener('keydown', e => { if (!e.ctrlKey || !e.altKey || e.repeat) return; if (e.code === 'KeyP') show(!timer); else if (e.code === 'KeyC' && timer) copy(); else return; e.preventDefault(); e.stopImmediatePropagation() }, true)
  show(true); return { show, copy }
}
