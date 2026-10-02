import type { RequestEvent } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { PCN_WIDGET_HTML } from '$lib/chatgpt/widget';
import { PCN_PREVIEW_HOST } from '$lib/chatgpt/preview-host';

/** Synthetic, dev-only bridge harness. Never authenticates or calls PCN APIs. */
export function GET(event?: Pick<RequestEvent, 'url'>) {
  if (!dev) return new Response('Not found', { status: 404 });
  const requested = Number(event?.url.searchParams.get('width'));
  const width =
    Number.isInteger(requested) && requested >= 320 && requested <= 1600
      ? requested + 'px'
      : '100%';
  const source = JSON.stringify(PCN_WIDGET_HTML).replaceAll('<', '\\u003c');
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PCN synthetic preview</title><style>body{margin:0;font-family:system-ui}aside{padding:10px;background:#ede2bd;color:#3e3318}iframe{display:block;width:${width};max-width:100%;margin:auto;height:calc(100vh - 42px);border:0}</style></head><body><aside>Synthetic fixture preview · no account, private content, provider calls or real saves</aside><iframe title="PCN extension preview" sandbox="allow-scripts allow-same-origin"></iframe><script>document.querySelector('iframe').srcdoc=${source};${PCN_PREVIEW_HOST}</script></body></html>`,
    {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
    }
  );
}
