import puppeteer, { type BrowserWorker } from '@cloudflare/puppeteer';

import { PublishedSiteScreenshotError } from '../src/published-site-screenshots.js';
import { captureThumbnailOptions, withThumbnailRunLimit, type ThumbnailBrowser } from '../src/thumbnail-options-capture.js';
import type { ThumbnailOptionsExecutor } from '../src/thumbnail-options.js';
import type { CapturePolicyMode } from '../src/capture-network-policy.js';

/**
 * Thumbnail options on the Worker's Browser Rendering binding. Capture, crop,
 * compose and WebP encoding all run in that one browser session, so the tool
 * needs no image library in the Worker and no new service.
 */
export function createBrowserRenderingThumbnailExecutor(
  binding: BrowserWorker | undefined,
  policyMode: CapturePolicyMode | 'off' = 'enforce',
): ThumbnailOptionsExecutor {
  return async (request) => {
    if (!binding) {
      throw new PublishedSiteScreenshotError(
        'BROWSER_BINDING_MISSING',
        'Browser Rendering binding (BROWSER) is not configured on this Worker.',
        503,
      );
    }
    let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
    try {
      browser = await puppeteer.launch(binding);
      const launched = browser as unknown as ThumbnailBrowser;
      return await withThumbnailRunLimit(() => captureThumbnailOptions(launched, request, policyMode, 'hosted-proxy'));
    } catch (error) {
      if (error instanceof PublishedSiteScreenshotError) throw error;
      throw new PublishedSiteScreenshotError(
        'BROWSER_RENDERING_FAILED',
        error instanceof Error ? error.message : 'Browser Rendering capture failed.',
        502,
        { url: request.url },
      );
    } finally {
      await browser?.close().catch(() => undefined);
    }
  };
}
