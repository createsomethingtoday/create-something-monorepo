import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { PublishedSiteScreenshotError } from '../src/published-site-screenshots.js';
import { captureThumbnailOptions, withThumbnailRunLimit, type ThumbnailBrowser, type ThumbnailBrowserPage, type ThumbnailBrowserRequest } from '../src/thumbnail-options-capture.js';
import { buildThumbnailOptionsGalleryUrl, handleThumbnailOptionsGalleryRequest } from '../src/thumbnail-options-gallery.js';
import {
  buildThumbnailBackgrounds,
  checkThumbnailFile,
  hoverStartCandidates,
  isAllowedNavigation,
  joinedCaptureCanRepeat,
  normalizeThumbnailOptionsInput,
  pickSiteColours,
  pinnedWarningsForFile,
  readWebpInfo,
  runThumbnailOptions,
  SINGLE_FRAME_MIN_LOWER_SHARE,
  singleFrameKeepsContent,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_MAX_BYTES,
  THUMBNAIL_OPTION_SETTINGS,
  THUMBNAIL_WIDTH,
  thumbnailLayout,
  type CapturedThumbnailFile,
  type MovedElement,
  type ThumbnailGalleryManifest,
  type ThumbnailOptionsResult,
} from '../src/thumbnail-options.js';

/** A WebP file header with a lossy (VP8) frame of the given size, padded to `totalBytes`. */
function webpBytes(width: number, height: number, totalBytes = 64): Uint8Array {
  const bytes = new Uint8Array(totalBytes);
  bytes.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  bytes.set([...'WEBP'].map((c) => c.charCodeAt(0)), 8);
  bytes.set([...'VP8 '].map((c) => c.charCodeAt(0)), 12);
  bytes.set([0x9d, 0x01, 0x2a], 23);
  bytes[26] = width & 0xff;
  bytes[27] = (width >> 8) & 0x3f;
  bytes[28] = height & 0xff;
  bytes[29] = (height >> 8) & 0x3f;
  return bytes;
}

// ---------- the address rule ----------

test('accepts a published webflow.io page and rejects every other address', () => {
  const request = normalizeThumbnailOptionsInput({ published_url: 'https://example-template.webflow.io/' });
  assert.equal(request.url, 'https://example-template.webflow.io/');
  assert.equal(request.hostname, 'example-template.webflow.io');
  assert.equal(request.inlineImages, false);

  const rejected = [
    'http://example-template.webflow.io/',
    'https://webflow.io/',
    'https://example.com/',
    'https://example-template.webflow.io.evil.example/',
    'https://evil.example/?x=.webflow.io',
    'https://user:pass@example-template.webflow.io/',
    'https://example-template.webflow.io:8443/',
    'https://webflow.com/templates',
    'file:///etc/passwd',
    'not a url',
  ];
  for (const published_url of rejected) {
    assert.throws(() => normalizeThumbnailOptionsInput({ published_url }), PublishedSiteScreenshotError, published_url);
  }
});

test('a navigation stays on the requested host over https', () => {
  const host = 'example-template.webflow.io';
  assert.equal(isAllowedNavigation(host, 'https://example-template.webflow.io/about'), true);
  assert.equal(isAllowedNavigation(host, 'https://EXAMPLE-template.webflow.io/'), true);
  assert.equal(isAllowedNavigation(host, 'about:blank'), true);
  assert.equal(isAllowedNavigation(host, 'http://example-template.webflow.io/'), false);
  assert.equal(isAllowedNavigation(host, 'https://other-template.webflow.io/'), false);
  assert.equal(isAllowedNavigation(host, 'https://example.com/'), false);
  assert.equal(isAllowedNavigation(host, 'data:text/html,hi'), false);
  assert.equal(isAllowedNavigation(host, 'nonsense'), false);
});

// ---------- layout measures and crop ----------

test('layout measures are the settings: margins 30, 40, 50 and radius 2, 8, 11, shadow on the gradient option only', () => {
  const frames = THUMBNAIL_OPTION_SETTINGS.frames;
  assert.deepEqual(
    Object.entries(frames).map(([name, f]) => [name, f.margin, f.radius, f.shadow]),
    [
      ['full-bleed', 0, 0, false],
      ['framed-tone', 30, 2, false],
      ['framed-accent', 40, 8, false],
      ['framed-gradient', 50, 11, true],
    ],
  );
  assert.equal(THUMBNAIL_OPTION_SETTINGS.captureWidth, 1440);
});

test('full bleed fills the canvas with the page top, one scale for both axes', () => {
  const layout = thumbnailLayout('full-bleed');
  assert.deepEqual([layout.cardLeft, layout.cardTop, layout.cardWidth, layout.cardHeight], [0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT]);
  assert.equal(layout.scale, 750 / 1440);
  // 995 canvas px need 995 / scale page px; the capture (2100) has more, so the rest is cropped.
  assert.equal(layout.sourceHeight, Math.ceil(995 / (750 / 1440)));
  assert.ok(layout.sourceHeight <= THUMBNAIL_OPTION_SETTINGS.regionHeight);
});

test('a framed card keeps side and top margin and runs off the bottom edge', () => {
  for (const option of ['framed-tone', 'framed-accent', 'framed-gradient'] as const) {
    const layout = thumbnailLayout(option);
    assert.equal(layout.cardLeft, layout.margin);
    assert.equal(layout.cardTop, layout.margin);
    assert.equal(layout.cardWidth, THUMBNAIL_WIDTH - 2 * layout.margin);
    assert.equal(layout.cardTop + layout.cardHeight, THUMBNAIL_HEIGHT, `${option} ends at the bottom edge`);
    assert.equal(layout.scale, layout.cardWidth / 1440);
    assert.ok(layout.sourceHeight <= THUMBNAIL_OPTION_SETTINGS.regionHeight, `${option} needs ${layout.sourceHeight} page px`);
  }
  assert.equal(thumbnailLayout('framed-tone').cardWidth, 690);
});

test('a short page gives a shorter card, not a stretched picture', () => {
  const layout = thumbnailLayout('framed-tone', 1200);
  assert.equal(layout.scale, 690 / 1440);
  assert.equal(layout.cardHeight, Math.floor(1200 * (690 / 1440)));
  assert.ok(layout.cardHeight < THUMBNAIL_HEIGHT - 30);
});

// ---------- colours ----------

test('site colours: the largest area is the base, a saturated button colour is the accent', () => {
  const colours = pickSiteColours([
    { rgb: [247, 244, 238], area: 900_000, controls: 0 },
    { rgb: [10, 10, 10], area: 400_000, controls: 0 },
    { rgb: [42, 63, 255], area: 9_000, controls: 2 },
  ]);
  assert.deepEqual(colours.base, [247, 244, 238]);
  assert.deepEqual(colours.accent, [42, 63, 255]);
  assert.equal(pickSiteColours([{ rgb: [250, 250, 250], area: 10, controls: 0 }]).accent, null);
});

test('the accent option is left out when the site has no accent', () => {
  const without = buildThumbnailBackgrounds([248, 248, 245], null);
  assert.deepEqual(Object.keys(without), ['full-bleed', 'framed-tone', 'framed-gradient']);
  const withAccent = buildThumbnailBackgrounds([248, 248, 245], [42, 63, 255]);
  assert.deepEqual(Object.keys(withAccent), ['full-bleed', 'framed-tone', 'framed-accent', 'framed-gradient']);
  assert.deepEqual(withAccent['framed-accent'], { kind: 'plain', colors: ['#2a3fff'] });
  assert.equal(withAccent['framed-gradient']?.colors[0], '#2a3fff');
  assert.notEqual(without['framed-tone']?.colors[0], '#f8f8f5', 'the tone differs from the page background');
});

// ---------- hover start ----------

test('the hover image starts at the first section below the main image', () => {
  assert.deepEqual(hoverStartCandidates([0, 900, 1800, 1976, 3100, 4000, 5200, 6100], 10_000), [1976, 3100, 4000, 5200]);
  // No section start in range: one fixed offset, never past the last full region.
  assert.deepEqual(hoverStartCandidates([0, 600], 9_000), [1910]);
  assert.deepEqual(hoverStartCandidates([0, 600], 2_500), [400]);
});

// ---------- file checks ----------

test('reads type and size from WebP bytes and applies the three form checks', () => {
  assert.deepEqual(readWebpInfo(webpBytes(750, 995)), { format: 'webp', width: 750, height: 995 });
  assert.equal(readWebpInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(40).fill(0)])), null);

  const pass = checkThumbnailFile(webpBytes(750, 995, 40_000));
  assert.equal(pass.ok, true);
  assert.deepEqual([pass.format, pass.width, pass.height, pass.bytes], ['webp', 750, 995, 40_000]);

  const wrongSize = checkThumbnailFile(webpBytes(1440, 900));
  assert.equal(wrongSize.ok, false);
  assert.match(wrongSize.problems[0], /size: 1440 x 900/);

  const tooHeavy = checkThumbnailFile(webpBytes(750, 995, THUMBNAIL_MAX_BYTES + 1));
  assert.equal(tooHeavy.ok, false);
  assert.match(tooHeavy.problems[0], /weight/);
  assert.equal(checkThumbnailFile(webpBytes(750, 995, THUMBNAIL_MAX_BYTES)).ok, true);

  const notWebp = checkThumbnailFile(new Uint8Array(100));
  assert.equal(notWebp.ok, false);
  assert.match(notWebp.problems[0], /type/);
});

// ---------- pinned-element warning ----------

const moved = (over: Partial<MovedElement>): MovedElement => ({
  regionTop: 1100,
  regionBottom: 1700,
  width: 500,
  height: 600,
  tag: 'div',
  difference: 2,
  contrast: 40,
  ...over,
});

test('pinned warning: the same picture twice is a repeat; a flat or cropped-away element gives no warning', () => {
  const fullBleed = thumbnailLayout('full-bleed');
  assert.deepEqual(pinnedWarningsForFile(fullBleed, []), []);
  assert.equal(pinnedWarningsForFile(fullBleed, [moved({})])[0].code, 'PINNED_ELEMENT_REPEATS');
  assert.equal(pinnedWarningsForFile(fullBleed, [moved({ difference: 120 })])[0].code, 'PINNED_ELEMENT_POSSIBLE');
  // Flat colour: nothing to see twice.
  assert.deepEqual(pinnedWarningsForFile(fullBleed, [moved({ contrast: 3 })]), []);
  // Below the crop of full bleed (1910 page px) but inside the taller framed crop.
  const low = moved({ regionTop: 1950, regionBottom: 2090 });
  assert.deepEqual(pinnedWarningsForFile(fullBleed, [low]), []);
  assert.equal(pinnedWarningsForFile(thumbnailLayout('framed-gradient'), [low]).length, 1);
});

// ---------- tool result, read-only ----------

function fakeFile(option: CapturedThumbnailFile['option'], kind: CapturedThumbnailFile['kind']): CapturedThumbnailFile {
  const bytes = webpBytes(750, 995, 2_000);
  return {
    option,
    kind,
    file_name: `example-template-${option}-${kind}.webp`,
    mime_type: 'image/webp',
    data: Buffer.from(bytes).toString('base64'),
    quality: 88,
    check: checkThumbnailFile(bytes),
    warnings: kind === 'hover' ? [{ code: 'PINNED_ELEMENT_REPEATS', message: 'look' }] : [],
  };
}

const fakeResult: ThumbnailOptionsResult = {
  final_url: 'https://example-template.webflow.io/',
  page_title: 'Example',
  capture: { method: 'joined', window: '1440x1050', load_state: 'networkidle', page_height_px: 9000, hover_start_y: 2000, duration_ms: 1, segments: { count: 4, png_bytes_total: 4, png_bytes_largest: 1 } },
  colours: { base: '#ffffff', accent: null },
  backgrounds: {},
  hidden_overlays: [],
  moved_elements: { main: [], hover: [] },
  files: [fakeFile('full-bleed', 'main'), fakeFile('full-bleed', 'hover')],
};

test('the tool result gives a gallery link, a link and checks for each file, and no image bytes in the summary', async () => {
  let manifest: ThumbnailGalleryManifest | undefined;
  const { summary, inline } = await runThumbnailOptions(
    { published_url: 'https://example-template.webflow.io' },
    {
      executor: async (request) => {
        assert.equal(request.hostname, 'example-template.webflow.io');
        return fakeResult;
      },
      publishFile: async (file) => {
        assert.equal(file.mime_type, 'image/webp');
        return { id: `id-${file.data.length}`, view_url: 'https://worker.example/screenshot-view?id=x' };
      },
      publishGallery: async (value) => {
        manifest = value;
        return 'https://worker.example/thumbnail-options-gallery?id=g';
      },
    },
  );
  assert.equal(summary.gallery_url, 'https://worker.example/thumbnail-options-gallery?id=g');
  assert.equal(summary.read_only, true);
  assert.deepEqual(summary.checks, { files: 2, passed: 2, with_warning: 1 });
  assert.equal(summary.files[0].view_url, 'https://worker.example/screenshot-view?id=x');
  assert.equal(summary.files[1].warnings[0].code, 'PINNED_ELEMENT_REPEATS');
  assert.equal(JSON.stringify(summary).includes(fakeResult.files[0].data), false);
  assert.equal(inline.length, 0);
  assert.equal(manifest?.files.length, 2);
  assert.equal(summary.limits.navigationTimeoutMs, 30_000);
});

test('without a browser binding the tool fails closed, and a bad address never reaches the executor', async () => {
  await assert.rejects(
    runThumbnailOptions({ published_url: 'https://example-template.webflow.io' }, {}),
    (error: unknown) => error instanceof PublishedSiteScreenshotError && error.code === 'THUMBNAIL_OPTIONS_NOT_CONFIGURED',
  );
  let called = false;
  await assert.rejects(
    runThumbnailOptions(
      { published_url: 'https://example.com/' },
      {
        executor: async () => {
          called = true;
          return fakeResult;
        },
      },
    ),
    (error: unknown) => error instanceof PublishedSiteScreenshotError && error.code === 'HOST_NOT_ALLOWED',
  );
  assert.equal(called, false);
});

// ---------- single frame in place of a joined capture ----------

test('a single frame is tried only for an element that can be seen twice, and kept only when the lower half keeps its content', () => {
  assert.equal(joinedCaptureCanRepeat([]), false);
  assert.equal(joinedCaptureCanRepeat([moved({ contrast: 3 })]), false);
  assert.equal(joinedCaptureCanRepeat([moved({ contrast: 3 }), moved({})]), true);
  assert.equal(joinedCaptureCanRepeat([moved({ contrast: null })]), true);
  assert.equal(singleFrameKeepsContent(40, 40 * SINGLE_FRAME_MIN_LOWER_SHARE), true);
  assert.equal(singleFrameKeepsContent(40, 40 * SINGLE_FRAME_MIN_LOWER_SHARE - 1), false);
  assert.equal(singleFrameKeepsContent(0, 0), true);
});

interface ScriptedCapture {
  /** Kinds where the page moves an element between the two segments. */
  movedIn: Array<'main' | 'hover'>;
  /** Luminance spread of the lower half of the single frame (the joined capture has 40). */
  singleLowerSpread: number;
}

/** A browser that answers the page scripts of the capture by their text. Region starts: main 0, hover 2100. */
function scriptedBrowser(scripted: ScriptedCapture) {
  const log = { siteShots: [] as Array<Parameters<ThumbnailBrowserPage['screenshot']>[0]>, barsShown: 0, used: [] as string[], scrollTop: 0 };
  const argsOf = (script: string): Record<string, unknown> => JSON.parse(script.slice(script.lastIndexOf(')(') + 2, -1)) as Record<string, unknown>;
  const base = (): ThumbnailBrowserPage => ({
    setViewport: async () => undefined,
    setRequestInterception: async () => undefined,
    on: (() => undefined) as ThumbnailBrowserPage['on'],
    mainFrame: () => ({}),
    goto: async () => undefined,
    setContent: async () => undefined,
    evaluate: async () => undefined,
    screenshot: async () => '',
    bringToFront: async () => undefined,
    url: () => 'https://example-template.webflow.io/',
    title: async () => 'Example',
    close: async () => undefined,
  });
  const compose: ThumbnailBrowserPage = {
    ...base(),
    evaluate: async (script) => {
      if (script.includes('__compareMoved(')) return [{ difference: 5, contrast: 50 }];
      if (script.includes('__contrast(')) {
        return script.includes('"kind":"single"') ? { all: 40, top: 40, lower: scripted.singleLowerSpread } : { all: 40, top: 40, lower: 40 };
      }
      if (script.includes('__use(')) log.used.push(script);
      return true;
    },
  };
  const site: ThumbnailBrowserPage = {
    ...base(),
    evaluate: async (script) => {
      if (script.includes('htmlBytes')) return { pageHeight: 9000, htmlBytes: 1000, tops: [0, 2100, 4200], painted: [{ rgb: [255, 255, 255], area: 1, controls: 0 }] };
      if (script.includes('w-webflow-badge')) return [];
      if (script.includes('pendingImages')) return { images: 0, pendingImages: 0, fontsFailed: 0 };
      if (script.includes("behavior: 'instant'")) return (log.scrollTop = argsOf(script).top as number);
      if (script.includes('removeProperty')) log.barsShown += 1;
      if (script.includes('el.__tmb =')) {
        const kind = log.scrollTop < 2100 ? 'main' : 'hover';
        if (argsOf(script).phase !== 1 || !scripted.movedIn.includes(kind)) return [];
        return [{ tag: 'div', before: { left: 0, top: 200, width: 700, height: 600 }, after: { left: 0, top: 200, width: 700, height: 600 } }];
      }
      return true;
    },
    screenshot: async (options) => {
      log.siteShots.push(options);
      return 'AAAA';
    },
  };
  const pages = [compose, site];
  const browser: ThumbnailBrowser = { newPage: async () => pages.shift() as ThumbnailBrowserPage };
  return { browser, log };
}

/** Runs a capture with the waits of the capture skipped. */
async function captureScripted(t: TestContext, browser: ThumbnailBrowser) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let settled = false;
  const run = captureThumbnailOptions(browser, { url: 'https://example-template.webflow.io/', hostname: 'example-template.webflow.io', inlineImages: false }, 'off').finally(() => {
    settled = true;
  });
  run.catch(() => undefined);
  while (!settled) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(5000);
  }
  return run;
}

const pinnedCodes = (result: ThumbnailOptionsResult, kind: 'main' | 'hover'): string[] =>
  result.files.filter((file) => file.kind === kind).flatMap((file) => file.warnings.map((warning) => warning.code)).filter((code) => code.startsWith('PINNED_'));

test('a page that moves an element with the scroll gets one frame for the image, and no pinned warning', async (t) => {
  const { browser, log } = scriptedBrowser({ movedIn: ['main', 'hover'], singleLowerSpread: 38 });
  const result = await captureScripted(t, browser);
  assert.deepEqual(result.capture.frames, { main: 'single', hover: 'single' });
  // One frame of the whole region for each image, drawn below the window, from the region start.
  const frames = log.siteShots.filter((shot) => shot.clip);
  assert.deepEqual(frames.map((shot) => shot.clip), [
    { x: 0, y: 0, width: 1440, height: 2100 },
    { x: 0, y: 2100, width: 1440, height: 2100 },
  ]);
  assert.ok(frames.every((shot) => shot.captureBeyondViewport === true));
  // The frame from the page top has the top bars in their place; lower frames keep them hidden.
  assert.equal(log.barsShown, 1);
  assert.equal(log.used.length, 2);
  assert.deepEqual(pinnedCodes(result, 'main'), []);
  assert.deepEqual(pinnedCodes(result, 'hover'), []);
  // The result still says what the joined capture found.
  assert.equal(result.moved_elements.main.length, 1);
  assert.equal(result.capture.segments.count, 6);
});

test('a single frame that lost the content of the lower half is not used: the joined image stays, with its warning', async (t) => {
  const { browser, log } = scriptedBrowser({ movedIn: ['main'], singleLowerSpread: 5 });
  const result = await captureScripted(t, browser);
  assert.deepEqual(result.capture.frames, { main: 'joined', hover: 'joined' });
  assert.equal(log.used.length, 0);
  assert.deepEqual(pinnedCodes(result, 'main'), ['PINNED_ELEMENT_REPEATS', 'PINNED_ELEMENT_REPEATS', 'PINNED_ELEMENT_REPEATS']);
  // The image with no moved element has no trial frame.
  assert.equal(log.siteShots.filter((shot) => shot.clip).length, 1);
  assert.deepEqual(pinnedCodes(result, 'hover'), []);
});

// ---------- redirect and time limit in the capture ----------

test('a redirect to another host is aborted and reported, and no screenshot is taken', async () => {
  let aborted = 0;
  let screenshots = 0;
  let handler: ((request: ThumbnailBrowserRequest) => void) | undefined;
  const frame = {};
  const makePage = (): ThumbnailBrowserPage => ({
    setViewport: async () => undefined,
    setRequestInterception: async () => undefined,
    on: ((event: 'request' | 'response', value: (request: ThumbnailBrowserRequest) => void) => {
      if (event === 'request') handler = value;
    }) as ThumbnailBrowserPage['on'],
    mainFrame: () => frame,
    goto: async () => {
      handler?.({
        isNavigationRequest: () => true,
        frame: () => frame,
        url: () => 'https://evil.example/landing',
        abort: async () => {
          aborted += 1;
        },
        continue: async () => undefined,
      });
      throw new Error('net::ERR_ABORTED');
    },
    setContent: async () => undefined,
    evaluate: async () => undefined,
    screenshot: async () => {
      screenshots += 1;
      return '';
    },
    bringToFront: async () => undefined,
    url: () => 'about:blank',
    title: async () => '',
    close: async () => undefined,
  });
  const browser: ThumbnailBrowser = { newPage: async () => makePage() };
  await assert.rejects(
    captureThumbnailOptions(browser, { url: 'https://example-template.webflow.io/', hostname: 'example-template.webflow.io', inlineImages: false }),
    (error: unknown) =>
      error instanceof PublishedSiteScreenshotError &&
      error.code === 'REDIRECT_NOT_ALLOWED' &&
      (error.details as { redirect_host?: string }).redirect_host === 'evil.example',
  );
  assert.equal(aborted, 1);
  assert.equal(screenshots, 0);
});

test('a run that passes the time limit stops with a timeout error', async () => {
  await assert.rejects(
    withThumbnailRunLimit(() => new Promise((resolve) => setTimeout(resolve, 200)), 20),
    (error: unknown) => error instanceof PublishedSiteScreenshotError && error.code === 'THUMBNAIL_RUN_TIMEOUT',
  );
  assert.equal(await withThumbnailRunLimit(async () => 'done', 1_000), 'done');
});

// ---------- gallery link ----------

test('the gallery page needs a valid signature and shows checks and warnings', async () => {
  const secret = 'test-signing-value';
  const origin = 'https://worker.example';
  const manifest: ThumbnailGalleryManifest = {
    final_url: 'https://example-template.webflow.io/',
    page_title: 'Example <b>',
    captured_at: '2026-11-30T00:00:00.000Z',
    files: fakeResult.files.map((file, index) => ({ id: `shot-${index}`, option: file.option, kind: file.kind, file_name: file.file_name, check: file.check, warnings: file.warnings })),
  };
  const deps = { secret, origin, getManifest: async (id: string) => (id === 'g1' ? manifest : null) };
  const good = new URL(await buildThumbnailOptionsGalleryUrl({ origin, secret, id: 'g1' }));
  const page = await handleThumbnailOptionsGalleryRequest(good, deps);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /full-bleed, main/);
  assert.match(html, /webp, 750 x 995, 2000 bytes: pass/);
  assert.match(html, /Warning: look/);
  assert.match(html, /\/screenshot-view\?id=shot-0/);
  assert.equal(html.includes('Example <b>'), false, 'the title is escaped');

  const tampered = new URL(good);
  tampered.searchParams.set('id', 'g2');
  assert.equal((await handleThumbnailOptionsGalleryRequest(tampered, deps)).status, 403);
  const expired = new URL(await buildThumbnailOptionsGalleryUrl({ origin, secret, id: 'g1', ttlSeconds: -10 }));
  assert.equal((await handleThumbnailOptionsGalleryRequest(expired, deps)).status, 410);
  assert.equal((await handleThumbnailOptionsGalleryRequest(good, { ...deps, secret: undefined })).status, 503);
});

test('a capture refuses a page request to an address that is not a public https name, in the top frame and in a child frame', async () => {
  const outcomes: Record<string, string> = {};
  let handler: ((request: ThumbnailBrowserRequest) => void) | undefined;
  const frame = {};
  const childFrame = {};
  const ask = (url: string, options: { navigation?: boolean; frame?: unknown } = {}) =>
    handler?.({
      isNavigationRequest: () => options.navigation ?? false,
      frame: () => options.frame ?? frame,
      url: () => url,
      abort: async () => void (outcomes[url] = 'aborted'),
      continue: async () => void (outcomes[url] = 'continued'),
    });
  const makePage = (): ThumbnailBrowserPage => ({
    setViewport: async () => undefined,
    setRequestInterception: async () => undefined,
    on: ((event: 'request' | 'response', value: (request: ThumbnailBrowserRequest) => void) => {
      if (event === 'request') handler = value;
    }) as ThumbnailBrowserPage['on'],
    mainFrame: () => frame,
    goto: async () => {
      ask('https://example-template.webflow.io/', { navigation: true });
      ask('https://cdn.prod.website-files.com/site/hero.webp');
      ask('https://192.0.2.7/pixel.gif');
      ask('http://assets.example.com/a.js');
      ask('https://assets.example.com:8443/a.js');
      ask('https://localhost/', { navigation: true, frame: childFrame });
      throw new Error('stop here: the test reads the request decisions only');
    },
    setContent: async () => undefined,
    evaluate: async () => undefined,
    screenshot: async () => '',
    bringToFront: async () => undefined,
    url: () => 'https://example-template.webflow.io/',
    title: async () => '',
    close: async () => undefined,
  });
  await assert.rejects(captureThumbnailOptions({ newPage: async () => makePage() }, { url: 'https://example-template.webflow.io/', hostname: 'example-template.webflow.io', inlineImages: false }));
  assert.deepEqual(outcomes, {
    'https://example-template.webflow.io/': 'continued',
    'https://cdn.prod.website-files.com/site/hero.webp': 'continued',
    'https://192.0.2.7/pixel.gif': 'aborted',
    'http://assets.example.com/a.js': 'aborted',
    'https://assets.example.com:8443/a.js': 'aborted',
    'https://localhost/': 'aborted',
  });
});

test('a redirect of the top document to another port of the same host is not followed', () => {
  assert.equal(isAllowedNavigation('example-template.webflow.io', 'https://example-template.webflow.io:8443/'), false);
  assert.equal(isAllowedNavigation('example-template.webflow.io', 'https://example-template.webflow.io:443/'), true);
});
