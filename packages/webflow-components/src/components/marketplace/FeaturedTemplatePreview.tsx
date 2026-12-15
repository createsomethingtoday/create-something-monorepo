import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { applyHostInert } from './modalIsolation';
import { marketplacePrimaryLabel } from './templateDetailOffer';
import {
  PREVIEW_IFRAME_SANDBOX,
  safeCreatorUrl,
  safeImageUrl,
  safeMarketplaceUrl,
  safePreviewPageUrl,
  safePreviewUrl,
} from './templateUrlSafety';

export type FeaturedTemplatePreviewDevice = 'desktop' | 'tablet' | 'mobile';

export interface FeaturedTemplatePreviewTerm {
  name: string;
  slug: string;
  url?: string;
}

export interface FeaturedTemplatePreviewItem {
  id: string;
  template_slug: string;
  name: string;
  url: string | null;
  website_url: string | null;
  purchase_url: string | null;
  creator_name: string | null;
  price: number | null;
  is_free: boolean;
  reviewer_pick_reason: string | null;
  description_short?: string | null;
  template_type?: string | null;
  category_groups?: FeaturedTemplatePreviewTerm[];
  child_categories?: FeaturedTemplatePreviewTerm[];
  styles?: FeaturedTemplatePreviewTerm[];
}

/** The views of the side panel. Pages and Creator show only when the host passes their data. */
export type FeaturedTemplatePreviewSideView = 'details' | 'pages' | 'creator';

/** One page of the published template site. */
export interface FeaturedTemplatePreviewPage {
  name: string;
  /** Path on the preview site, for example "/pricing". A page on another origin is dropped. */
  path: string;
  thumbnailUrl?: string | null;
}

/** A template the creator picked for their storefront. */
export interface FeaturedTemplatePreviewCreatorPick {
  name: string;
  /** Marketplace detail page of the template. */
  url: string;
  thumbnailUrl?: string | null;
  priceLabel?: string | null;
  note?: string | null;
}

/**
 * Creator identity plus the creator's published storefront fields. Each part
 * of the Creator view shows only when its field has a safe value.
 */
export interface FeaturedTemplatePreviewCreator {
  name: string;
  avatarUrl?: string | null;
  /** Marketplace profile of the creator. */
  profileUrl?: string | null;
  templateCount?: number | null;
  positioning?: string | null;
  /** The creator's own site (storefront portfolio link). HTTPS only. */
  websiteUrl?: string | null;
  /** Storefront support link: HTTPS, or mailto with one plain address. */
  supportUrl?: string | null;
  supportText?: string | null;
  picks?: FeaturedTemplatePreviewCreatorPick[];
}

export interface FeaturedTemplatePreviewProps {
  item: FeaturedTemplatePreviewItem;
  index: number;
  total: number;
  hasPrevious: boolean;
  hasNext: boolean;
  loadingNext?: boolean;
  navigationError?: string | null;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onPrimaryAction?: () => void;
  onOpenSite?: () => void;
  /** Pages of the template. With at least one safe page the side panel offers the Pages view. */
  pages?: FeaturedTemplatePreviewPage[];
  /** Utility pages (style guide, 404), shown apart from the page thumbnails. */
  utilityPages?: FeaturedTemplatePreviewPage[];
  /** Creator identity and storefront fields. With a name the side panel offers the Creator view. */
  creator?: FeaturedTemplatePreviewCreator | null;
  /** The view the side panel opens with. A view without data falls back to Details. */
  initialSideView?: FeaturedTemplatePreviewSideView;
}

export function shouldResetFeaturedPreviewLoad(previousItemId: string, nextItemId: string): boolean {
  return previousItemId !== nextItemId;
}

/** `fit` is the small-window mode: the template gets the width the window has. */
export type FeaturedTemplatePreviewViewportMode = FeaturedTemplatePreviewDevice | 'fit';

export interface FeaturedTemplatePreviewViewport {
  /** The viewport width the template sees, in CSS px. */
  width: number;
  /** The viewport height the template sees, in CSS px. */
  height: number;
  /** The factor that fits that viewport into the stage. Never above 1. */
  scale: number;
}

/** Narrowest viewport that Webflow serves the desktop layout to with room to spare. */
export const FEATURED_PREVIEW_DESKTOP_MIN_WIDTH = 1280;
const DEVICE_VIEWPORTS = {
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
} as const;
/** After this the loading state becomes a failure state with a way out. */
export const FEATURED_PREVIEW_LOAD_LIMIT_MS = 12_000;

/**
 * The device modes promise a viewport, not a box size. A template reads its
 * breakpoints from the frame's real width, so each mode keeps a fixed virtual
 * width and is scaled down to fit when the stage is narrower.
 */
export function resolveFeaturedPreviewViewport(
  mode: FeaturedTemplatePreviewViewportMode,
  availableWidth: number,
  availableHeight: number,
): FeaturedTemplatePreviewViewport {
  const stageWidth = Math.max(1, Math.floor(availableWidth));
  const stageHeight = Math.max(1, Math.floor(availableHeight));
  if (mode === 'fit') return { width: stageWidth, height: stageHeight, scale: 1 };
  const width = mode === 'desktop' ? Math.max(FEATURED_PREVIEW_DESKTOP_MIN_WIDTH, stageWidth) : DEVICE_VIEWPORTS[mode].width;
  const scale = Math.min(1, stageWidth / width);
  const fullHeight = Math.round(stageHeight / scale);
  const height = mode === 'desktop' ? fullHeight : Math.min(DEVICE_VIEWPORTS[mode].height, fullHeight);
  return { width, height, scale };
}

/** The element that has focus, also when it is inside an open shadow root. */
export function deepActiveElement(root: { activeElement: Element | null }): Element | null {
  let active = root.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const FEATURED_TEMPLATE_PREVIEW_STYLES = `
.tmfeatured-preview,
.tmfeatured-preview * { box-sizing: border-box; }
.tmfeatured-preview {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: flex;
  min-width: 0;
  min-height: 0;
  color: #080808;
  background: #f3f3f3;
  font-family: "WF Visual Sans Variable", "WF Visual Sans", Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.tmfeatured-shell { display: flex; flex: 1; min-width: 0; min-height: 0; flex-direction: column; outline: none; }
.tmfeatured-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
.tmfeatured-toolbar {
  display: flex;
  min-height: 64px;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid #dedede;
  background: #fff;
}
.tmfeatured-button,
.tmfeatured-action,
.tmfeatured-device {
  display: inline-flex;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 13px;
  border: 1px solid #d8d8d8;
  border-radius: 4px;
  color: #080808;
  background: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
.tmfeatured-button:hover,
.tmfeatured-action:hover { border-color: #b8b8b8; background: #f7f7f7; }
.tmfeatured-device:hover { border-color: #b8b8b8; }
.tmfeatured-button:focus-visible,
.tmfeatured-action:focus-visible,
.tmfeatured-device:focus-visible { outline: 2px solid #146ef5; outline-offset: 2px; }
.tmfeatured-button[aria-disabled="true"] { cursor: not-allowed; opacity: .5; }
.tmfeatured-button[aria-disabled="true"]:hover { border-color: #d8d8d8; background: #fff; }
.tmfeatured-close { flex: 0 0 auto; }
.tmfeatured-pager { display: flex; flex: 0 0 auto; align-items: center; gap: 4px; margin-left: 4px; padding-left: 16px; border-left: 1px solid #e6e6e6; }
.tmfeatured-position { width: 84px; margin: 0; color: #080808; font-size: 14px; font-variant-numeric: tabular-nums; line-height: 1.2; text-align: center; white-space: nowrap; }
.tmfeatured-meta { min-width: 0; flex: 1; padding-left: 16px; }
.tmfeatured-name { margin: 0; overflow: hidden; font-size: 18px; font-weight: 600; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }
.tmfeatured-byline { margin: 3px 0 0; overflow: hidden; color: #5f5f5f; font-size: 13px; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }
.tmfeatured-devices { display: flex; gap: 4px; padding: 3px; border-radius: 7px; background: #f2f2f2; }
.tmfeatured-device { min-width: 78px; min-height: 38px; border-color: transparent; background: transparent; }
.tmfeatured-device { color: #3b3b3b; }
.tmfeatured-device[aria-pressed="true"] { border-color: #080808; color: #080808; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.tmfeatured-action[data-primary="true"] { border-color: #146ef5; color: #fff; background: #146ef5; }
.tmfeatured-action[data-primary="true"]:hover { border-color: #0f55d9; background: #0f55d9; }
.tmfeatured-button[data-strong="true"] { border-color: #080808; color: #fff; background: #080808; }
.tmfeatured-button[data-strong="true"]:hover { border-color: #2b2b2b; background: #2b2b2b; }
.tmfeatured-toolbar .tmfeatured-action[data-primary="true"] { min-width: 148px; }
.tmfeatured-action[data-compact="true"] { min-height: 36px; padding: 0 12px; }
.tmfeatured-action-new-tab { font-size: 14px; line-height: 1; }
.tmfeatured-nav-error { margin: 0; padding: 10px 16px; border-bottom: 1px solid #f1c8c2; color: #b42318; background: #fff5f3; font-size: 13px; line-height: 1.4; }
.tmfeatured-body { display: grid; flex: 1; min-width: 0; min-height: 0; grid-template-columns: minmax(0, 1fr) clamp(360px, 31.25vw, 400px); }
.tmfeatured-stage { display: flex; min-width: 0; min-height: 0; flex-direction: column; padding: 16px 16px 0; background: #e9e9e9; }
.tmfeatured-canvas { display: flex; flex: 1; min-width: 0; min-height: 0; align-items: flex-start; justify-content: center; }
.tmfeatured-frame-wrap { position: relative; flex: 0 0 auto; width: 100%; height: 100%; overflow: hidden; border-radius: 8px; background: #fff; box-shadow: 0 0 0 1px #d3d3d3, 0 8px 24px rgba(0,0,0,.1); }
.tmfeatured-stage[data-device="mobile"] .tmfeatured-frame-wrap { border-radius: 18px; }
.tmfeatured-frame { position: absolute; top: 0; left: 0; display: block; width: 100%; height: 100%; border: 0; background: #fff; transform-origin: 0 0; }
.tmfeatured-loading,
.tmfeatured-unavailable { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; color: #5f5f5f; background: #fff; font-size: 14px; text-align: center; }
.tmfeatured-loading p,
.tmfeatured-unavailable p { margin: 0; }
.tmfeatured-loading p { color: #2b2b2b; font-size: 16px; font-weight: 600; }
.tmfeatured-loading { pointer-events: none; }
.tmfeatured-loading-bar { position: relative; width: 168px; height: 4px; overflow: hidden; border-radius: 2px; background: #e6e6e6; }
.tmfeatured-loading-bar::after { content: ""; position: absolute; inset: 0; width: 40%; border-radius: 2px; background: #146ef5; animation: tmfeatured-load 1.1s ease-in-out infinite; }
@keyframes tmfeatured-load { from { transform: translateX(-100%); } to { transform: translateX(250%); } }
.tmfeatured-unavailable-title { color: #080808; font-size: 18px; font-weight: 600; line-height: 1.25; }
.tmfeatured-unavailable-text { max-width: 38ch; color: #3b3b3b; font-size: 15px; line-height: 1.5; }
.tmfeatured-unavailable-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.tmfeatured-caption { display: flex; width: 100%; min-height: 52px; margin: 0 auto; flex: 0 0 auto; align-items: center; gap: 16px; color: #1f1f1f; font-size: 14px; line-height: 1.3; }
.tmfeatured-caption p { margin: 0; }
.tmfeatured-viewport { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tmfeatured-nav-hint { flex: 0 0 auto; color: #1f1f1f; }
.tmfeatured-side { position: relative; min-height: 0; overflow: auto; padding: 16px 24px 0; border-left: 1px solid #dedede; background: #fff; }
.tmfeatured-side::-webkit-scrollbar { width: 10px; }
.tmfeatured-side::-webkit-scrollbar-thumb { border: 2px solid #fff; border-radius: 5px; background: #b8b8b8; }
.tmfeatured-side-end { position: sticky; bottom: 0; height: 16px; margin: 0 -24px; background: linear-gradient(rgba(255,255,255,0), #fff); pointer-events: none; }
.tmfeatured-side[data-more="true"] .tmfeatured-side-end { height: 48px; margin-top: -32px; background: linear-gradient(rgba(255,255,255,0), #fff 75%); box-shadow: inset 0 -1px 0 #d8d8d8; }
.tmfeatured-feedback { padding: 16px 18px; border: 1px solid #c9dbff; border-radius: 8px; background: #f7faff; box-shadow: inset 3px 0 0 #146ef5; }
.tmfeatured-feedback-kicker { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; color: #146ef5; font-size: 12px; font-weight: 650; letter-spacing: .04em; line-height: 1.25; text-transform: uppercase; }
.tmfeatured-feedback-mark { display: inline-flex; width: 16px; height: 16px; align-items: center; justify-content: center; border-radius: 50%; color: #fff; background: #146ef5; font-size: 10px; line-height: 1; }
.tmfeatured-feedback-label { margin: 0 0 8px; color: #080808; font-size: 18px; font-weight: 600; letter-spacing: 0; line-height: 1.25; }
.tmfeatured-feedback-text { margin: 0; font-size: 14px; line-height: 1.5; }
.tmfeatured-feedback-text[data-clamped="true"] { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 12; }
.tmfeatured-feedback-more { min-height: 40px; margin: 6px 0 -8px -8px; padding: 0 8px; border: 0; border-radius: 4px; color: #146ef5; background: transparent; font: inherit; font-size: 14px; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.tmfeatured-feedback-more:hover { color: #0f55d9; }
.tmfeatured-feedback-more:focus-visible { outline: 2px solid #146ef5; outline-offset: 2px; }
.tmfeatured-details { margin-top: 20px; }
.tmfeatured-details:first-child { margin-top: 0; }
.tmfeatured-details-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0 0 10px; }
.tmfeatured-details-heading { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.25; }
.tmfeatured-details-summary { margin: 0 0 12px; color: #3b3b3b; font-size: 14px; line-height: 1.5; }
.tmfeatured-detail-list { display: grid; margin: 0; border-top: 1px solid #ececec; }
.tmfeatured-detail-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: baseline; gap: 12px; padding: 9px 0; border-bottom: 1px solid #ececec; }
.tmfeatured-detail-row dt { color: #4a4a4a; font-size: 13px; line-height: 1.4; }
.tmfeatured-detail-row dd { display: flex; flex-wrap: wrap; gap: 5px; margin: 0; color: #080808; font-size: 13px; font-weight: 600; line-height: 1.4; }
.tmfeatured-detail-pill { min-height: 24px; padding: 2px 8px; border: 1px solid #e6e6e6; border-radius: 4px; background: #f7f7f7; font-size: 12px; font-weight: 600; line-height: 18px; }
/* Side panel views (Details, Pages, Creator). The switch reuses the device switch buttons. */
.tmfeatured-tabbar { position: sticky; top: -16px; z-index: 2; margin: -16px -24px 16px; padding: 12px 24px; border-bottom: 1px solid #ececec; background: #fff; }
.tmfeatured-tabs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px; padding: 3px; border-radius: 7px; background: #f2f2f2; }
.tmfeatured-tabs .tmfeatured-device { min-width: 0; }
.tmfeatured-tabbar + .tmfeatured-details { margin-top: 0; }
.tmfeatured-tab-count { color: #5f5f5f; font-variant-numeric: tabular-nums; }
/* The head row names the page in the frame on a desktop and on a phone. */
.tmfeatured-pages-head { align-items: baseline; padding-top: 8px; }
.tmfeatured-pages-viewing { overflow: hidden; min-width: 0; margin: 0; color: #4a4a4a; font-size: 13px; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
.tmfeatured-pages-viewing strong { color: #080808; font-weight: 600; }
.tmfeatured-pages-cue { display: none; margin: 8px 0 0; color: #4a4a4a; font-size: 13px; line-height: 1.4; }
.tmfeatured-pages { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 10px; margin: 0; padding: 0; list-style: none; }
.tmfeatured-pages-utility { position: sticky; bottom: 0; z-index: 1; margin: 10px -24px 0; padding: 12px 24px 12px; border-top: 1px solid #ececec; background: #fff; }
.tmfeatured-pages-utility-label { margin: 0 0 8px; color: #4a4a4a; font-size: 13px; font-weight: 400; line-height: 1.4; }
.tmfeatured-page { display: grid; width: 100%; gap: 6px; padding: 0; border: 0; color: #080808; background: transparent; font: inherit; text-align: left; cursor: pointer; }
.tmfeatured-page:focus-visible { outline: 2px solid #146ef5; outline-offset: 2px; }
.tmfeatured-page-thumb { display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: 4px; background: #f2f2f2; box-shadow: 0 0 0 1px #d8d8d8; object-fit: cover; object-position: top; }
.tmfeatured-page:hover .tmfeatured-page-thumb { box-shadow: 0 0 0 1px #b8b8b8; }
.tmfeatured-page[aria-current="page"] .tmfeatured-page-thumb { box-shadow: 0 0 0 2px #080808; }
.tmfeatured-page-name { overflow: hidden; color: #3b3b3b; font-size: 13px; font-weight: 600; line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
.tmfeatured-page[aria-current="page"] .tmfeatured-page-name { color: #080808; }
.tmfeatured-utility { display: flex; flex-wrap: wrap; gap: 8px; }
.tmfeatured-action[aria-current="page"] { border-color: #080808; }
.tmfeatured-creator-name { display: flex; min-width: 0; align-items: center; gap: 10px; }
.tmfeatured-creator-avatar { width: 32px; height: 32px; flex: 0 0 auto; border-radius: 4px; box-shadow: 0 0 0 1px #d8d8d8; object-fit: cover; }
.tmfeatured-detail-link { color: #080808; text-decoration: underline; text-underline-offset: 3px; }
.tmfeatured-picks { display: grid; margin: 0; padding: 0; border-top: 1px solid #ececec; list-style: none; }
/* The divider is on the list item, so the link can be 8 px wider than the content on each side. */
.tmfeatured-picks li { border-bottom: 1px solid #ececec; }
.tmfeatured-pick { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: start; gap: 12px; margin: 0 -8px; padding: 10px 8px; border-radius: 4px; color: #080808; text-decoration: none; }
/* The full row is one link: the grey of the view switch track on hover, the grey of the stage on press. */
.tmfeatured-pick:hover { background: #f2f2f2; }
.tmfeatured-pick:active { background: #e9e9e9; }
.tmfeatured-pick-body { display: block; min-width: 0; }
.tmfeatured-pick-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.tmfeatured-pick:hover .tmfeatured-pick-name { text-decoration-thickness: 2px; }
.tmfeatured-pick:focus-visible { outline: 2px solid #146ef5; outline-offset: 2px; }
.tmfeatured-pick-thumb { display: block; width: 96px; aspect-ratio: 16 / 10; border-radius: 4px; background: #f2f2f2; box-shadow: 0 0 0 1px #d8d8d8; object-fit: cover; object-position: top; }
.tmfeatured-pick-name { display: block; font-size: 13px; font-weight: 600; line-height: 1.4; text-decoration: underline; text-underline-offset: 3px; }
.tmfeatured-pick-note { display: block; margin-top: 2px; color: #4a4a4a; font-size: 13px; line-height: 1.4; }
.tmfeatured-pick-price { font-size: 13px; font-weight: 600; line-height: 1.4; white-space: nowrap; }
@media (min-width: 992px) and (max-width: 1139px) {
  .tmfeatured-pager-label:not([data-keep="true"]) { display: none; }
  .tmfeatured-pager .tmfeatured-button { min-width: 40px; }
}
@media (max-width: 1139px) {
  .tmfeatured-nav-hint { display: none; }
}
@media (max-width: 991px) {
  .tmfeatured-shell { padding-bottom: calc(64px + env(safe-area-inset-bottom)); }
  .tmfeatured-body { display: block; overflow: auto; }
  .tmfeatured-stage { height: max(360px, calc((100vh - 128px) * .64)); height: max(360px, calc((100dvh - 128px) * .64)); }
  .tmfeatured-side { overflow: visible; padding: 16px 16px 20px; border-top: 1px solid #dedede; border-left: 0; }
  .tmfeatured-tabbar { top: 0; margin: -16px -16px 16px; padding: 12px 16px; }
  .tmfeatured-pages { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
  .tmfeatured-pages-utility { position: static; margin: 16px 0 0; padding: 12px 0 0; }
  .tmfeatured-button,
  .tmfeatured-action,
  .tmfeatured-action[data-compact="true"] { min-height: 44px; }
  .tmfeatured-device { min-height: 40px; }
  .tmfeatured-side-end { display: none; }
  .tmfeatured-pager { position: fixed; right: 0; bottom: 0; left: 0; z-index: 3; display: grid; grid-template-columns: minmax(0, 160px) auto minmax(0, 160px); justify-content: center; gap: 8px; margin: 0; padding: 12px 16px calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid #dedede; border-left: 0; background: #fff; }
}
@media (max-width: 767px) {
  .tmfeatured-toolbar { gap: 10px; padding: 8px 16px; }
  .tmfeatured-devices { display: none; }
  .tmfeatured-stage { height: max(360px, calc((100vh - 128px) * .66)); height: max(360px, calc((100dvh - 128px) * .66)); padding: 12px 16px 0; }
  .tmfeatured-side { padding: 16px 16px 20px; }
  .tmfeatured-pager { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
  .tmfeatured-caption { min-height: 60px; }
  .tmfeatured-toolbar .tmfeatured-action[data-primary="true"] { min-width: 0; }
  /* On a phone the Pages view is one strip that fits above the bottom bar. */
  .tmfeatured-tabbar { margin-bottom: 12px; padding: 8px 16px; }
  .tmfeatured-pages-head { margin-bottom: 8px; padding-top: 0; }
  .tmfeatured-pages-wrap { position: relative; }
  .tmfeatured-pages-wrap::after { content: ""; position: absolute; top: 0; right: -16px; bottom: 0; width: 28px; background: linear-gradient(to right, rgba(255,255,255,0), #fff); pointer-events: none; }
  .tmfeatured-pages-scroller { display: flex; gap: 12px; margin: 0 -16px; padding: 2px 16px; overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-left: 16px; scrollbar-width: none; }
  .tmfeatured-pages-scroller::-webkit-scrollbar { display: none; }
  .tmfeatured-pages { display: flex; flex: 0 0 auto; gap: 10px; }
  .tmfeatured-pages li { flex: 0 0 132px; scroll-snap-align: start; }
  .tmfeatured-pages-utility { flex: 0 0 auto; margin: 0; padding: 0 16px 0 12px; border-top: 0; border-left: 1px solid #ececec; }
  .tmfeatured-utility { flex-wrap: nowrap; }
  .tmfeatured-pages-cue { display: block; margin-top: 6px; }
}
@media (prefers-reduced-motion: reduce) {
  .tmfeatured-loading-bar::after { width: 100%; animation: none; opacity: .5; }
}
`;

function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getClientRects().length > 0);
}

function uniqueTermNames(groups: Array<FeaturedTemplatePreviewTerm[] | undefined>): string[] {
  const names = groups.flatMap((group) => group ?? []).map((term) => term.name.trim()).filter(Boolean);
  return Array.from(new Set(names));
}

const DEVICE_LABELS: Record<FeaturedTemplatePreviewViewportMode, string> = {
  desktop: 'Desktop',
  tablet: 'Tablet',
  mobile: 'Mobile',
  fit: 'Your screen',
};

interface ResolvedPreviewPage {
  name: string;
  url: string;
  thumbnailUrl: string | null;
}

/** Keeps the pages that resolve to the preview site's own origin, once each. */
function resolvePreviewPages(
  previewUrl: string | null,
  pages: FeaturedTemplatePreviewPage[] | undefined,
): ResolvedPreviewPage[] {
  const seen = new Set<string>();
  const resolved: ResolvedPreviewPage[] = [];
  for (const page of pages ?? []) {
    const name = page.name?.trim();
    const url = safePreviewPageUrl(previewUrl, page.path);
    if (!name || !url || seen.has(url)) continue;
    seen.add(url);
    resolved.push({ name, url, thumbnailUrl: safeImageUrl(page.thumbnailUrl) });
  }
  return resolved;
}

function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Copies only safe values, so an unsafe link is left out and never rendered. */
function resolvePreviewCreator(creator: FeaturedTemplatePreviewCreator | null | undefined) {
  const name = creator?.name?.trim();
  if (!creator || !name) return null;
  const websiteHref = safeCreatorUrl(creator.websiteUrl);
  const supportHref = safeCreatorUrl(creator.supportUrl, { allowMailto: true });
  const templateCount =
    typeof creator.templateCount === 'number' && creator.templateCount > 0 ? creator.templateCount : null;
  const seen = new Set<string>();
  return {
    name,
    avatarUrl: safeImageUrl(creator.avatarUrl),
    profileUrl: safeMarketplaceUrl(creator.profileUrl),
    allTemplatesLabel: templateCount ? `All ${countLabel(templateCount, 'template')}` : 'All templates',
    positioning: creator.positioning?.trim() || null,
    // The label is the host of the link itself, so it cannot name another site.
    website: websiteHref
      ? { href: websiteHref, label: new URL(websiteHref).hostname.replace(/^www\./, '') }
      : null,
    support: supportHref
      ? { href: supportHref, email: supportHref.startsWith('mailto:'), text: creator.supportText?.trim() || null }
      : null,
    picks: (creator.picks ?? []).flatMap((pick) => {
      const pickName = pick.name?.trim();
      const url = safeMarketplaceUrl(pick.url);
      if (!pickName || !url || seen.has(url)) return [];
      seen.add(url);
      return [{
        name: pickName,
        url,
        thumbnailUrl: safeImageUrl(pick.thumbnailUrl),
        priceLabel: pick.priceLabel?.trim() || null,
        note: pick.note?.trim() || null,
      }];
    }),
  };
}

const NEW_TAB_MARK = <span className="tmfeatured-action-new-tab" aria-hidden="true">↗</span>;

export const FeaturedTemplatePreview: React.FC<FeaturedTemplatePreviewProps> = ({
  item,
  index,
  total,
  hasPrevious,
  hasNext,
  loadingNext = false,
  navigationError = null,
  onClose,
  onNavigate,
  onPrimaryAction,
  onOpenSite,
  pages,
  utilityPages,
  creator = null,
  initialSideView = 'details',
}) => {
  // The view of the side panel, and the page of the preview site in the frame
  // (null is the template's own preview address).
  const [sideView, setSideView] = useState<FeaturedTemplatePreviewSideView>(initialSideView);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const pagesTitleId = useId();
  const utilityTitleId = useId();
  const creatorTitleId = useId();
  const picksTitleId = useId();
  const supportTitleId = useId();
  const [chosenDevice, setDevice] = useState<FeaturedTemplatePreviewDevice | null>(null);
  const [mediumWindow, setMediumWindow] = useState(false);
  const [moreBelow, setMoreBelow] = useState(false);
  const [reviewOpenFor, setReviewOpenFor] = useState<string | null>(null);
  const [reviewIsLong, setReviewIsLong] = useState(false);
  const [compactWindow, setCompactWindow] = useState(false);
  const [stageSize, setStageSize] = useState<{ width: number; height: number } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [slowKey, setSlowKey] = useState<string | null>(null);
  const [frameItemId, setFrameItemId] = useState(item.id);
  const titleId = useId();
  const feedbackTitleId = useId();
  const detailsTitleId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const reviewRef = useRef<HTMLParagraphElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const lastFocusRef = useRef<HTMLElement | null>(null);
  const interactionRef = useRef({ hasPrevious, hasNext, onClose, onNavigate });
  interactionRef.current = { hasPrevious, hasNext, onClose, onNavigate };
  const previewUrl = safePreviewUrl(item.website_url);
  const detailUrl = safeMarketplaceUrl(item.url);
  const actionUrl = safeMarketplaceUrl(item.purchase_url) ?? safeMarketplaceUrl(item.url);
  const actionLabel = item.is_free || item.price === 0
    ? 'Use for free'
    : typeof item.price === 'number'
      ? marketplacePrimaryLabel(`$${item.price} USD`)
      : marketplacePrimaryLabel('');
  const reviewerFeedback = item.reviewer_pick_reason?.trim();
  const description = item.description_short?.trim();
  const templateType = item.template_type?.trim();
  const subcategories = uniqueTermNames([item.child_categories]);
  const styles = uniqueTermNames([item.styles]);
  const hasDetails = Boolean(description || templateType || subcategories.length || styles.length);
  const canGoNext = hasNext && !loadingNext;

  // A new frame element per template (and per retry): the browser replaces the
  // first navigation of a new frame, so browsing adds no history entries and
  // Back can never leave an earlier template under the current name.
  //
  // Load markers belong to one frame. A template change clears them during
  // render, before the new frame mounts, so a template that loaded or timed
  // out on an earlier visit starts again from the loading state.
  if (shouldResetFeaturedPreviewLoad(frameItemId, item.id)) {
    setFrameItemId(item.id);
    setAttempt(0);
    setLoadedKey(null);
    setSlowKey(null);
    setPageUrl(null);
    setSideView('details');
  }
  // The frame shows the chosen page of the same preview site.
  const sitePages = resolvePreviewPages(previewUrl, pages);
  const siteUtilityPages = sitePages.length ? resolvePreviewPages(previewUrl, utilityPages) : [];
  const allSitePages = [...sitePages, ...siteUtilityPages];
  const frameUrl = allSitePages.find((page) => page.url === pageUrl)?.url ?? previewUrl;
  const currentPage = allSitePages.find((page) => page.url === frameUrl) ?? null;
  const creatorView = resolvePreviewCreator(creator);
  const sideViews: Array<{ id: FeaturedTemplatePreviewSideView; label: string; count?: number }> = [
    { id: 'details', label: 'Details' },
    ...(sitePages.length ? [{ id: 'pages' as const, label: 'Pages', count: sitePages.length }] : []),
    ...(creatorView ? [{ id: 'creator' as const, label: 'Creator' }] : []),
  ];
  const activeView = sideViews.some((view) => view.id === sideView) ? sideView : 'details';
  const choosePage = (url: string) => {
    // A page change mounts a new frame. A new attempt gives that frame its own
    // key, so the load markers of an earlier visit to the page cannot apply.
    if (url !== frameUrl) setAttempt((current) => current + 1);
    setPageUrl(url);
    // Small windows: the page list is below the frame, so go back up to it.
    dialogRef.current?.querySelector('.tmfeatured-body')?.scrollTo({ top: 0 });
  };
  const frameKey = frameUrl && frameUrl !== previewUrl ? `${item.id}:${attempt}:${frameUrl}` : `${item.id}:${attempt}`;
  const previewLoaded = loadedKey === frameKey;
  const previewSlow = slowKey === frameKey && !previewLoaded;

  useEffect(() => {
    if (!previewUrl) return;
    const timer = setTimeout(() => setSlowKey(frameKey), FEATURED_PREVIEW_LOAD_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [frameKey, previewUrl]);

  useIsomorphicLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      setStageSize((current) =>
        current && current.width === width && current.height === height ? current : { width, height },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    // Under 768 px a wider virtual viewport is too small to read, so the
    // device switch is hidden and the template gets the window's own width.
    // From 768 to 991 px a 1280 px page would be shown near half size, so
    // Tablet is the starting mode there. The visitor's own choice always wins.
    const query = window.matchMedia('(max-width: 767px)');
    const mediumQuery = window.matchMedia('(max-width: 991px)');
    const update = () => {
      setCompactWindow(query.matches);
      setMediumWindow(mediumQuery.matches);
    };
    update();
    query.addEventListener('change', update);
    mediumQuery.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
      mediumQuery.removeEventListener('change', update);
    };
  }, []);

  // Shows that the panel has more text below when it scrolls.
  useIsomorphicLayoutEffect(() => {
    const side = sideRef.current;
    if (!side) return;
    const update = () => setMoreBelow(side.scrollHeight - side.scrollTop - side.clientHeight > 8);
    update();
    side.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(side);
    return () => {
      side.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [item.id, activeView]);

  // A review far longer than usual is shown in part, with the whole text one
  // press away, so the template details stay in view. The text is never cut
  // in the document: only its display is clamped.
  const reviewOpen = reviewOpenFor === item.id;
  useIsomorphicLayoutEffect(() => {
    const review = reviewRef.current;
    if (!review || reviewOpen) return;
    // More than half a line hidden: a full 12-line review must not count as cut.
    const update = () => setReviewIsLong(review.scrollHeight > review.clientHeight + 10);
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(review);
    return () => observer?.disconnect();
    // The review is in the document only in the Details view, so each return
    // to that view measures the new element.
  }, [item.id, reviewOpen, activeView]);

  const device: FeaturedTemplatePreviewDevice = chosenDevice ?? (mediumWindow ? 'tablet' : 'desktop');

  const viewportMode: FeaturedTemplatePreviewViewportMode = compactWindow ? 'fit' : device;
  const viewport = stageSize && stageSize.width > 0 && stageSize.height > 0
    ? resolveFeaturedPreviewViewport(viewportMode, stageSize.width, stageSize.height)
    : null;
  const scalePercent = viewport ? Math.round(viewport.scale * 100) : 100;
  const viewportName = viewportMode === 'fit' ? 'Your screen width' : `${DEVICE_LABELS[viewportMode]} view`;
  const viewportLabel = viewport
    ? `${viewportName}, ${viewport.width} px${viewportMode === 'fit' ? '' : ' wide'}${scalePercent < 100 ? `, shown at ${scalePercent}%` : ''}`
    : viewportName;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const opener = deepActiveElement(document);
    returnFocusRef.current = opener instanceof HTMLElement ? opener : null;
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;
    const restoreHost = applyHostInert(Array.from(document.body?.children ?? []), dialogRef.current);
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      const interaction = interactionRef.current;
      if (event.key === 'Escape') {
        event.preventDefault();
        interaction.onClose();
        return;
      }
      if (event.key === 'ArrowLeft' && interaction.hasPrevious) {
        event.preventDefault();
        interaction.onNavigate(-1);
        return;
      }
      if (event.key === 'ArrowRight' && interaction.hasNext) {
        event.preventDefault();
        interaction.onNavigate(1);
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusables = focusableElements(dialogRef.current);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target !== frameRef.current && dialogRef.current?.contains(target)) {
        lastFocusRef.current = target;
      }
    };

    // A pointer click in the cross-origin frame moves focus into it, and the
    // page then gets no key events. The click still lands in the template;
    // focus comes straight back, so Escape and the arrow keys keep working
    // and keyboard focus never stays in the frame.
    let refocusTimer: ReturnType<typeof setTimeout> | undefined;
    const onWindowBlur = () => {
      clearTimeout(refocusTimer);
      refocusTimer = setTimeout(() => {
        const frame = frameRef.current;
        const dialog = dialogRef.current;
        if (!frame || !dialog || document.activeElement !== frame) return;
        const last = lastFocusRef.current;
        const target = last && dialog.contains(last) && last.getClientRects().length > 0 ? last : dialog;
        target.focus({ preventScroll: true });
      }, 0);
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      clearTimeout(refocusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('blur', onWindowBlur);
      restoreHost();
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      returnFocusRef.current?.focus();
    };
  }, []);

  const openSiteLink = (compact: boolean) => previewUrl ? (
    <a
      className="tmfeatured-action tmfeatured-action-open-site"
      data-compact={compact ? 'true' : undefined}
      href={frameUrl ?? previewUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${item.name} live preview (opens in a new tab)`}
      onClick={onOpenSite}
    >
      Open live preview {NEW_TAB_MARK}
    </a>
  ) : null;

  const detailsLink = (compact: boolean) => detailUrl ? (
    <a
      className="tmfeatured-action tmfeatured-action-details"
      data-compact={compact ? 'true' : undefined}
      href={detailUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`View ${item.name} template details (opens in a new tab)`}
    >
      View details {NEW_TAB_MARK}
    </a>
  ) : null;

  const content = (
    <div className="tmfeatured-preview">
      <style dangerouslySetInnerHTML={{ __html: FEATURED_TEMPLATE_PREVIEW_STYLES }} />
      <section
        ref={dialogRef}
        className="tmfeatured-shell"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="tmfeatured-toolbar">
          <button ref={closeRef} type="button" className="tmfeatured-button tmfeatured-close" onClick={onClose}>
            Close
          </button>
          <nav className="tmfeatured-pager" aria-label="Featured template navigation">
            <button
              type="button"
              className="tmfeatured-button"
              aria-label="Previous featured template"
              aria-keyshortcuts="ArrowLeft"
              aria-disabled={!hasPrevious}
              onClick={() => { if (hasPrevious) onNavigate(-1); }}
            >
              <span aria-hidden="true">←</span>
              <span className="tmfeatured-pager-label">Previous</span>
            </button>
            <p className="tmfeatured-position">
              {index + 1} of {total}
              <span className="tmfeatured-sr"> featured templates</span>
            </p>
            <button
              type="button"
              className="tmfeatured-button"
              aria-label={navigationError ? 'Try loading the next featured template again' : 'Next featured template'}
              aria-keyshortcuts="ArrowRight"
              aria-disabled={!canGoNext}
              onClick={() => { if (canGoNext) onNavigate(1); }}
            >
              <span className="tmfeatured-pager-label" data-keep={loadingNext || navigationError ? 'true' : undefined}>
                {loadingNext ? 'Loading…' : navigationError ? 'Try again' : 'Next'}
              </span>
              <span aria-hidden="true">→</span>
            </button>
          </nav>
          <div className="tmfeatured-meta">
            <h1 id={titleId} className="tmfeatured-name">{item.name}</h1>
            {item.creator_name ? <p className="tmfeatured-byline">by {item.creator_name}</p> : null}
          </div>
          <div className="tmfeatured-devices" role="group" aria-label="Preview device">
            {(['desktop', 'tablet', 'mobile'] as const).map((option) => (
              <button
                key={option}
                type="button"
                className="tmfeatured-device"
                aria-pressed={device === option}
                onClick={() => setDevice(option)}
              >
                {DEVICE_LABELS[option]}
              </button>
            ))}
          </div>
          {actionUrl ? (
            <a
              className="tmfeatured-action"
              data-primary="true"
              href={actionUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${actionLabel} (opens in a new tab)`}
              onClick={onPrimaryAction}
            >
              {actionLabel}{NEW_TAB_MARK}
            </a>
          ) : null}
        </header>
        {navigationError ? (
          <p className="tmfeatured-nav-error" role="alert">{navigationError}</p>
        ) : null}

        <div className="tmfeatured-body">
          <div className="tmfeatured-stage" data-device={viewportMode}>
            <div ref={canvasRef} className="tmfeatured-canvas">
              <div
                className="tmfeatured-frame-wrap"
                aria-busy={previewUrl ? !previewLoaded : undefined}
                style={viewport ? {
                  width: Math.floor(viewport.width * viewport.scale),
                  height: Math.floor(viewport.height * viewport.scale),
                } : undefined}
              >
                {previewUrl ? (
                  <>
                    {previewSlow ? (
                      <div className="tmfeatured-unavailable" role="status">
                        <p className="tmfeatured-unavailable-title">This preview did not load in time</p>
                        <p className="tmfeatured-unavailable-text">Try again, or open the template in a new tab.</p>
                        <div className="tmfeatured-unavailable-actions">
                          <button type="button" className="tmfeatured-button" data-strong="true" onClick={() => setAttempt((current) => current + 1)}>
                            Try again
                          </button>
                          {openSiteLink(false)}
                        </div>
                      </div>
                    ) : !previewLoaded ? (
                      <div className="tmfeatured-loading">
                        <span className="tmfeatured-loading-bar" aria-hidden="true" />
                        <p>Loading live preview</p>
                      </div>
                    ) : null}
                    <iframe
                      key={frameKey}
                      ref={frameRef}
                      className="tmfeatured-frame"
                      data-preview-device={viewportMode}
                      src={frameUrl ?? previewUrl}
                      sandbox={PREVIEW_IFRAME_SANDBOX}
                      referrerPolicy="no-referrer"
                      tabIndex={-1}
                      title={`${item.name} live template preview`}
                      loading="eager"
                      onLoad={() => setLoadedKey(frameKey)}
                      style={{
                        opacity: previewLoaded ? 1 : 0,
                        ...(viewport ? {
                          width: viewport.width,
                          height: viewport.height,
                          transform: viewport.scale < 1 ? `scale(${viewport.scale})` : undefined,
                        } : null),
                      }}
                    />
                  </>
                ) : (
                  <div className="tmfeatured-unavailable">
                    <p className="tmfeatured-unavailable-title">Live preview unavailable</p>
                    {detailsLink(false)}
                  </div>
                )}
              </div>
            </div>
            <div
              className="tmfeatured-caption"
              style={viewport && viewportMode !== 'desktop' && viewportMode !== 'fit'
                ? { maxWidth: Math.floor(viewport.width * viewport.scale) }
                : undefined}
            >
              <p className="tmfeatured-viewport">{previewUrl ? viewportLabel : ''}</p>
              {viewportMode === 'desktop' ? <p className="tmfeatured-nav-hint">Use ← → keys to browse</p> : null}
              {previewSlow ? null : openSiteLink(true)}
            </div>
          </div>

          <aside ref={sideRef} className="tmfeatured-side" data-more={moreBelow ? 'true' : undefined}>
            {sideViews.length > 1 ? (
              <div className="tmfeatured-tabbar">
                <div className="tmfeatured-tabs" role="group" aria-label="Side panel view">
                  {sideViews.map((view) => (
                    <button
                      key={view.id}
                      type="button"
                      className="tmfeatured-device"
                      aria-pressed={activeView === view.id}
                      onClick={() => setSideView(view.id)}
                    >
                      {view.label}
                      {view.count ? <span className="tmfeatured-tab-count">{view.count}</span> : null}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {activeView === 'pages' ? (
              <section className="tmfeatured-details" aria-labelledby={pagesTitleId}>
                <div className="tmfeatured-details-head tmfeatured-pages-head">
                  <h2 id={pagesTitleId} className="tmfeatured-details-heading">{countLabel(sitePages.length, 'page')}</h2>
                  {currentPage ? (
                    <p className="tmfeatured-pages-viewing">Viewing <strong>{currentPage.name}</strong></p>
                  ) : null}
                </div>
                <div className="tmfeatured-pages-wrap">
                  {/* Desktop: a grid with the utility pages fixed at the panel's lower edge. Phone: one strip. */}
                  <div className="tmfeatured-pages-scroller">
                    <ul className="tmfeatured-pages">
                      {sitePages.map((page) => (
                        <li key={page.url}>
                          <button
                            type="button"
                            className="tmfeatured-page"
                            aria-current={page.url === frameUrl ? 'page' : undefined}
                            onClick={() => choosePage(page.url)}
                          >
                            {page.thumbnailUrl ? (
                              <img className="tmfeatured-page-thumb" src={page.thumbnailUrl} alt="" loading="lazy" />
                            ) : (
                              <span className="tmfeatured-page-thumb" aria-hidden="true" />
                            )}
                            <span className="tmfeatured-page-name">{page.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {siteUtilityPages.length ? (
                      <div className="tmfeatured-pages-utility">
                        <h3 id={utilityTitleId} className="tmfeatured-pages-utility-label">Utility pages</h3>
                        <div className="tmfeatured-utility" role="group" aria-labelledby={utilityTitleId}>
                          {siteUtilityPages.map((page) => (
                            <button
                              key={page.url}
                              type="button"
                              className="tmfeatured-action"
                              data-compact="true"
                              aria-current={page.url === frameUrl ? 'page' : undefined}
                              onClick={() => choosePage(page.url)}
                            >
                              {page.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
                {sitePages.length > 2 || siteUtilityPages.length ? (
                  <p className="tmfeatured-pages-cue">
                    Swipe to see all {countLabel(sitePages.length, 'page')}
                    {siteUtilityPages.length ? ` and ${countLabel(siteUtilityPages.length, 'utility page')}` : ''}.
                  </p>
                ) : null}
              </section>
            ) : null}
            {activeView === 'creator' && creatorView ? (
              <>
                <section className="tmfeatured-details" aria-labelledby={creatorTitleId}>
                  <div className="tmfeatured-details-head">
                    <div className="tmfeatured-creator-name">
                      {creatorView.avatarUrl ? (
                        <img className="tmfeatured-creator-avatar" src={creatorView.avatarUrl} alt="" />
                      ) : null}
                      <h2 id={creatorTitleId} className="tmfeatured-details-heading">{creatorView.name}</h2>
                    </div>
                    {creatorView.profileUrl ? (
                      <a
                        className="tmfeatured-action"
                        data-compact="true"
                        href={creatorView.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${creatorView.allTemplatesLabel} by ${creatorView.name} (opens in a new tab)`}
                      >
                        {creatorView.allTemplatesLabel} {NEW_TAB_MARK}
                      </a>
                    ) : null}
                  </div>
                  {creatorView.positioning ? (
                    <p className="tmfeatured-details-summary">{creatorView.positioning}</p>
                  ) : null}
                  {creatorView.website ? (
                    <dl className="tmfeatured-detail-list">
                      <div className="tmfeatured-detail-row">
                        <dt>Website</dt>
                        <dd>
                          <a
                            className="tmfeatured-detail-link"
                            href={creatorView.website.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${creatorView.website.label}, website of ${creatorView.name} (opens in a new tab)`}
                          >
                            {creatorView.website.label} {NEW_TAB_MARK}
                          </a>
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                </section>
                {creatorView.picks.length ? (
                  <section className="tmfeatured-details" aria-labelledby={picksTitleId}>
                    <div className="tmfeatured-details-head">
                      <h2 id={picksTitleId} className="tmfeatured-details-heading">Picked by the creator</h2>
                    </div>
                    <ul className="tmfeatured-picks">
                      {creatorView.picks.map((pick) => (
                        <li key={pick.url}>
                          <a
                            className="tmfeatured-pick"
                            href={pick.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${[pick.name, pick.priceLabel].filter(Boolean).join(', ')} (opens in a new tab)`}
                          >
                            {pick.thumbnailUrl ? (
                              <img className="tmfeatured-pick-thumb" src={pick.thumbnailUrl} alt="" loading="lazy" />
                            ) : (
                              <span className="tmfeatured-pick-thumb" aria-hidden="true" />
                            )}
                            <span className="tmfeatured-pick-body">
                              <span className="tmfeatured-pick-head">
                                <span className="tmfeatured-pick-name">{pick.name} {NEW_TAB_MARK}</span>
                                {pick.priceLabel ? <span className="tmfeatured-pick-price">{pick.priceLabel}</span> : null}
                              </span>
                              {pick.note ? <span className="tmfeatured-pick-note">{pick.note}</span> : null}
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {creatorView.support ? (
                  <section className="tmfeatured-details" aria-labelledby={supportTitleId}>
                    <div className="tmfeatured-details-head">
                      <h2 id={supportTitleId} className="tmfeatured-details-heading">Support</h2>
                      {creatorView.support.email ? (
                        <a className="tmfeatured-action" data-compact="true" href={creatorView.support.href}>
                          Email {creatorView.name}
                        </a>
                      ) : (
                        <a
                          className="tmfeatured-action"
                          data-compact="true"
                          href={creatorView.support.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Contact ${creatorView.name} (opens in a new tab)`}
                        >
                          Contact {creatorView.name} {NEW_TAB_MARK}
                        </a>
                      )}
                    </div>
                    {creatorView.support.text ? (
                      <p className="tmfeatured-details-summary">{creatorView.support.text}</p>
                    ) : null}
                  </section>
                ) : null}
              </>
            ) : null}
            {activeView === 'details' && reviewerFeedback ? (
              <section className="tmfeatured-feedback" aria-labelledby={feedbackTitleId}>
                <p className="tmfeatured-feedback-kicker">
                  <span className="tmfeatured-feedback-mark" aria-hidden="true">✓</span>
                  Human Marketplace review
                </p>
                <h2 id={feedbackTitleId} className="tmfeatured-feedback-label">Why this template stands out</h2>
                <p ref={reviewRef} className="tmfeatured-feedback-text" data-clamped={reviewOpen ? undefined : 'true'}>{reviewerFeedback}</p>
                {reviewIsLong || reviewOpen ? (
                  <button
                    type="button"
                    className="tmfeatured-feedback-more"
                    aria-expanded={reviewOpen}
                    onClick={() => setReviewOpenFor(reviewOpen ? null : item.id)}
                  >
                    {reviewOpen ? 'Show less' : 'Show the full review'}
                  </button>
                ) : null}
              </section>
            ) : null}
            {activeView === 'details' && (hasDetails || detailUrl) ? (
              <section className="tmfeatured-details" aria-labelledby={detailsTitleId}>
                <div className="tmfeatured-details-head">
                  <h2 id={detailsTitleId} className="tmfeatured-details-heading">Template details</h2>
                  {detailsLink(true)}
                </div>
                {description ? <p className="tmfeatured-details-summary">{description}</p> : null}
                {templateType || subcategories.length || styles.length ? (
                  <dl className="tmfeatured-detail-list">
                    {templateType ? (
                      <div className="tmfeatured-detail-row">
                        <dt>Type</dt>
                        <dd>{templateType}</dd>
                      </div>
                    ) : null}
                    {subcategories.length ? (
                      <div className="tmfeatured-detail-row">
                        <dt>Subcategories</dt>
                        <dd>{subcategories.map((name) => <span key={name} className="tmfeatured-detail-pill">{name}</span>)}</dd>
                      </div>
                    ) : null}
                    {styles.length ? (
                      <div className="tmfeatured-detail-row">
                        <dt>Styles</dt>
                        <dd>{styles.map((name) => <span key={name} className="tmfeatured-detail-pill">{name}</span>)}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}
              </section>
            ) : null}
            {/* In the Pages view the utility pages are the panel's lower edge. */}
            {activeView === 'pages' ? null : <div className="tmfeatured-side-end" aria-hidden="true" />}
          </aside>
        </div>
        <p className="tmfeatured-sr" aria-live="polite">
          {item.name}{item.creator_name ? ` by ${item.creator_name}` : ''}, {index + 1} of {total} featured templates
        </p>
      </section>
    </div>
  );

  return typeof document === 'undefined' ? content : createPortal(content, document.body);
};

export default FeaturedTemplatePreview;
