/**
 * Browser work for the thumbnail options: capture the page, join the two
 * segments of each image (or take one frame when the join would show an
 * element twice), compose each option and encode WebP.
 *
 * All image work runs inside the browser (a second, blank page): the Worker
 * has no image library, and Chromium can crop, scale, draw a background and
 * encode WebP itself. So the same code runs on Cloudflare Browser Rendering
 * (@cloudflare/puppeteer) and on a local Chrome (puppeteer-core).
 *
 * Page scripts are plain strings: a bundler cannot rewrite them, so they are
 * the same in every runtime.
 */

import { PublishedSiteScreenshotError } from './published-site-screenshots.js';
import {
  backgroundCss,
  buildThumbnailBackgrounds,
  checkThumbnailFile,
  hoverStartCandidates,
  joinedCaptureCanRepeat,
  pickSiteColours,
  pinnedWarningsForFile,
  rgbToHex,
  singleFrameKeepsContent,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_OPTION_LIMITS,
  THUMBNAIL_OPTION_SETTINGS,
  THUMBNAIL_WIDTH,
  thumbnailLayout,
  type CapturedThumbnailFile,
  type MovedElement,
  type PaintedColour,
  type ThumbnailKind,
  type ThumbnailOptionName,
  type ThumbnailOptionsRequest,
  type ThumbnailOptionsResult,
  type ThumbnailWarning,
} from './thumbnail-options.js';
import {
  applyCapturePolicy,
  captureOrigin,
  checkTopNavigation,
  type CaptureConnection,
  type CapturePolicyMode,
  type CapturePolicyRequest,
  type CapturePolicyResponse,
} from './capture-network-policy.js';

/** The part of a Puppeteer request, page and browser that this code uses. */
export type ThumbnailBrowserRequest = CapturePolicyRequest;
export type ThumbnailBrowserResponse = CapturePolicyResponse;

export interface ThumbnailBrowserPage {
  setViewport(viewport: { width: number; height: number; deviceScaleFactor: number }): Promise<void>;
  setRequestInterception(enabled: boolean): Promise<void>;
  on(event: 'request', handler: (request: ThumbnailBrowserRequest) => void): unknown;
  on(event: 'response', handler: (response: ThumbnailBrowserResponse) => void): unknown;
  /** Adds a script that runs in every document before the page's own code. */
  evaluateOnNewDocument?(script: string): Promise<unknown>;
  mainFrame(): unknown;
  goto(url: string, options: { waitUntil: 'networkidle0'; timeout: number }): Promise<unknown>;
  setContent(html: string): Promise<void>;
  evaluate(script: string): Promise<unknown>;
  /**
   * `clip` is in page pixels. With `captureBeyondViewport`, the browser also
   * draws the part of the clip that is below the window, in one frame.
   */
  screenshot(options: {
    type: 'png' | 'webp';
    quality?: number;
    encoding: 'base64';
    clip?: { x: number; y: number; width: number; height: number };
    captureBeyondViewport?: boolean;
  }): Promise<unknown>;
  /** A page in the background pauses its animations, so the page in use is brought to the front. */
  bringToFront(): Promise<void>;
  url(): string;
  title(): Promise<string>;
  close(): Promise<void>;
}

export interface ThumbnailBrowser {
  newPage(): Promise<ThumbnailBrowserPage>;
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const call = (source: string, args: unknown): string => `(${source})(${JSON.stringify(args)})`;

// ---------- scripts that run in the published page ----------

const PRIME_SCROLL = `async function (a) {
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var height = function () { return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight); };
  if (document.fonts && document.fonts.ready) { await document.fonts.ready; }
  for (var y = 0; y < height() && y < a.maxScrollPx; y += a.step) { window.scrollTo(0, y); await wait(200); }
  window.scrollTo(0, 0);
  return true;
}`;

/** Hide things that sit over the content: Webflow badge, cookie bar, chat, buy button. */
const HIDE_OVERLAYS = `function (a) {
  var hidden = [];
  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    var style = getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') continue;
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    var rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) continue;
    var text = (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
    var isBadge = el.classList.contains('w-webflow-badge');
    var isConsent = /cookie|consent|gdpr|privacy preferences/i.test(text + ' ' + el.className + ' ' + el.id);
    var area = (rect.width * rect.height) / (a.viewW * a.viewH);
    var floatsLow = style.position === 'fixed' && rect.top > a.viewH * 0.45 && area < 0.2;
    var coversAll = style.position === 'fixed' && area > 0.85 && Number(style.opacity) > 0.05 && style.pointerEvents !== 'none' && isConsent;
    if (isBadge || floatsLow || coversAll || (isConsent && area < 0.5)) {
      el.style.setProperty('display', 'none', 'important');
      hidden.push({ reason: isBadge ? 'webflow-badge' : isConsent ? 'consent' : 'fixed-overlay', text: text });
    }
  }
  return hidden;
}`;

/** Page height, HTML size, section starts and painted colours. */
const PAGE_INFO = `function (a) {
  var pageHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  var tops = {};
  var walk = function (el, depth) {
    for (var i = 0; i < el.children.length; i++) {
      var child = el.children[i];
      var rect = child.getBoundingClientRect();
      var style = getComputedStyle(child);
      if (style.display === 'none' || style.position === 'fixed') continue;
      if (rect.width < a.viewW * 0.9 || rect.height < 200) continue;
      tops[Math.round(rect.top + window.scrollY)] = true;
      if (depth < 4) walk(child, depth + 1);
    }
  };
  walk(document.body, 0);
  var areas = {};
  var add = function (color, area, control) {
    var m = color.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.9)) return;
    var key = m[1] + ',' + m[2] + ',' + m[3];
    var entry = areas[key] || { area: 0, controls: 0 };
    entry.area += area;
    if (control) entry.controls += 1;
    areas[key] = entry;
  };
  add(getComputedStyle(document.documentElement).backgroundColor, 1, false);
  var all = document.querySelectorAll('body, body *');
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    var rect = el.getBoundingClientRect();
    var top = rect.top + window.scrollY;
    if (rect.width < 8 || rect.height < 8 || top > a.colourMaxY) continue;
    var style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.5) continue;
    add(style.backgroundColor, rect.width * Math.min(rect.height, a.colourMaxY - top), el.matches('a, button, [role="button"], input[type="submit"]'));
  }
  var painted = Object.keys(areas).map(function (key) {
    return { rgb: key.split(',').map(Number), area: areas[key].area, controls: areas[key].controls };
  });
  return {
    pageHeight: pageHeight,
    htmlBytes: document.documentElement.outerHTML.length,
    tops: Object.keys(tops).map(Number).sort(function (x, y) { return x - y; }),
    painted: painted,
  };
}`;

const SCROLL_TO = `async function (a) {
  window.scrollTo({ top: a.top, behavior: 'instant' });
  await new Promise(function (r) { setTimeout(r, a.settleMs); });
  return Math.round(window.scrollY);
}`;

/** Hide bars that stay at the window top: below the page top they would repeat in each segment. */
const HIDE_TOP_BARS = `function (a) {
  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    var style = getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') continue;
    var rect = el.getBoundingClientRect();
    if (rect.top <= 40 && rect.bottom > 0 && rect.height < 220 && rect.width > a.viewW * 0.3) {
      if (!el.__tmbBar) el.__tmbBar = [el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')];
      el.style.setProperty('visibility', 'hidden', 'important');
    }
  }
  return true;
}`;

/** Shows the bars of HIDE_TOP_BARS again: a single frame from the page top has them in their place, once. */
const SHOW_TOP_BARS = `function () {
  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    if (!el.__tmbBar) continue;
    if (el.__tmbBar[0]) el.style.setProperty('visibility', el.__tmbBar[0], el.__tmbBar[1]);
    else el.style.removeProperty('visibility');
    el.__tmbBar = null;
  }
  return true;
}`;

/**
 * Finds elements that show in two segments of one image at different page
 * positions. phase 0 (first segment): remember where each visible element is.
 * phase 1 (second segment): return the elements that are visible again and
 * are not at the same page position. A normal element keeps its page
 * position; a fixed, sticky or script-moved element does not.
 */
const TRACK_MOVED = `function (a) {
  var visible = function (el, rect) {
    if (rect.width < a.minSize || rect.height < a.minSize) return false;
    if (rect.bottom <= 4 || rect.top >= a.viewH - 4 || rect.right <= 0 || rect.left >= a.viewW) return false;
    if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    var style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
  };
  var all = document.querySelectorAll('body *');
  var out = [];
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    var rect = el.getBoundingClientRect();
    if (a.phase === 0) {
      el.__tmb = visible(el, rect) ? { token: a.token, pageTop: rect.top + window.scrollY, left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
      el.__tmbMoved = null;
      continue;
    }
    var before = el.__tmb;
    if (!before || before.token !== a.token || !visible(el, rect)) continue;
    if (Math.abs(rect.top + window.scrollY - before.pageTop) < a.minMove) continue;
    var shown = (Math.min(rect.bottom, a.viewH) - Math.max(rect.top, 0)) * (Math.min(rect.right, a.viewW) - Math.max(rect.left, 0));
    if (shown / (a.viewW * a.viewH) > a.maxAreaShare) continue;
    var parent = el.parentElement;
    var inside = false;
    while (parent) { if (parent.__tmbMoved === a.token) { inside = true; break; } parent = parent.parentElement; }
    el.__tmbMoved = a.token;
    if (inside) continue;
    out.push({ tag: el.tagName.toLowerCase(), before: { left: before.left, top: before.top, width: before.width, height: before.height }, after: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } });
    if (out.length >= 12) break;
  }
  return out;
}`;

const READINESS = `function (a) {
  var images = 0, pending = 0;
  for (var i = 0; i < document.images.length; i++) {
    var img = document.images[i];
    var rect = img.getBoundingClientRect();
    var top = rect.top + window.scrollY;
    if (rect.width < 2 || top + rect.height < a.fromY || top > a.toY) continue;
    images += 1;
    if (!img.complete || img.naturalWidth === 0) pending += 1;
  }
  var failed = 0;
  document.fonts.forEach(function (f) { if (f.status === 'error') failed += 1; });
  return { images: images, pendingImages: pending, fontsFailed: failed };
}`;

// ---------- the compose page (blank page, our own HTML) ----------

const COMPOSE_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;width:${THUMBNAIL_WIDTH}px;height:${THUMBNAIL_HEIGHT}px;overflow:hidden}
#canvas{position:absolute;left:0;top:0;width:${THUMBNAIL_WIDTH}px;height:${THUMBNAIL_HEIGHT}px;overflow:hidden}
#card{position:absolute;overflow:hidden}
#strip{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;background:#fff}
#strip img{position:absolute;left:0;display:block}
</style></head><body><div id="canvas"><div id="card"><div id="strip"></div></div></div><script>
window.__segments = { main: [], hover: [] };
window.__reset = function (kind) { window.__segments[kind] = []; return true; };
/* Makes the segments of one key the picture of another key (a trial capture that is accepted). */
window.__use = function (a) { window.__segments[a.to] = window.__segments[a.from]; window.__segments[a.from] = []; return true; };
window.__addSegment = async function (a) {
  var img = new Image();
  img.src = 'data:image/png;base64,' + a.data;
  await img.decode();
  window.__segments[a.kind].push({ img: img, top: a.top, width: a.width, height: a.height });
  return window.__segments[a.kind].length;
};
window.__render = async function (a) {
  var canvas = document.getElementById('canvas');
  var card = document.getElementById('card');
  var strip = document.getElementById('strip');
  canvas.style.background = a.background;
  card.style.left = a.cardLeft + 'px';
  card.style.top = a.cardTop + 'px';
  card.style.width = a.cardWidth + 'px';
  card.style.height = a.cardHeight + 'px';
  card.style.borderRadius = a.radius + 'px ' + a.radius + 'px 0 0';
  card.style.boxShadow = a.shadow ? a.shadowCss : 'none';
  strip.style.width = a.captureWidth + 'px';
  strip.style.height = a.regionHeight + 'px';
  strip.style.transform = 'scale(' + a.scale + ')';
  strip.innerHTML = '';
  var segments = window.__segments[a.kind];
  for (var i = 0; i < segments.length; i++) {
    var s = segments[i];
    s.img.style.top = s.top + 'px';
    s.img.style.width = s.width + 'px';
    s.img.style.height = s.height + 'px';
    strip.appendChild(s.img);
  }
  await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
  return true;
};
window.__grey = function (seg, rect, size) {
  var c = document.createElement('canvas');
  c.width = size; c.height = size;
  var ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(seg.img, rect.left, rect.top, rect.width, rect.height, 0, 0, size, size);
  var d = ctx.getImageData(0, 0, size, size).data;
  var out = new Float32Array(size * size);
  for (var i = 0; i < out.length; i++) out[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return out;
};
window.__spread = function (values) {
  var mean = 0;
  for (var i = 0; i < values.length; i++) mean += values[i];
  mean /= values.length;
  var v = 0;
  for (var j = 0; j < values.length; j++) v += (values[j] - mean) * (values[j] - mean);
  return Math.sqrt(v / values.length);
};
/* Luminance spread of the region, of its top part, and of the part from lowerFrom down. Low = an almost empty picture. */
window.__contrast = function (a) {
  var segments = window.__segments[a.kind];
  var c = document.createElement('canvas');
  var k = 0.125;
  c.width = Math.round(a.captureWidth * k); c.height = Math.round(a.regionHeight * k);
  var ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  for (var i = 0; i < segments.length; i++) ctx.drawImage(segments[i].img, 0, segments[i].top * k, segments[i].width * k, segments[i].height * k);
  var read = function (from, to) {
    var y = Math.round(from * k);
    var d = ctx.getImageData(0, y, c.width, Math.max(1, Math.round(to * k) - y)).data;
    var out = new Float32Array(d.length / 4);
    for (var i = 0; i < out.length; i++) out[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return window.__spread(out);
  };
  return {
    all: read(0, a.regionHeight),
    top: read(0, Math.min(1000, a.regionHeight)),
    lower: read(Math.min(a.lowerFrom, a.regionHeight - 1), a.regionHeight),
  };
};
/* Compares the two copies of a moved element: one in the first segment, one in the second. */
window.__compareMoved = function (a) {
  var segments = window.__segments[a.kind];
  if (segments.length < 2) return a.elements.map(function () { return { difference: null, contrast: null }; });
  var clampRect = function (r, seg) {
    var left = Math.max(0, r.left), top = Math.max(0, r.top);
    var right = Math.min(seg.width, r.left + r.width), bottom = Math.min(seg.height, r.top + r.height);
    return { left: left, top: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
  };
  return a.elements.map(function (el) {
    var size = 24;
    var after = window.__grey(segments[1], clampRect(el.after, segments[1]), size);
    var before = window.__grey(segments[0], clampRect(el.before, segments[0]), size);
    var diff = 0;
    for (var i = 0; i < after.length; i++) diff += Math.abs(after[i] - before[i]);
    return { difference: Math.round((diff / after.length) * 10) / 10, contrast: Math.round(window.__spread(after) * 10) / 10 };
  });
};
</script></body></html>`;

// ---------- capture ----------

interface PageInfo {
  pageHeight: number;
  htmlBytes: number;
  tops: number[];
  painted: PaintedColour[];
}

interface RawMoved {
  tag: string;
  before: { left: number; top: number; width: number; height: number };
  after: { left: number; top: number; width: number; height: number };
}

interface RegionCapture {
  regionHeight: number;
  /** 'single' = one frame of the whole region took the place of the joined segments. */
  frame: 'joined' | 'single';
  /** Moved elements that are in the picture: none in a single frame. */
  moved: MovedElement[];
  /** Moved elements that the joined capture found. */
  found: MovedElement[];
  scrollMissed: boolean;
}

type RegionSpread = { all: number; top: number; lower: number };

function fail(code: string, message: string, status: number, details?: Record<string, unknown>): never {
  throw new PublishedSiteScreenshotError(code, message, status, details);
}

/**
 * Captures one published page and returns every option file. The caller owns
 * the browser (launch and close) and the overall time limit.
 */
export async function captureThumbnailOptions(
  browser: ThumbnailBrowser,
  request: ThumbnailOptionsRequest,
  policyMode: CapturePolicyMode | 'off' = 'enforce',
  connection: CaptureConnection = 'direct',
): Promise<ThumbnailOptionsResult> {
  const settings = THUMBNAIL_OPTION_SETTINGS;
  const limits = THUMBNAIL_OPTION_LIMITS;
  const started = Date.now();
  // The compose page is made first: the site page is then the front page while it loads and animates.
  const compose = await browser.newPage();
  const site = await browser.newPage();
  try {
    await compose.setViewport({ width: THUMBNAIL_WIDTH, height: THUMBNAIL_HEIGHT, deviceScaleFactor: 1 });
    // The compose page holds our own markup and pictures as data. It needs no network at all.
    if (policyMode !== 'off') await applyCapturePolicy(compose, () => null, policyMode, connection);
    await compose.setContent(COMPOSE_HTML);
    await site.bringToFront();
    const viewW = settings.captureWidth;
    const viewH = settings.segmentHeight;
    await site.setViewport({ width: viewW, height: viewH, deviceScaleFactor: 1 });

    // The network policy (capture-network-policy.ts): the top document stays on the requested origin,
    // and every request of every frame goes to a public https address or is refused.
    const allowedOrigin = captureOrigin(request.hostname);
    const network = policyMode === 'off' ? null : await applyCapturePolicy(site, () => allowedOrigin, policyMode, connection);
    const failOnAddress = (): void => {
      if (network?.addressViolation) {
        fail('DESTINATION_NOT_ALLOWED', 'The page loaded content from an address that is not public. No picture was made.', 400);
      }
    };

    let loadState: 'networkidle' | 'timeout' = 'networkidle';
    try {
      await site.goto(request.url, { waitUntil: 'networkidle0', timeout: limits.navigationTimeoutMs });
    } catch (error) {
      if (network?.topNavigationRefused) {
        fail('REDIRECT_NOT_ALLOWED', 'The page redirects to another address. Redirects away from the requested site are not followed.', 400, {
          redirect_host: network.topNavigationRefused.host || 'another host',
        });
      }
      if (error instanceof Error && error.name === 'TimeoutError') loadState = 'timeout';
      else throw error;
    }
    if (network?.topNavigationRefused || (policyMode === 'enforce' && !checkTopNavigation(allowedOrigin, site.url()).allowed)) {
      fail('REDIRECT_NOT_ALLOWED', 'The page left the requested site. Redirects away from the requested site are not followed.', 400);
    }
    failOnAddress();

    await delay(settings.introSettleMs);
    await site.evaluate(call(PRIME_SCROLL, { step: viewH, maxScrollPx: limits.maxScrollPx }));
    await delay(settings.postScrollSettleMs);

    const hidden = settings.hideBadgeAndOverlays
      ? ((await site.evaluate(call(HIDE_OVERLAYS, { viewW, viewH }))) as Array<{ reason: string; text: string }>)
      : [];
    const info = (await site.evaluate(call(PAGE_INFO, { viewW, colourMaxY: settings.regionHeight * 2 }))) as PageInfo;
    if (info.htmlBytes > limits.maxHtmlBytes) {
      fail('PAGE_TOO_LARGE', `The page HTML is larger than the limit of ${limits.maxHtmlBytes} bytes.`, 413, { html_bytes: info.htmlBytes });
    }

    let token = 0;
    const segments = { count: 0, png_bytes_total: 0, png_bytes_largest: 0 };
    const countSegment = (data: string): void => {
      const pngBytes = Math.floor((data.length * 3) / 4);
      segments.count += 1;
      segments.png_bytes_total += pngBytes;
      segments.png_bytes_largest = Math.max(segments.png_bytes_largest, pngBytes);
    };
    const spreadOf = async (kind: ThumbnailKind | 'single', regionHeight: number): Promise<RegionSpread> =>
      (await compose.evaluate(
        `window.__contrast(${JSON.stringify({ kind, captureWidth: viewW, regionHeight, lowerFrom: viewH })})`,
      )) as RegionSpread;
    const shootRegion = async (kind: ThumbnailKind, y: number): Promise<RegionCapture> => {
      const regionHeight = Math.min(settings.regionHeight, info.pageHeight - y);
      await compose.evaluate(`window.__reset(${JSON.stringify(kind)})`);
      token += 1;
      let rawMoved: RawMoved[] = [];
      let scrollMissed = false;
      let index = 0;
      for (let offset = 0; offset < regionHeight; offset += viewH, index += 1) {
        const target = y + offset;
        const actual = (await site.evaluate(call(SCROLL_TO, { top: target, settleMs: settings.segmentSettleMs }))) as number;
        if (target > 0) await site.evaluate(call(HIDE_TOP_BARS, { viewW }));
        const maxScroll = Math.max(0, info.pageHeight - viewH);
        if (Math.abs(actual - Math.min(target, maxScroll)) > 8) scrollMissed = true;
        const top = actual - y;
        if (top >= regionHeight || top + viewH <= 0) continue;
        if (index < 2) {
          const tracked = (await site.evaluate(
            call(TRACK_MOVED, { phase: index, token, viewW, viewH, minSize: 80, minMove: 20, maxAreaShare: 0.85 }),
          )) as RawMoved[];
          if (index === 1) rawMoved = tracked;
        }
        const data = (await site.screenshot({ type: 'png', encoding: 'base64' })) as string;
        countSegment(data);
        await compose.evaluate(`window.__addSegment(${JSON.stringify({ kind, data, top, width: viewW, height: viewH })})`);
      }
      let moved: MovedElement[] = [];
      if (rawMoved.length > 0) {
        const compared = (await compose.evaluate(`window.__compareMoved(${JSON.stringify({ kind, elements: rawMoved })})`)) as Array<{
          difference: number | null;
          contrast: number | null;
        }>;
        // The second segment sits at region offset `viewH` (or higher on a short page: then it overlaps, never lower).
        moved = rawMoved.map((element, i) => ({
          tag: element.tag,
          regionTop: Math.round(viewH + Math.max(0, element.after.top)),
          regionBottom: Math.round(viewH + Math.min(viewH, element.after.top + element.after.height)),
          width: Math.round(element.after.width),
          height: Math.round(element.after.height),
          difference: compared[i]?.difference ?? null,
          contrast: compared[i]?.contrast ?? null,
        }));
      }
      if (!joinedCaptureCanRepeat(moved)) return { regionHeight, frame: 'joined', moved, found: moved, scrollMissed };

      // The joined capture shows an element twice. Try one frame of the whole region: the page stays at
      // the scroll position of the region start and the browser draws the part below the window, so a
      // fixed, sticky or script-moved element is in the picture once. The frame is used only when its
      // lower half keeps the content: a page can show content there only after a scroll.
      const joinedSpread = await spreadOf(kind, regionHeight);
      await site.evaluate(call(SCROLL_TO, { top: y, settleMs: settings.segmentSettleMs }));
      await site.evaluate(y === 0 ? `(${SHOW_TOP_BARS})()` : call(HIDE_TOP_BARS, { viewW }));
      const data = (await site.screenshot({
        type: 'png',
        encoding: 'base64',
        clip: { x: 0, y, width: viewW, height: regionHeight },
        captureBeyondViewport: true,
      })) as string;
      countSegment(data);
      await compose.evaluate(`window.__reset("single")`);
      await compose.evaluate(`window.__addSegment(${JSON.stringify({ kind: 'single', data, top: 0, width: viewW, height: regionHeight })})`);
      const singleSpread = await spreadOf('single', regionHeight);
      if (!singleFrameKeepsContent(joinedSpread.lower, singleSpread.lower)) {
        await compose.evaluate(`window.__reset("single")`);
        return { regionHeight, frame: 'joined', moved, found: moved, scrollMissed };
      }
      await compose.evaluate(`window.__use(${JSON.stringify({ from: 'single', to: kind })})`);
      return { regionHeight, frame: 'single', moved: [], found: moved, scrollMissed: false };
    };

    const main = await shootRegion('main', 0);
    const mainContrast = await spreadOf('main', main.regionHeight);

    const candidates = hoverStartCandidates(info.tops, info.pageHeight, settings);
    let hoverY = candidates[0];
    let hover = await shootRegion('hover', hoverY);
    let hoverContrast = await spreadOf('hover', hover.regionHeight);
    for (const top of candidates.slice(1)) {
      if (hoverContrast.all >= settings.emptyContrast && hoverContrast.top >= settings.emptyContrast) break;
      hoverY = top;
      hover = await shootRegion('hover', top);
      hoverContrast = await spreadOf('hover', hover.regionHeight);
    }

    const readiness = {
      main: (await site.evaluate(call(READINESS, { fromY: 0, toY: settings.regionHeight }))) as { images: number; pendingImages: number; fontsFailed: number },
      hover: (await site.evaluate(call(READINESS, { fromY: hoverY, toY: hoverY + settings.regionHeight }))) as { images: number; pendingImages: number; fontsFailed: number },
    };
    const finalUrl = site.url();
    await compose.bringToFront();
    const title = await site.title().catch(() => '');

    const colours = pickSiteColours(info.painted);
    const backgrounds = buildThumbnailBackgrounds(colours.base, colours.accent);
    const regions: Record<ThumbnailKind, RegionCapture> = { main, hover };
    const contrasts = { main: mainContrast, hover: hoverContrast };
    const slug = request.hostname.split('.')[0];

    const kindWarnings = (kind: ThumbnailKind): ThumbnailWarning[] => {
      const warnings: ThumbnailWarning[] = [];
      const ready = readiness[kind];
      if (ready.pendingImages > 0) warnings.push({ code: 'IMAGES_NOT_LOADED', message: `${ready.pendingImages} of ${ready.images} images in this area were not loaded.` });
      if (ready.fontsFailed > 0) warnings.push({ code: 'FONTS_FAILED', message: `${ready.fontsFailed} font(s) did not load.` });
      if (contrasts[kind].all < settings.emptyContrast) warnings.push({ code: 'ALMOST_EMPTY', message: 'This area of the page is almost empty.' });
      if (regions[kind].scrollMissed) warnings.push({ code: 'SCROLL_NOT_APPLIED', message: 'The page did not scroll to the requested position. The two capture segments can overlap or leave a gap.' });
      if (loadState === 'timeout') warnings.push({ code: 'LOAD_TIMEOUT', message: 'The page did not reach network idle before the time limit; it was captured as loaded at that time.' });
      return warnings;
    };

    const files: CapturedThumbnailFile[] = [];
    for (const kind of ['main', 'hover'] as const) {
      const shared = kindWarnings(kind);
      for (const option of Object.keys(backgrounds) as ThumbnailOptionName[]) {
        const background = backgrounds[option];
        if (!background) continue;
        const layout = thumbnailLayout(option, regions[kind].regionHeight, settings);
        await compose.evaluate(
          `window.__render(${JSON.stringify({
            kind,
            background: backgroundCss(background),
            cardLeft: layout.cardLeft,
            cardTop: layout.cardTop,
            cardWidth: layout.cardWidth,
            cardHeight: layout.cardHeight,
            radius: layout.radius,
            shadow: layout.shadow,
            shadowCss: settings.shadowCss,
            scale: layout.scale,
            captureWidth: viewW,
            regionHeight: regions[kind].regionHeight,
          })})`,
        );
        let data = '';
        let quality: number = settings.qualitySteps[0];
        let bytes = new Uint8Array();
        for (const step of settings.qualitySteps) {
          quality = step;
          data = (await compose.screenshot({ type: 'webp', quality: step, encoding: 'base64' })) as string;
          bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
          if (bytes.length <= limits.maxFileBytes) break;
        }
        const warnings = [...pinnedWarningsForFile(layout, regions[kind].moved), ...shared];
        if (layout.cardHeight < THUMBNAIL_HEIGHT - layout.margin) {
          warnings.push({ code: 'PAGE_SHORT', message: 'The page is shorter than the image. The card ends above the bottom edge.' });
        }
        files.push({
          option,
          kind,
          file_name: `${slug}-${option}-${kind}.webp`,
          mime_type: 'image/webp',
          data,
          quality,
          check: checkThumbnailFile(bytes),
          warnings,
        });
      }
    }

    // Checked again at the end: a page can ask for more after it loaded.
    failOnAddress();
    return {
      final_url: finalUrl,
      page_title: title || null,
      capture: {
        method: 'joined',
        frames: { main: main.frame, hover: hover.frame },
        window: `${viewW}x${viewH}`,
        load_state: loadState,
        page_height_px: info.pageHeight,
        hover_start_y: hoverY,
        duration_ms: Date.now() - started,
        segments,
        network: { requests: network?.requests ?? 0, refused: network?.refusedCount ?? 0, refused_requests: (network?.refused ?? []).slice(0, 20) },
      },
      colours: { base: rgbToHex(colours.base), accent: colours.accent ? rgbToHex(colours.accent) : null },
      backgrounds,
      hidden_overlays: hidden,
      moved_elements: { main: main.found, hover: hover.found },
      files,
    };
  } finally {
    await site.close().catch(() => undefined);
    await compose.close().catch(() => undefined);
  }
}

/** Runs a capture under the whole-run time limit. */
export async function withThumbnailRunLimit<T>(run: () => Promise<T>, timeoutMs: number = THUMBNAIL_OPTION_LIMITS.runTimeoutMs): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new PublishedSiteScreenshotError('THUMBNAIL_RUN_TIMEOUT', `The run passed the time limit of ${timeoutMs} ms.`, 504)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([run(), limit]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
