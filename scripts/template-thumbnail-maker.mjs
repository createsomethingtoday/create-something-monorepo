#!/usr/bin/env node
/**
 * Template thumbnail maker (internal prototype, CRE-2651).
 *
 * From one published site URL, writes main + hover thumbnail options as
 * WebP, 750 x 995, max 300 KB (the limits of the submission form):
 *   full-bleed       one straight screenshot fills the image
 *   framed-tone      screenshot as a card on a plain tone of the page background
 *   framed-accent    card on the site's accent colour (only when the site has one)
 *   framed-gradient  card on a gradient made from the site's colours
 *
 * Nothing is added to the picture: no label, name, badge, logo or text. The
 * screenshot is cropped, never stretched. The layout numbers come from a
 * measurement of live Marketplace thumbnails (side and top margin, corner
 * radius: median, p75 and p90 of 303 framed cards; 82% of cards run off the
 * bottom edge).
 *
 * Usage:
 *   node scripts/template-thumbnail-maker.mjs <published-url> --out <dir> [--name <slug>]
 *        [--capture window|stitched] [--keep-captures] [--chrome <path to Chrome>]
 *
 * The page is captured with a local Chrome (puppeteer-core), 1440 px wide.
 * Default `--capture stitched`: a 1440 x 1050 window, so `vh` blocks keep a
 * normal height; each image is two scrolled segments, joined. An element that
 * the page pins while it scrolls can show in both segments; the report warns.
 * `--capture window`: one tall window (1440 x 2100), one frame per image and
 * no seam, but `vh` blocks get twice as tall.
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';

export const OUT_W = 750;
export const OUT_H = 995;
export const MAX_BYTES = 300 * 1024;
const VIEW_W = 1440;
/** Two segments of this height cover one image, so a stitched image has one seam. */
const VIEW_H = 1050;
/** Page pixels captured for one image: enough for the narrowest card to run off the bottom edge. */
const CLIP_H = 2100;

/** Card geometry on the 750 x 995 canvas. Values: median, p75, p90 of the measured live cards. */
export const FRAMED_STYLES = {
  'framed-tone': { margin: 30, radius: 2, shadow: false },
  'framed-accent': { margin: 40, radius: 8, shadow: false },
  'framed-gradient': { margin: 50, radius: 11, shadow: true },
};

const DEFAULT_CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- colour helpers ----------

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb([h, s, l]) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255));
}

const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Backgrounds from the site's own colours.
 * base = the page background (largest painted area); accent = the largest saturated colour.
 */
export function buildBackgrounds(base, accent) {
  const [bh, bs, bl] = rgbToHsl(base);
  // A tone of the page background that still separates the card from the canvas.
  const toneL = bl > 0.5 ? clamp(bl - 0.12, 0, 1) : clamp(bl + 0.1, 0, 1);
  const tone = hslToRgb([bh, bs, toneL]);
  const backgrounds = { 'framed-tone': { kind: 'plain', colors: [hex(tone)] } };
  if (accent) {
    const [ah, as, al] = rgbToHsl(accent);
    backgrounds['framed-accent'] = { kind: 'plain', colors: [hex(accent)] };
    // Same hue, another lightness: the gradient stays inside the site's palette.
    const to = hslToRgb([ah, as, clamp(al > 0.5 ? al - 0.22 : al + 0.22, 0.15, 0.85)]);
    backgrounds['framed-gradient'] = { kind: 'gradient', colors: [hex(accent), hex(to)] };
  } else {
    const from = hslToRgb([bh, bs, bl > 0.5 ? clamp(bl - 0.06, 0, 1) : clamp(bl + 0.06, 0, 1)]);
    const to = hslToRgb([bh, bs, bl > 0.5 ? clamp(bl - 0.24, 0, 1) : clamp(bl + 0.22, 0, 1)]);
    backgrounds['framed-gradient'] = { kind: 'gradient', colors: [hex(from), hex(to)] };
  }
  return backgrounds;
}

// ---------- capture ----------

/** Runs in the page: hide things that sit over the content (badge, cookie bar, chat, buy button). */
function hideOverlaysInPage(viewW, viewH) {
  const hidden = [];
  for (const el of document.querySelectorAll('body *')) {
    const style = getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') continue;
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) continue;
    const text = (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const isBadge = el.classList.contains('w-webflow-badge');
    const isConsent = /cookie|consent|gdpr|privacy preferences/i.test(text + ' ' + el.className + ' ' + el.id);
    const area = (rect.width * rect.height) / (viewW * viewH);
    // A small fixed element in the lower part of the window is not page layout: it floats over it.
    const floatsLow = style.position === 'fixed' && rect.top > viewH * 0.45 && area < 0.2;
    const coversAll = style.position === 'fixed' && area > 0.85 && Number(style.opacity) > 0.05 && style.pointerEvents !== 'none' && isConsent;
    if (isBadge || floatsLow || coversAll || (isConsent && area < 0.5)) {
      el.style.setProperty('display', 'none', 'important');
      hidden.push({ reason: isBadge ? 'webflow-badge' : isConsent ? 'consent' : 'fixed-overlay', text });
    }
  }
  return hidden;
}

/** Runs in the page: hide bars that stay at the window top (fixed or sticky navigation). */
function hideTopBarsInPage(viewW) {
  for (const el of document.querySelectorAll('body *')) {
    const style = getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') continue;
    const rect = el.getBoundingClientRect();
    if (rect.top <= 40 && rect.bottom > 0 && rect.height < 220 && rect.width > viewW * 0.3) el.style.setProperty('visibility', 'hidden', 'important');
  }
}

/** Runs in the page: large blocks that the page holds in place now (sticky and stuck, or fixed). */
function pinnedBlocksInPage(viewH) {
  let count = 0;
  for (const el of document.querySelectorAll('body *')) {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    const rect = el.getBoundingClientRect();
    if (rect.height < 150 || rect.width < 150 || rect.bottom <= 0 || rect.top >= viewH) continue;
    if (style.position === 'fixed') count += 1;
    else if (style.position === 'sticky' && Math.abs(rect.top - (parseFloat(style.top) || 0)) < 2) count += 1;
  }
  return count;
}

/** Runs in the page: tops of the wide blocks, to start the hover image at a section start. */
function sectionTopsInPage(viewW) {
  const tops = new Set();
  const walk = (el, depth) => {
    for (const child of el.children) {
      const rect = child.getBoundingClientRect();
      const style = getComputedStyle(child);
      if (style.display === 'none' || style.position === 'fixed') continue;
      if (rect.width < viewW * 0.9 || rect.height < 200) continue;
      tops.add(Math.round(rect.top + window.scrollY));
      if (depth < 4) walk(child, depth + 1);
    }
  };
  walk(document.body, 0);
  return [...tops].sort((a, b) => a - b);
}

/** Runs in the page: painted background colours by area, for the canvas colours. */
function paintedColoursInPage(maxY) {
  const areas = new Map();
  const add = (color, area, kind) => {
    const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.9)) return;
    const key = `${m[1]},${m[2]},${m[3]}`;
    const entry = areas.get(key) || { area: 0, controls: 0 };
    entry.area += area;
    if (kind === 'control') entry.controls += 1;
    areas.set(key, entry);
  };
  add(getComputedStyle(document.documentElement).backgroundColor, 1, 'page');
  for (const el of document.querySelectorAll('body, body *')) {
    const rect = el.getBoundingClientRect();
    const top = rect.top + window.scrollY;
    if (rect.width < 8 || rect.height < 8 || top > maxY) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.5) continue;
    const isControl = el.matches('a, button, [role="button"], input[type="submit"]');
    add(style.backgroundColor, rect.width * Math.min(rect.height, maxY - top), isControl ? 'control' : 'block');
  }
  return [...areas.entries()].map(([key, v]) => ({ rgb: key.split(',').map(Number), area: v.area, controls: v.controls }));
}

/** Runs in the page: what is not ready inside the captured area. */
function readinessInPage(fromY, toY) {
  let pendingImages = 0;
  let images = 0;
  for (const img of document.images) {
    const rect = img.getBoundingClientRect();
    const top = rect.top + window.scrollY;
    if (rect.width < 2 || top + rect.height < fromY || top > toY) continue;
    images += 1;
    if (!img.complete || img.naturalWidth === 0) pendingImages += 1;
  }
  const fonts = [...document.fonts];
  return {
    images,
    pendingImages,
    fontsStatus: document.fonts.status,
    fontsLoaded: fonts.filter((f) => f.status === 'loaded').length,
    fontsFailed: fonts.filter((f) => f.status === 'error').length,
  };
}

function pickColours(painted) {
  const sorted = [...painted].sort((a, b) => b.area - a.area);
  const base = sorted[0]?.rgb ?? [255, 255, 255];
  const total = sorted.reduce((sum, c) => sum + c.area, 0) || 1;
  const saturated = sorted.filter((c) => {
    const [, s, l] = rgbToHsl(c.rgb);
    return s >= 0.35 && l >= 0.2 && l <= 0.8;
  });
  // A colour used on buttons or links is the site's accent; else a saturated block of real size.
  const accent = saturated.find((c) => c.controls > 0) ?? saturated.find((c) => c.area / total > 0.002);
  return { base, accent: accent?.rgb ?? null };
}

async function findChrome(explicit) {
  for (const candidate of [explicit, ...DEFAULT_CHROME].filter(Boolean)) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('No local Chrome found. Pass --chrome <path> or set CHROME_PATH.');
}

/** Standard deviation of the luminance: a near-zero value means an empty picture. */
async function contrastOf(png) {
  const stats = await sharp(png).greyscale().stats();
  return stats.channels[0].stdev;
}

export async function capturePage(url, { chromePath, mode = 'stitched' } = {}) {
  // 'window': one tall browser window, one frame per image (no seams; `vh` blocks get taller).
  // 'stitched': a 1440 x 1050 window, two scrolled segments joined (normal `vh`; pinned scroll scenes can repeat at a seam).
  const viewH = mode === 'stitched' ? VIEW_H : CLIP_H;
  const browser = await puppeteer.launch({ executablePath: await findChrome(chromePath), headless: true, args: ['--hide-scrollbars'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: VIEW_W, height: viewH, deviceScaleFactor: 1 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    let loadState = 'networkidle';
    try {
      await page.goto(url, { waitUntil: 'networkidle0', timeout: 45_000 });
    } catch (error) {
      if (error?.name !== 'TimeoutError') throw error;
      loadState = 'timeout';
    }
    await page.evaluate(() => document.fonts.ready);
    await delay(2500); // intro animations and preloaders

    // Scroll through the page once so scroll reveals fire and lazy images load.
    await page.evaluate(async (step) => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const height = () => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      for (let y = 0; y < height() && y < 30_000; y += step) {
        window.scrollTo(0, y);
        await wait(200);
      }
      window.scrollTo(0, 0);
    }, viewH);
    await delay(1500);

    const hidden = await page.evaluate(hideOverlaysInPage, VIEW_W, viewH);
    const pageHeight = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
    const tops = await page.evaluate(sectionTopsInPage, VIEW_W);
    const painted = await page.evaluate(paintedColoursInPage, CLIP_H * 2);

    // A region is shot as scrolled window-height segments and stitched. A clip beyond the
    // window does not show scroll-pinned or scroll-revealed content as a visitor sees it.
    let pinned = 0;
    const shoot = async (y) => {
      const height = Math.min(CLIP_H, pageHeight - y);
      const parts = [];
      for (let offset = 0; offset < height; offset += viewH) {
        const target = y + offset;
        const actual = await page.evaluate(async (to) => {
          window.scrollTo({ top: to, behavior: 'instant' });
          await new Promise((resolve) => setTimeout(resolve, 900));
          return Math.round(window.scrollY);
        }, target);
        // Below the page top, a bar that stays at the window top would repeat in each segment.
        if (target > 0) {
          await page.evaluate(hideTopBarsInPage, VIEW_W);
          if (offset > 0) pinned += await page.evaluate(pinnedBlocksInPage, viewH);
        }
        const top = actual - y;
        if (top >= height || top + viewH <= 0) continue;
        parts.push({ input: await page.screenshot({ type: 'png' }), left: 0, top });
      }
      // Later segments go on top, so a segment that could not scroll far enough is cut by the next one.
      const placed = [];
      for (const part of parts) {
        const cropTop = Math.max(0, -part.top);
        const visible = Math.min(viewH - cropTop, height - Math.max(0, part.top));
        if (visible <= 0) continue;
        const input = await sharp(part.input).extract({ left: 0, top: cropTop, width: VIEW_W, height: visible }).png().toBuffer();
        placed.push({ input, left: 0, top: Math.max(0, part.top) });
      }
      return sharp({ create: { width: VIEW_W, height, channels: 3, background: '#ffffff' } }).composite(placed).png().toBuffer();
    };
    const main = await shoot(0);

    // Hover: the first section that starts below the main picture and is not empty.
    const lastStart = Math.max(0, pageHeight - CLIP_H);
    const candidates = tops.filter((top) => top >= 1900 && top <= lastStart);
    if (candidates.length === 0) candidates.push(Math.min(1910, lastStart));
    let hoverY = candidates[0];
    let hover = await shoot(hoverY);
    const topPart = (png) => sharp(png).extract({ left: 0, top: 0, width: VIEW_W, height: Math.min(1000, pageHeight - hoverY) }).png().toBuffer();
    for (const top of candidates.slice(1, 5)) {
      if ((await contrastOf(hover)) >= 12 && (await contrastOf(await topPart(hover))) >= 12) break;
      hoverY = top;
      hover = await shoot(top);
    }

    const readiness = {
      main: await page.evaluate(readinessInPage, 0, CLIP_H),
      hover: await page.evaluate(readinessInPage, hoverY, hoverY + CLIP_H),
    };
    return {
      mode,
      viewport: `${VIEW_W}x${viewH}`,
      finalUrl: page.url(),
      title: await page.title(),
      loadState,
      pageHeight,
      hoverY,
      pinnedAtSeam: pinned,
      hidden,
      readiness,
      colours: pickColours(painted),
      main,
      hover,
    };
  } finally {
    await browser.close();
  }
}

// ---------- compose ----------

async function encodeWebp(image) {
  for (let quality = 88; quality >= 40; quality -= 6) {
    const buffer = await image.clone().webp({ quality, effort: 5 }).toBuffer();
    if (buffer.length <= MAX_BYTES) return { buffer, quality };
  }
  throw new Error('Cannot reach 300 KB at quality 40');
}

/** Full bleed: the page top, scaled to the canvas width and cropped to the canvas height. */
export async function composeFullBleed(png) {
  const meta = await sharp(png).metadata();
  const needed = Math.round((OUT_H / OUT_W) * meta.width);
  const cropped = sharp(png).extract({ left: 0, top: 0, width: meta.width, height: Math.min(needed, meta.height) });
  return encodeWebp(sharp(await cropped.resize(OUT_W, OUT_H, { fit: 'cover', position: 'top' }).png().toBuffer()));
}

/** Framed: the same screenshot as a card that runs off the bottom edge of a site-coloured canvas. */
export async function composeFramed(png, style, background) {
  const { margin, radius, shadow } = style;
  const cardW = OUT_W - 2 * margin;
  const cardH = OUT_H - margin;
  const scaled = await sharp(png).resize({ width: cardW }).png().toBuffer();
  const scaledMeta = await sharp(scaled).metadata();
  const visibleH = Math.min(cardH, scaledMeta.height);
  // Round the top corners only: the card continues below the canvas.
  const mask = Buffer.from(
    `<svg width="${cardW}" height="${visibleH}" xmlns="http://www.w3.org/2000/svg"><rect width="${cardW}" height="${visibleH + radius}" rx="${radius}" ry="${radius}"/></svg>`,
  );
  const card = await sharp(scaled)
    .extract({ left: 0, top: 0, width: cardW, height: visibleH })
    .ensureAlpha()
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer();
  const fill =
    background.kind === 'gradient'
      ? `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${background.colors[0]}"/><stop offset="1" stop-color="${background.colors[1]}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`
      : `<rect width="100%" height="100%" fill="${background.colors[0]}"/>`;
  const shadowSvg = shadow
    ? `<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter></defs><rect x="${margin}" y="${margin + 10}" width="${cardW}" height="${cardH + 40}" rx="${radius}" fill="#000" fill-opacity="0.28" filter="url(#s)"/>`
    : '';
  const canvas = Buffer.from(`<svg width="${OUT_W}" height="${OUT_H}" xmlns="http://www.w3.org/2000/svg">${fill}${shadowSvg}</svg>`);
  return encodeWebp(sharp(await sharp(canvas).composite([{ input: card, left: margin, top: margin }]).png().toBuffer()));
}

export async function checkFile(file) {
  const meta = await sharp(file).metadata();
  const bytes = fs.statSync(file).size;
  const problems = [];
  if (meta.format !== 'webp') problems.push(`type ${meta.format}`);
  if (meta.width !== OUT_W || meta.height !== OUT_H) problems.push(`size ${meta.width}x${meta.height}`);
  if (bytes > MAX_BYTES) problems.push(`weight ${bytes}`);
  return { file: path.basename(file), format: meta.format, width: meta.width, height: meta.height, bytes, ok: problems.length === 0, problems };
}

export async function makeThumbnails(url, { outDir, name, keepCaptures = false, chromePath, mode } = {}) {
  const slug = name || new URL(url).hostname.split('.')[0];
  fs.mkdirSync(outDir, { recursive: true });
  const capture = await capturePage(url, { chromePath, mode });
  const backgrounds = buildBackgrounds(capture.colours.base, capture.colours.accent);
  const warnings = [];
  for (const kind of ['main', 'hover']) {
    const r = capture.readiness[kind];
    if (r.pendingImages > 0) warnings.push(`${kind}: ${r.pendingImages} of ${r.images} images not loaded`);
    if (r.fontsFailed > 0) warnings.push(`${kind}: ${r.fontsFailed} fonts failed`);
    if ((await contrastOf(capture[kind])) < 12) warnings.push(`${kind}: the capture is almost empty`);
  }
  if (capture.pinnedAtSeam > 0) warnings.push(`${capture.pinnedAtSeam} pinned block(s) at a segment seam: look for a repeated element`);
  if (capture.loadState === 'timeout') warnings.push('the page did not reach network idle');

  const files = [];
  const write = async (option, kind, result) => {
    const file = path.join(outDir, `${slug}-${option}-${kind}.webp`);
    fs.writeFileSync(file, result.buffer);
    files.push({ option, kind, quality: result.quality, ...(await checkFile(file)) });
  };
  for (const kind of ['main', 'hover']) {
    await write('full-bleed', kind, await composeFullBleed(capture[kind]));
    for (const [option, background] of Object.entries(backgrounds)) {
      await write(option, kind, await composeFramed(capture[kind], FRAMED_STYLES[option], background));
    }
  }
  if (keepCaptures) {
    fs.writeFileSync(path.join(outDir, `${slug}-capture-main.png`), capture.main);
    fs.writeFileSync(path.join(outDir, `${slug}-capture-hover.png`), capture.hover);
  }
  const report = {
    url,
    finalUrl: capture.finalUrl,
    title: capture.title,
    captureMode: capture.mode,
    viewport: capture.viewport,
    loadState: capture.loadState,
    pageHeight: capture.pageHeight,
    hoverStartY: capture.hoverY,
    hiddenOverlays: capture.hidden,
    readiness: capture.readiness,
    colours: { base: hex(capture.colours.base), accent: capture.colours.accent ? hex(capture.colours.accent) : null },
    backgrounds,
    warnings,
    files,
  };
  fs.writeFileSync(path.join(outDir, `${slug}-report.json`), JSON.stringify(report, null, 2) + '\n');
  return report;
}

function parseArgs(argv) {
  const options = { keepCaptures: false };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') options.outDir = argv[++i];
    else if (arg === '--name') options.name = argv[++i];
    else if (arg === '--chrome') options.chromePath = argv[++i];
    else if (arg === '--keep-captures') options.keepCaptures = true;
    else if (arg === '--capture') options.mode = argv[++i];
    else rest.push(arg);
  }
  return { url: rest[0], options };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { url, options } = parseArgs(process.argv.slice(2));
  if (!url || !options.outDir) {
    console.error('Usage: node scripts/template-thumbnail-maker.mjs <published-url> --out <dir> [--name <slug>] [--capture window|stitched] [--keep-captures] [--chrome <path>]');
    process.exit(2);
  }
  const report = await makeThumbnails(url, options);
  for (const f of report.files) console.log(`${f.ok ? 'ok  ' : 'FAIL'} ${f.file} ${f.width}x${f.height} ${f.format} ${f.bytes} B q${f.quality}${f.problems.length ? ' ' + f.problems.join(', ') : ''}`);
  for (const w of report.warnings) console.log(`warning: ${w}`);
  console.log(`hidden overlays: ${report.hiddenOverlays.length}; colours: base ${report.colours.base}, accent ${report.colours.accent}`);
  if (report.files.some((f) => !f.ok)) process.exit(1);
}
