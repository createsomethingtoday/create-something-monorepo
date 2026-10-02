import html from './widget.html?raw';
import runtime from './widget-runtime.js?raw';
import hls from 'hls.js/dist/hls.min.js?raw';

export const PCN_WIDGET_URI = 'ui://pcn/learning-v1.html';
/** No browser cookies, provider IDs, credentials or course data are embedded. */
export const PCN_WIDGET_HTML = html
  .replace('/* PCN_HLS */', hls)
  .replace('/* PCN_RUNTIME */', runtime);
