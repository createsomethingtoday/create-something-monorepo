/**
 * Thumbnail options for a published template (reviewer tool, read-only).
 *
 * From one published *.webflow.io page the tool makes main + hover thumbnail
 * options in the two layouts that 97% of live Marketplace thumbnails use:
 * full bleed, and framed (the screenshot as a card on a background made from
 * the site's own colours). Nothing is added to the picture and the screenshot
 * is cropped, never stretched. Output: WebP, exactly 750 x 995, max 300 KB
 * (the limits of the submission form).
 *
 * This file holds the pure parts: the settings, the address rule, the layout
 * measures, the colour choice, the file check and the warning rules. The
 * browser work is in thumbnail-options-capture.ts.
 */

import { assertPublishedWebflowUrl, PublishedSiteScreenshotError, type PublishedScreenshotRef } from './published-site-screenshots.js';
import { captureOrigin, checkTopNavigation, type RefusedCaptureRequest } from './capture-network-policy.js';

export const THUMBNAIL_WIDTH = 750;
export const THUMBNAIL_HEIGHT = 995;
export const THUMBNAIL_MAX_BYTES = 300 * 1024;

export type ThumbnailOptionName = 'full-bleed' | 'framed-tone' | 'framed-accent' | 'framed-gradient';
export type ThumbnailKind = 'main' | 'hover';

export interface ThumbnailFrameStyle {
  /** Side and top margin of the card on the 750 x 995 canvas, px. */
  margin: number;
  /** Radius of the two top corners, px. The card runs off the bottom edge. */
  radius: number;
  shadow: boolean;
}

/**
 * Every value that is a product decision, in one place. The defaults are the
 * prototype's: framed measures are the median, p75 and p90 of 303 live framed
 * thumbnails. Change a value here; nothing else holds a copy.
 */
export const THUMBNAIL_OPTION_SETTINGS = {
  /** Browser window for the capture. 1440 wide; two segments of 1050 make one image. */
  captureWidth: 1440,
  segmentHeight: 1050,
  /** Page pixels captured for one image: enough for the narrowest card to run off the bottom. */
  regionHeight: 2100,
  frames: {
    'full-bleed': { margin: 0, radius: 0, shadow: false },
    'framed-tone': { margin: 30, radius: 2, shadow: false },
    'framed-accent': { margin: 40, radius: 8, shadow: false },
    'framed-gradient': { margin: 50, radius: 11, shadow: true },
  } satisfies Record<ThumbnailOptionName, ThumbnailFrameStyle>,
  /** CSS box-shadow of a card with shadow: true. */
  shadowCss: '0 10px 28px rgba(0, 0, 0, 0.28)',
  /** Hover image: the first section that starts at or below this page offset. */
  hoverFrom: 'later-section' as const,
  hoverMinStartY: 1900,
  hoverMaxCandidates: 4,
  /** Hide the Webflow badge and small fixed overlays (cookie bar, chat, buy button). */
  hideBadgeAndOverlays: true,
  /** Wait for intro animations after load, and after the scroll through the page, ms. */
  introSettleMs: 2500,
  postScrollSettleMs: 1500,
  segmentSettleMs: 900,
  /** WebP quality steps, tried from the first until the file is within the weight limit. */
  qualitySteps: [88, 82, 76, 70, 64, 58, 52, 46, 40],
  /** A luminance spread under this value means an almost empty picture. */
  emptyContrast: 12,
} as const;

/** Limits that keep the tool from being a general fetcher. */
export const THUMBNAIL_OPTION_LIMITS = {
  /** Page load, ms. */
  navigationTimeoutMs: 30_000,
  /** Whole run (load, capture, compose), ms. */
  runTimeoutMs: 110_000,
  /** Largest page HTML that is accepted, bytes. */
  maxHtmlBytes: 5 * 1024 * 1024,
  /** The scroll through the page stops at this height, px. */
  maxScrollPx: 30_000,
  /** Largest output file, bytes (the form limit). */
  maxFileBytes: THUMBNAIL_MAX_BYTES,
  /** Largest number of output files for one run. */
  maxFiles: 8,
} as const;

export interface ThumbnailOptionsInput {
  published_url: string;
  inline_images?: boolean;
}

export interface ThumbnailOptionsRequest {
  url: string;
  hostname: string;
  inlineImages: boolean;
}

export function normalizeThumbnailOptionsInput(input: ThumbnailOptionsInput): ThumbnailOptionsRequest {
  const url = assertPublishedWebflowUrl(input.published_url);
  if (url.port) {
    throw new PublishedSiteScreenshotError('INVALID_URL', 'published_url must not set a port.', 400, { port: url.port });
  }
  return { url: url.toString(), hostname: url.hostname.toLowerCase(), inlineImages: input.inline_images ?? false };
}

/**
 * The address rule for every navigation of the top document of the capture:
 * the one origin of the requested page (https, the same host, the default
 * port). A redirect to another host (also another *.webflow.io site) or to
 * another port is not followed. See capture-network-policy.ts.
 */
export function isAllowedNavigation(requestedHostname: string, targetUrl: string): boolean {
  return checkTopNavigation(captureOrigin(requestedHostname), targetUrl).allowed;
}

// ---------- layout measures ----------

export interface ThumbnailLayout {
  option: ThumbnailOptionName;
  margin: number;
  radius: number;
  shadow: boolean;
  /** Card box on the canvas. */
  cardLeft: number;
  cardTop: number;
  cardWidth: number;
  cardHeight: number;
  /** Scale from page pixels to canvas pixels. One value for x and y: no stretch. */
  scale: number;
  /** Page pixels (height) that the card shows: the crop of the capture. */
  sourceHeight: number;
}

/**
 * Card geometry for one option. `regionHeight` is the captured page height for
 * this image; a short page gives a shorter card instead of a stretched one.
 */
export function thumbnailLayout(
  option: ThumbnailOptionName,
  regionHeight: number = THUMBNAIL_OPTION_SETTINGS.regionHeight,
  settings: typeof THUMBNAIL_OPTION_SETTINGS = THUMBNAIL_OPTION_SETTINGS,
): ThumbnailLayout {
  const frame = settings.frames[option];
  const cardWidth = THUMBNAIL_WIDTH - 2 * frame.margin;
  const scale = cardWidth / settings.captureWidth;
  const fullCardHeight = THUMBNAIL_HEIGHT - frame.margin;
  const cardHeight = Math.min(fullCardHeight, Math.floor(regionHeight * scale));
  return {
    option,
    margin: frame.margin,
    radius: frame.radius,
    shadow: frame.shadow,
    cardLeft: frame.margin,
    cardTop: frame.margin,
    cardWidth,
    cardHeight,
    scale,
    sourceHeight: Math.ceil(cardHeight / scale),
  };
}

// ---------- colours ----------

export type Rgb = [number, number, number];

export function rgbToHsl([r0, g0, b0]: Rgb): [number, number, number] {
  const r = r0 / 255;
  const g = g0 / 255;
  const b = b0 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb([h0, s, l]: [number, number, number]): Rgb {
  const h = ((h0 % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255)) as Rgb;
}

export const rgbToHex = (rgb: Rgb): string => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface PaintedColour {
  rgb: Rgb;
  /** Painted area in px², summed over the elements that use the colour. */
  area: number;
  /** Number of links and buttons that use the colour. */
  controls: number;
}

/** base = the largest painted background; accent = a saturated colour of a button or link, else a saturated block. */
export function pickSiteColours(painted: PaintedColour[]): { base: Rgb; accent: Rgb | null } {
  const sorted = [...painted].sort((a, b) => b.area - a.area);
  const base: Rgb = sorted[0]?.rgb ?? [255, 255, 255];
  const total = sorted.reduce((sum, c) => sum + c.area, 0) || 1;
  const saturated = sorted.filter((c) => {
    const [, s, l] = rgbToHsl(c.rgb);
    return s >= 0.35 && l >= 0.2 && l <= 0.8;
  });
  const accent = saturated.find((c) => c.controls > 0) ?? saturated.find((c) => c.area / total > 0.002);
  return { base, accent: accent?.rgb ?? null };
}

export interface ThumbnailBackground {
  kind: 'none' | 'plain' | 'gradient';
  colors: string[];
}

/** Backgrounds from the site's own colours. The accent option is left out when the site has no accent. */
export function buildThumbnailBackgrounds(
  base: Rgb,
  accent: Rgb | null,
): Partial<Record<ThumbnailOptionName, ThumbnailBackground>> {
  const [bh, bs, bl] = rgbToHsl(base);
  const toneL = bl > 0.5 ? clamp(bl - 0.12, 0, 1) : clamp(bl + 0.1, 0, 1);
  const backgrounds: Partial<Record<ThumbnailOptionName, ThumbnailBackground>> = {
    'full-bleed': { kind: 'none', colors: [rgbToHex(base)] },
    'framed-tone': { kind: 'plain', colors: [rgbToHex(hslToRgb([bh, bs, toneL]))] },
  };
  if (accent) {
    const [ah, as, al] = rgbToHsl(accent);
    backgrounds['framed-accent'] = { kind: 'plain', colors: [rgbToHex(accent)] };
    // Same hue, another lightness: the gradient stays inside the site's palette.
    const to = hslToRgb([ah, as, clamp(al > 0.5 ? al - 0.22 : al + 0.22, 0.15, 0.85)]);
    backgrounds['framed-gradient'] = { kind: 'gradient', colors: [rgbToHex(accent), rgbToHex(to)] };
  } else {
    const from = hslToRgb([bh, bs, bl > 0.5 ? clamp(bl - 0.06, 0, 1) : clamp(bl + 0.06, 0, 1)]);
    const to = hslToRgb([bh, bs, bl > 0.5 ? clamp(bl - 0.24, 0, 1) : clamp(bl + 0.22, 0, 1)]);
    backgrounds['framed-gradient'] = { kind: 'gradient', colors: [rgbToHex(from), rgbToHex(to)] };
  }
  return backgrounds;
}

export function backgroundCss(background: ThumbnailBackground): string {
  return background.kind === 'gradient'
    ? `linear-gradient(to bottom right, ${background.colors[0]}, ${background.colors[1]})`
    : background.colors[0];
}

// ---------- hover start ----------

/** Section starts that can open the hover image, nearest first. Falls back to one fixed offset. */
export function hoverStartCandidates(
  sectionTops: number[],
  pageHeight: number,
  settings: typeof THUMBNAIL_OPTION_SETTINGS = THUMBNAIL_OPTION_SETTINGS,
): number[] {
  const lastStart = Math.max(0, pageHeight - settings.regionHeight);
  const candidates = [...new Set(sectionTops)]
    .filter((top) => top >= settings.hoverMinStartY && top <= lastStart)
    .sort((a, b) => a - b)
    .slice(0, settings.hoverMaxCandidates);
  if (candidates.length === 0) candidates.push(Math.min(1910, lastStart));
  return candidates;
}

// ---------- file check ----------

export interface WebpInfo {
  format: 'webp';
  width: number;
  height: number;
}

/** Reads type and pixel size from the file bytes (lossy VP8, lossless VP8L and extended VP8X). */
export function readWebpInfo(bytes: Uint8Array): WebpInfo | null {
  const ascii = (from: number, length: number): string => String.fromCharCode(...bytes.subarray(from, from + length));
  if (bytes.length < 30 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP') return null;
  const chunk = ascii(12, 4);
  if (chunk === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return {
      format: 'webp',
      width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
      height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    return {
      format: 'webp',
      width: (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1,
      height: (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1,
    };
  }
  return null;
}

export interface ThumbnailFileCheck {
  format: string;
  width: number | null;
  height: number | null;
  bytes: number;
  ok: boolean;
  problems: string[];
}

/** The submission form's three checks: type, pixel size, weight. */
export function checkThumbnailFile(bytes: Uint8Array): ThumbnailFileCheck {
  const info = readWebpInfo(bytes);
  const problems: string[] = [];
  if (!info) problems.push('type: not a WebP file');
  else if (info.width !== THUMBNAIL_WIDTH || info.height !== THUMBNAIL_HEIGHT) {
    problems.push(`size: ${info.width} x ${info.height}, must be ${THUMBNAIL_WIDTH} x ${THUMBNAIL_HEIGHT}`);
  }
  if (bytes.length > THUMBNAIL_MAX_BYTES) problems.push(`weight: ${bytes.length} bytes, limit ${THUMBNAIL_MAX_BYTES}`);
  return {
    format: info ? 'webp' : 'unknown',
    width: info?.width ?? null,
    height: info?.height ?? null,
    bytes: bytes.length,
    ok: problems.length === 0,
    problems,
  };
}

// ---------- warnings ----------

export interface ThumbnailWarning {
  code:
    | 'PINNED_ELEMENT_REPEATS'
    | 'PINNED_ELEMENT_POSSIBLE'
    | 'SCROLL_NOT_APPLIED'
    | 'IMAGES_NOT_LOADED'
    | 'FONTS_FAILED'
    | 'ALMOST_EMPTY'
    | 'PAGE_SHORT'
    | 'LOAD_TIMEOUT';
  message: string;
}

/**
 * An element that the page moved with the scroll between the two segments of
 * one image (fixed, sticky, or moved by script), so it can show twice.
 * `moved_elements` of a result lists what the joined capture found, also for
 * an image that then used a single frame.
 */
export interface MovedElement {
  /** Top edge in the joined region, page pixels from the region start. */
  regionTop: number;
  regionBottom: number;
  width: number;
  height: number;
  tag: string;
  /** Mean pixel difference of the two copies, 0 to 255. Low = the same picture twice. */
  difference: number | null;
  /** Luminance spread of the second copy. Low = flat colour, nothing to see. */
  contrast: number | null;
}

export const PINNED_SAME_PICTURE_MAX_DIFFERENCE = 30;
export const PINNED_FLAT_MAX_CONTRAST = 8;
/**
 * The single frame is used when the luminance spread of its lower half is at
 * least this share of the spread in the joined capture. A lower value means
 * that content which the page shows only after a scroll is not in the frame.
 */
export const SINGLE_FRAME_MIN_LOWER_SHARE = 0.6;

/** A moved element whose second copy is not flat colour: it can be seen twice. */
const movedElementShows = (element: MovedElement): boolean =>
  element.contrast === null || element.contrast > PINNED_FLAT_MAX_CONTRAST;

/**
 * True when the joined capture of a region can show an element twice. The
 * capture then tries one frame of the whole region in place of two segments.
 */
export function joinedCaptureCanRepeat(moved: MovedElement[]): boolean {
  return moved.some(movedElementShows);
}

/** True when the single frame keeps the content of the lower half of the joined capture. */
export function singleFrameKeepsContent(joinedLowerSpread: number, singleLowerSpread: number): boolean {
  return singleLowerSpread >= joinedLowerSpread * SINGLE_FRAME_MIN_LOWER_SHARE;
}

/**
 * Pinned-element warning for one file. A moved element counts when its second
 * copy is inside the part of the capture that this option shows, and the copy
 * is not flat colour. Same picture twice = "repeats"; another picture at the
 * pinned place = "possible".
 */
export function pinnedWarningsForFile(layout: ThumbnailLayout, moved: MovedElement[]): ThumbnailWarning[] {
  const visible = moved.filter((element) => element.regionTop < layout.sourceHeight - 20 && movedElementShows(element));
  if (visible.length === 0) return [];
  const repeats = visible.filter(
    (element) => element.difference !== null && element.difference <= PINNED_SAME_PICTURE_MAX_DIFFERENCE,
  );
  if (repeats.length > 0) {
    return [
      {
        code: 'PINNED_ELEMENT_REPEATS',
        message: `${repeats.length} element(s) that the page pins while it scrolls show twice in this image (joined capture). Look at the image before you use it.`,
      },
    ];
  }
  return [
    {
      code: 'PINNED_ELEMENT_POSSIBLE',
      message: `${visible.length} element(s) moved with the scroll between the two capture segments. A repeated or cut element is possible; look at the image.`,
    },
  ];
}

// ---------- executor contract and tool result ----------

export interface CapturedThumbnailFile {
  option: ThumbnailOptionName;
  kind: ThumbnailKind;
  file_name: string;
  mime_type: 'image/webp';
  /** Base64 WebP bytes. */
  data: string;
  quality: number;
  check: ThumbnailFileCheck;
  warnings: ThumbnailWarning[];
}

export interface ThumbnailOptionsResult {
  final_url: string;
  page_title: string | null;
  capture: {
    /** The default: two window captures joined. `frames` gives the method of each image. */
    method: 'joined';
    /**
     * 'single' = one frame of the whole region, used when the joined capture
     * showed an element twice. Absent in a result made before this field.
     */
    frames?: Record<ThumbnailKind, 'joined' | 'single'>;
    window: string;
    load_state: 'networkidle' | 'timeout';
    page_height_px: number;
    hover_start_y: number;
    duration_ms: number;
    /** The window captures (PNG) that went from the browser to the server and back to the compose page. */
    segments: { count: number; png_bytes_total: number; png_bytes_largest: number };
    /** What the network policy saw: all requests, the refused ones, and the first refused ones by kind and host. */
    network?: { requests: number; refused: number; refused_requests: RefusedCaptureRequest[] };
  };
  colours: { base: string; accent: string | null };
  backgrounds: Partial<Record<ThumbnailOptionName, ThumbnailBackground>>;
  hidden_overlays: Array<{ reason: string; text: string }>;
  moved_elements: Record<ThumbnailKind, MovedElement[]>;
  files: CapturedThumbnailFile[];
}

export type ThumbnailOptionsExecutor = (request: ThumbnailOptionsRequest) => Promise<ThumbnailOptionsResult>;

export interface ThumbnailGalleryManifest {
  final_url: string;
  page_title: string | null;
  captured_at: string;
  files: Array<{
    id: string;
    option: ThumbnailOptionName;
    kind: ThumbnailKind;
    file_name: string;
    check: ThumbnailFileCheck;
    warnings: ThumbnailWarning[];
  }>;
}

export interface ThumbnailOptionsConfig {
  executor?: ThumbnailOptionsExecutor;
  /** Stores one file for about 1 hour and returns its signed link (or null without storage). */
  publishFile?: (file: { data: string; mime_type: string }) => Promise<PublishedScreenshotRef | null>;
  /** Stores the gallery manifest and returns one signed link to a page with every file. */
  publishGallery?: (manifest: ThumbnailGalleryManifest) => Promise<string | null>;
}

export const THUMBNAIL_OPTIONS_VIEW_NOTE =
  'The human reviewer cannot see inline images. Share the gallery_url (one page with every option, valid about 1 hour) in your reply. These files are suggestions for the creator: this tool changes no asset, no listing and no review state, and it does not put a thumbnail on a listing.';

/** Runs the capture, stores the files, and builds the tool result. Shared by the MCP tool and the local run. */
export async function runThumbnailOptions(input: ThumbnailOptionsInput, config: ThumbnailOptionsConfig) {
  const request = normalizeThumbnailOptionsInput(input);
  if (!config.executor) {
    throw new PublishedSiteScreenshotError(
      'THUMBNAIL_OPTIONS_NOT_CONFIGURED',
      'Thumbnail options are not configured on this deployment (missing Browser Rendering binding).',
      503,
    );
  }
  const result = await config.executor(request);
  const publish = config.publishFile;
  const published = publish
    ? await Promise.all(result.files.map((file) => publish(file).catch(() => null)))
    : result.files.map(() => null);
  let galleryUrl: string | null = null;
  if (config.publishGallery && published.some(Boolean)) {
    galleryUrl = await config
      .publishGallery({
        final_url: result.final_url,
        page_title: result.page_title,
        captured_at: new Date().toISOString(),
        files: result.files.flatMap((file, index) => {
          const ref = published[index];
          if (!ref) return [];
          return [
            { id: ref.id, option: file.option, kind: file.kind, file_name: file.file_name, check: file.check, warnings: file.warnings },
          ];
        }),
      })
      .catch(() => null);
  }
  const files = result.files.map(({ data: _data, ...file }, index) => ({
    ...file,
    ...(published[index] ? { view_url: published[index].view_url } : {}),
  }));
  const summary = {
    final_url: result.final_url,
    page_title: result.page_title,
    ...(galleryUrl ? { gallery_url: galleryUrl } : {}),
    read_only: true,
    capture: result.capture,
    colours: result.colours,
    backgrounds: result.backgrounds,
    hidden_overlays: result.hidden_overlays,
    checks: {
      files: files.length,
      passed: files.filter((file) => file.check.ok).length,
      with_warning: files.filter((file) => file.warnings.length > 0).length,
    },
    files,
    settings: THUMBNAIL_OPTION_SETTINGS,
    limits: THUMBNAIL_OPTION_LIMITS,
    view_note: THUMBNAIL_OPTIONS_VIEW_NOTE,
  };
  const inline = request.inlineImages ? result.files.filter((file) => file.kind === 'main') : [];
  return { summary, inline, result };
}
