/**
 * Review-note checks: published-site findings that reviewers wrote in
 * creator-facing review notes again and again (177 notes, November 2026) and
 * that no check reported.
 *
 * Twelve of them block the submission gate (BLOCKING below). Eight have blocked
 * since the first release: each ran on 118 reviewed sites, and two reviewers
 * with no context judged every hit, with no wrong hit and no unsure hit. Three
 * more block since the team review of December 1, 2026, each
 * for a rule that the guidelines state and that reviewers sent back each week:
 * a link to "#" (layout-and-content-03), an asset type with no entry on the
 * Licenses page (required-pages-10), and an AI image source with no AI label
 * (images-and-assets-15).
 *
 * The others are warnings, because a published page cannot settle them (a
 * collection can be a helper, a source can hold stock and AI images) or
 * because the team does not block on them (a social icon that links to "#").
 *
 * The page data is read from the tree the reviewer standards already parsed,
 * so a page is parsed once.
 */

import type { ReviewNoteCheckId, ReviewNotePageData, ReviewerPageAudit, ValidationIssue } from '../types';
import { ancestors, attr, classes, isFooter, isNav, normalize, rawText, renderedDescendants, text, type MarkupNode } from '../utils/markup';

const CATEGORY = 'Content & Accessibility';
const LICENSES_PATH = '/licenses';
const CHANGELOG_PATH = '/changelog';
const INSTRUCTIONS_PATH = '/instructions';
/** Pages that show sample components, or that the platform serves with an error status by design. */
const SPECIMEN_PATHS = new Set(['/style-guide', '/styleguide', '/instructions', '/licenses', '/changelog', '/401', '/404']);
/** Internal targets that answer with an error status by design. */
const ERROR_STATUS_PATHS = new Set(['/401', '/404']);
/**
 * Pages whose "#" links are not judged: pages that show sample components, and the password page (/401). The /404 page is
 * judged: its "Back to home" button must link to the home page, and a buyer keeps it.
 */
const PLACEHOLDER_EXEMPT_PATHS = new Set([...SPECIMEN_PATHS].filter((path) => path !== '/404'));
/** A link that starts with "#" and holds an address: "#https://gumroad.com/l/x". The browser opens the same page. */
const HASH_ADDRESS = /^#\s*(?:https?:)?\/\//i;
/** Pages whose text this check does not read for self-promotion wording: they name tools, files and versions by design. */
const SELF_PROMOTION_EXEMPT_PATHS = new Set(['/licenses', '/changelog', '/instructions']);
/**
 * Internal targets that are not pages of the template, so a 404 from them is not a broken link:
 * files that only a hosted site serves (sitemap.xml, a collection's rss.xml), CDN paths, and
 * "/sample-result", the target of the sample results the platform shows on a Search results
 * page of a site with no search index.
 */
const NOT_A_PAGE_TARGET = /^\/cdn-cgi\/|\.[a-z0-9]{2,5}$|^\/sample-result$/i;
/** Webflow's own asset for the Background Video play/pause control. */
const PLATFORM_ASSET_PREFIX = '6022af993a6b2191db3ed10c';
/** A main collection holds 3 to 7 items (guideline cms-and-ecommerce-09). */
const COLLECTION_ITEM_LIMIT = 7;
const MAX_SAMPLES = 5;

/** Checks that block the submission gate. Every other check in this file is a warning. */
const BLOCKING = new Set<ReviewNoteCheckId>([
	'links-placeholder-href',
	'links-own-domain-absolute',
	'links-other-webflow-site',
	'links-internal-not-found',
	'changelog-future-date',
	'powered-by-webflow-target',
	'gsap-interactions-instructions-page',
	'licenses-asset-type-not-listed',
	'licenses-flaticon-attribution',
	'licenses-ai-not-identified',
	'form-labels-missing',
	'assets-other-project'
	// instructions-library-not-named and self-promotion-wording are warnings.
]);

/** Link classes and attributes that mark a control, not a link that should go somewhere. */
const CONTROL_CLASS = /^(?:w-lightbox|w-tab-link|w-dropdown-toggle|w-nav-button|w-slider-.+|w-pagination-.+|w-commerce-.+)$/;
const CONTROL_ATTRIBUTES = [
	'data-wf-target', 'data-w-id', 'data-w-tab', 'data-wf-cart-action', 'data-node-type', 'data-wf-bindings', 'data-wf-sku-bindings',
	'aria-controls', 'aria-expanded', 'aria-haspopup', 'aria-pressed'
];
const CONTROL_ROLES = new Set(['button', 'tab', 'switch', 'menuitem']);
/** A data attribute that is not Webflow's own is a hook for custom code ("data-modal-open"). */
const CUSTOM_DATA_ATTRIBUTE = /^data-(?!wf-|w-)/;
const ICON_CONTROL_CLASS = /(?:^|[-_])(?:arrow|chevron|caret)s?(?:[-_]|$)/i;
/** Collections that sort or label other content. They can hold more than the item limit. */
const HELPER_COLLECTION = /(?:^|-)(?:tags?|categor(?:y|ies)|authors?|topics?|types?|labels?)(?:-|$)/i;
const HIDDEN_CLASS = /^(?:w-condition-invisible|w-dyn-hide)$/;
const BACK_TO_TOP = /\b(?:to|at)\s+(?:the\s+)?top\b|^(?:top|up)$|^[↑⬆▲]+$/i;
/** The same link with an icon and no text names itself in its class: "back-to-top", "scroll-top-link", "to-top". */
const BACK_TO_TOP_CLASS = /(?:^|[-_])(?:(?:back|scroll|go|return|jump)[-_]?(?:to[-_]?)?(?:the[-_]?)?|to[-_]?)top(?:[-_]|$)/i;
/**
 * A link that a script or an interaction uses as a control often has no role or
 * ARIA attribute. Its class or its label names the action, so those are read too.
 */
const CONTROL_CLASS_WORD = /(?:^|[-_])(?:menu|hamburger|burger|close|toggle|modal|popup|accordion|tabs?|slider|carousel|swiper|prev|previous|next|play|pause|search|filter|switch|trigger|dismiss|cookie)(?:[-_]|$)/i;
const CONTROL_LABEL = /^(?:open|close|menu|toggle|submit|send|search|play|pause|next|prev(?:ious)?|share|copy|print|filter|apply|add to cart|remove|clear|dismiss|accept|decline|show (?:more|less|all)|load more|view more|see more)\b/i;
/**
 * One credit to the creator in the footer is allowed, and it can link to the creator's own site.
 * Creators word it in many ways: "Designed by Studio", "Template by Studio", "© 2026 Name by Studio",
 * "All rights reserved by Studio".
 */
const CREDIT_IN_LINK = /©|\(c\)|\bcopyright\b|\ball rights reserved\b|\b(?:design|develop|ma[dk]e|built|build|creat|craft|power|template|theme|site|website)\w*\b[^.]{0,30}\bby\b/i;
/** The words right before the link, which the link completes: "… by", "©", "Copyright 2026". */
const CREDIT_BEFORE_LINK = /(?:\bby|©|\(c\)|\bcopyright)\s*(?:\d{4}\s*)?[:\-–—]?\s*["'“‘«(\[]?\s*$/i;
/** Names of social networks and communities, read in classes, labels and file names. Names that are also common words ("medium", "line") are left out. */
const SOCIAL = /facebook|instagram|twitter|linkedin|youtube|tiktok|dribbble|behance|pinterest|github|whatsapp|telegram|threads|discord|reddit|snapchat|twitch|mastodon|bluesky|spotify|vimeo|soundcloud|tumblr|substack|messenger|wechat|social/i;
/** The network X has a one-letter name, so it counts only as a whole word of a label or a file name ("X", "x.svg"). A class such as "overflow-x-hidden" does not name it. */
const SOCIAL_X = /(?:^|[\s_-])x(?:$|[\s_.-])/i;
const BUTTON_CLASS = /(?:^|[-_])(?:button|btn|cta)(?:[-_]|$)/i;

/**
 * Known script libraries. `file` reads the address of a script or style file, `inline` reads inline code, `named` reads the
 * text of the Instructions page. GSAP and its plugins are not here: the checks `gsap-interactions-instructions-page` and
 * `gsap-instructions-page` already cover them.
 */
const LIBRARIES: Array<{ name: string; file: RegExp; inline: RegExp; named: RegExp }> = [
	{ name: 'Lenis', file: /(?:^|[/@._-])lenis(?:[/@._-]|$)/i, inline: /\bnew\s+Lenis\s*\(/, named: /\blenis\b/i },
	{ name: 'Swiper', file: /(?:^|[/@._-])swiper(?:[/@._-]|$)/i, inline: /\bnew\s+Swiper\s*\(/, named: /\bswiper\b/i },
	{ name: 'Splide', file: /(?:^|[/@._-])splide(?:[/@._-]|$)/i, inline: /\bnew\s+Splide\s*\(/, named: /\bsplide\b/i },
	{ name: 'Locomotive Scroll', file: /locomotive-scroll/i, inline: /\bnew\s+LocomotiveScroll\s*\(/, named: /\blocomotive\b/i },
	{ name: 'Flickity', file: /(?:^|[/@._-])flickity(?:[/@._-]|$)/i, inline: /\bnew\s+Flickity\s*\(/, named: /\bflickity\b/i },
	{ name: 'Three.js', file: /(?:^|[/@._-])three(?:\.module)?(?:\.min)?\.js(?:[?#]|$)|\/three@/i, inline: /\bnew\s+THREE\.\w+/, named: /\bthree\.?js\b/i },
	{ name: 'Barba.js', file: /(?:^|[/@._-])barba(?:[/@._-]|$)/i, inline: /\bbarba\.init\s*\(/i, named: /\bbarba\b/i },
	{ name: 'AOS', file: /(?:^|\/)aos(?:\.min)?\.(?:js|css)(?:[?#]|$)|\/aos@/i, inline: /\bAOS\.init\s*\(/, named: /\baos\b|\banimate on scroll\b/i },
	{ name: 'Lottie Web', file: /lottie-web|(?:^|\/)lottie(?:\.min)?\.js(?:[?#]|$)/i, inline: /\blottie\.loadAnimation\s*\(/, named: /\blottie\b/i }
];

/**
 * Self-promotion wording in the visible text: an offer to send or sell a Figma file, and sales wording. A link to a Figma file
 * is read in the same way (`FIGMA_FILE_LINK`). A match is a warning, because a reviewer reads the context.
 */
const SELF_PROMOTION_WORDING: RegExp[] = [
	// Offers of a Figma file: "buy the Figma file", "get the Figma kit", "send or sell the Figma file", "Figma file available by email", "Figma file for $49".
	/\b(?:buy|purchase|get|download|order|request|receive|grab|unlock|ask for)\b[^.!?\n]{0,40}\bfigma\b[^.!?\n]{0,30}\b(?:files?|kit|design files?|source files?)\b/i,
	/\b(?:send|sell|selling|sold|share)\b[^.!?\n]{0,50}\bfigma\b[^.!?\n]{0,30}\b(?:files?|kit|design)\b/i,
	/\bfigma\b[^.!?\n]{0,20}\b(?:files?|kit)\b[^.!?\n]{0,60}(?:\bfor sale\b|\b(?:on|upon) request\b|\b(?:by|via) (?:e-?mail|dm)\b|\bavailable (?:for|on|at|by|via|from)\b|[$€£]\s?\d)/i,
	// Sales wording: "Trusted by 2,000+ customers" and "Buy this template". A discount, a promo code and "happy clients" counters are
	// left out: pricing and shop templates show them as sample content (measured on 238 sites, December 8, 2026).
	/\btrusted by\s+(?:over\s+|more than\s+)?[\d,.]+\s*[km]?\+?\s*(?:happy\s+)?(?:customers|clients|users|teams|companies|businesses|brands|designers|buyers|creators)\b/i,
	/\b(?:buy|purchase|get)\s+(?:this|the|our)\s+(?:premium\s+)?(?:template|theme)\b/i
];
/** A link to a Figma file, prototype or community page. A link to Figma's legal pages is not a file. */
const FIGMA_FILE_LINK = /^\/(?:file|design|proto|community|make|board)(?:\/|$)/i;

const ASSET_URL = /cdn\.prod\.website-files\.com\/([0-9a-f]{24})\//gi;
const GSAP_SCRIPT = /(?:^|[/@._-])gsap(?:[/@._-][^?#]*)?\.js(?:[?#]|$)/i;
/** Where Webflow serves the GSAP of its own Interactions. A GSAP script from this path is native, not custom code (preflight guideline). */
const NATIVE_GSAP_SCRIPT = /^(?:https?:)?\/\/cdn\.prod\.website-files\.com\/gsap\//i;

/**
 * Libraries and tools whose whole output is AI-generated images. Only these can block: the name alone shows that the
 * template holds AI images. Names that are also fonts or common words are left out.
 */
const AI_IMAGE_SOURCE = /\blummi\b|\bmidjourney\b|\bdall[·\s-]?e\b|\bnano banana\b|\bstable diffusion\b|\bideogram\b|\bleonardo\.?ai\b/i;
/**
 * Sources that a reviewer must read, because the name does not show that the template holds AI images: a general tool
 * can be named for the copy, a video tool makes no images, Firefly is also a font name, and Magnific holds stock assets
 * and AI-generated images.
 */
const AI_OTHER_SOURCE = /\bchatgpt\b|\bgoogle gemini\b|\bfirefly\b|\bkling\b|\bseedance\b|\bmagnific\b/i;
const AI_SOURCE = new RegExp(`${AI_IMAGE_SOURCE.source}|${AI_OTHER_SOURCE.source}`, 'i');
/**
 * Any mention of AI in the page content. With one, the page can identify its AI images in words that AI_IDENTIFIED does
 * not know ("Lummi (AI)", "Lummi (ai)", "AI illustrations"), so the finding does not block. The word "AI" counts in
 * any capitalization when it stands alone. The end of an address does not count: "lummi.ai" names a site.
 */
const AI_MENTIONED = /(?<![\w./@])ai(?!\w|\.\w)|\ba\.i\.|\bartificial intelligence\b|\bgenerat(?:ed|ion|ive)\b/i;
const AI_IDENTIFIED = new RegExp(
	`\\bgenerat(?:ed|ion|ive)\\b|\\bartificial intelligence\\b|\\bai[\\s-](?:images?|imagery|art|artwork|visuals?|photos?|photography|created|made)\\b` +
		// "made by the author with <tool>" also says how the image was made.
		`|\\b(?:made|created|produced|rendered|illustrated)\\b[^.]{0,80}\\b(?:with|using|by|in|through)\\b[^.]{0,30}(?:${AI_SOURCE.source})`,
	'i'
);
const FLATICON = /\bflaticon\b/i;
/** Words that show the page deals with the Flaticon license: a paid plan, or a credit to the icon author. */
const FLATICON_COVERED = /\bpremium\b|\bpaid\b|\bsubscription\b|\battribut|\bcredit|\b(?:made|designed|created)\s+by\b/i;
/** Words that name a video on the Licenses page: the asset, its file type, or a host of videos. */
const VIDEO_WORDS = /\bvideos?\b|\bfootage\b|\bclips?\b|\bshowreel\b|\breels?\b|\bloops?\b|\bfilms?\b|\bmovies?\b|\bmotion\b|\bmp4\b|\bwebm\b|\bmov\b|\byoutube\b|\bvimeo\b/i;
/** A video host that an embed or a lightbox loads from. */
const VIDEO_HOST = /(?:^|[/.])(?:youtube(?:-nocookie)?\.com|youtu\.be|vimeo\.com)(?:[/:?#]|$)/i;
const LIGHTBOX_VIDEO = /"type"\s*:\s*"video"/i;
/** Words that name icons or logos on the Licenses page, and the icon libraries that creators name instead. */
const ICON_LOGO_WORDS = /\bicons?\b|\biconography\b|\blogos?\b|\blogomarks?\b|\bbrand marks?\b|\bpictograms?\b|\bglyphs?\b|\bsvgs?\b|\bflaticon\b|\bfont ?awesome\b|\bphosphor\b|\bfeather\b|\bheroicons?\b|\blucide\b|\bmaterial symbols\b|\bremix ?icon|\bboxicons?\b|\bbootstrap icons\b|\bunicons\b|\bsimple icons\b|\biconify\b|\bstreamline\b|\bnoun project\b|\bicons8\b|\blogoipsum\b/i;
/** An image that belongs to a row of logos: its class, its alt text, its file name or the class of the two elements around it says so. */
const LOGO_NAME = /logo|client|partner|brand|sponsor|trusted|featured[-_ ]?in|\bpress\b/i;
const MARQUEE_CLASS = /marquee|ticker/i;
const LOGO_STRIP_SIZE = 3;
/** A block of the Licenses page names an asset when it gives a source: a link, a "label: value" pair, a license or credit word. */
const ENTRY_SOURCE = /[:–—]|\bfrom\b|\blicen[cs]es?\b|\bsource|\bcredit|\bby\b|\bcourtesy\b|©|\(c\)|⟨link⟩/i;
/** The opening text that every Licenses page starts with. It names no asset. */
const LICENSES_INTRO = /graphical assets in this template/i;
const MAX_ENTRY_CHARS = 400;
const MAX_ENTRIES = 500;
const LOTTIE_WORDS = /\blottie|\banimat(?:ions?|ed)\b|\bmotion\b/i;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_NAME = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_PATTERNS: Array<{ pattern: RegExp; read: (m: RegExpExecArray) => [number, number, number] }> = [
	{ pattern: new RegExp(`\\b${MONTH_NAME}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'), read: (m) => [Number(m[3]), monthIndex(m[1]), Number(m[2])] },
	{ pattern: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_NAME}\\.?,?\\s+(\\d{4})\\b`, 'gi'), read: (m) => [Number(m[3]), monthIndex(m[2]), Number(m[1])] },
	{ pattern: /\b(\d{4})-(\d{2})-(\d{2})\b/g, read: (m) => [Number(m[1]), Number(m[2]) - 1, Number(m[3])] }
];

interface Check {
	/** Defaults to the category of the review-note checks. */
	category?: string;
	message: (count: number) => string;
	description: string;
	howToFix: string;
}

const CHECKS: Record<ReviewNoteCheckId, Check> = {
	'links-placeholder-href': {
		message: (n) => `Links go nowhere ("#") on ${n} page(s)`,
		description: 'A button, navigation link or footer link with the link "#", or with "#" in front of a web address ("#https://example.com"), does nothing for the buyer\'s visitors. All links and buttons must link somewhere (guideline layout-and-content-03). This check reads every page, including the 404 page. It does not read the Style Guide, Instructions, Licenses, Changelog and 401 pages.',
		howToFix: 'Give each link a page, a section or an external URL. A link that only opens a menu or a pop-up through an interaction or custom code is a control: add the custom attribute role="button" to it in the element settings, and this check does not count it.'
	},
	'links-placeholder-social': {
		message: (n) => `Social icons link to "#" on ${n} page(s)`,
		description: 'A social icon with the link "#" does not block a submission, because a template has no social accounts of its own. A real target is better for the buyer.',
		howToFix: 'Link each social icon to the home page of its network, for example https://www.instagram.com.'
	},
	'links-own-domain-absolute': {
		message: (n) => `Links use the full address of this template's own site on ${n} page(s)`,
		description: 'A link that holds the full webflow.io address of the template sends the buyer\'s visitors back to the template, not to the buyer\'s site.',
		howToFix: 'Select the page in the link settings instead of pasting its full URL.'
	},
	'links-other-webflow-site': {
		message: (n) => `Links open a different webflow.io site on ${n} page(s)`,
		description: 'A link to another webflow.io site is usually left over from another template or project.',
		howToFix: 'Point the link to a page of this template, or remove it.'
	},
	'links-internal-not-found': {
		message: (n) => `${n} internal link target(s) do not exist`,
		description: 'These links open the 404 page.',
		howToFix: 'Publish the missing page, or change the link to a page that exists.'
	},
	'cms-collection-over-item-limit': {
		message: (n) => `${n} CMS collection(s) show more than ${COLLECTION_ITEM_LIMIT} items`,
		description: `A main content collection ships with 3 to ${COLLECTION_ITEM_LIMIT} items (guideline cms-and-ecommerce-09). The count is the number of different items linked on the published site, so the collection holds at least this many.`,
		howToFix: `Reduce this collection to ${COLLECTION_ITEM_LIMIT} items or fewer. If it is a helper collection (for example tags, categories, authors or schedule entries), give its URL slug a name that says so, for example tags or categories. If you change the Collection URL after you publish your site, set 301 redirects from the old URLs to the new ones.`
	},
	'changelog-future-date': {
		message: () => 'The Changelog page shows a date in the future',
		description: 'A changelog records what was released, so its dates cannot be later than today.',
		howToFix: 'Correct the date on the Changelog page.'
	},
	'powered-by-webflow-target': {
		message: () => 'The "Powered by Webflow" link does not open the Webflow home page',
		description: 'The footer credit must link to https://webflow.com (guideline seo-03), not to a template, a profile or another page of webflow.com.',
		howToFix: 'Set the link to https://webflow.com.'
	},
	'gsap-interactions-instructions-page': {
		message: () => 'The site loads its own GSAP script, but there is no Instructions page at /instructions',
		description: 'A template that adds GSAP as custom code needs an Instructions page at exactly /instructions that tells the buyer how to edit or remove the animations. GSAP that Webflow Interactions load from cdn.prod.website-files.com/gsap/ does not need the page. A page in a folder, for example /info/instructions, does not count.',
		howToFix: 'Create a page at /instructions that lists the animated elements and how to change or remove each animation. If the page is in a folder, move it to the root slug /instructions.'
	},
	'licenses-asset-type-not-listed': {
		message: () => 'The Licenses page does not list an asset type that the template uses',
		description: 'Each type of asset in the template needs its source and license on the Licenses page. A video needs its own entry on the page that names the video and gives its source or license: a video file, a background video, a YouTube or Vimeo embed and a lightbox video all count. The word "video" in the introduction or in another entry does not.',
		howToFix: 'Add an entry for each listed asset type to the Licenses page, in the same block, list item or row as its name: the name of the asset type and its source or license link.'
	},
	'licenses-flaticon-attribution': {
		message: () => 'The Licenses page names Flaticon with no attribution and no Premium license',
		description: 'Free Flaticon icons require an attribution to the icon author. A Flaticon Premium license does not, and the page must then say that the license is Premium.',
		howToFix: 'Add the attribution for each free Flaticon icon, or state that the icons are used under a Flaticon Premium license.'
	},
	'licenses-ai-not-identified': {
		message: () => 'The Licenses page names an AI image source but does not say the images are AI-generated',
		description: 'AI-generated images must be identified as AI-generated on the Licenses page (guideline images-and-assets-15).',
		howToFix: 'State on the Licenses page which images are AI-generated and which tool or library made them.'
	},
	'licenses-ai-source-unclear': {
		message: () => 'The Licenses page names a source that can hold AI-generated images, and does not clearly say which images are AI-generated',
		description: 'The name of this source does not show if the template holds AI-generated images. AI-generated images must be identified as AI-generated on the Licenses page (guideline images-and-assets-15). A reviewer checks this.',
		howToFix: 'If any image is AI-generated, state on the Licenses page which images are AI-generated and which tool or library made them. If no image from this source is AI-generated, state that.'
	},
	'licenses-ai-images-not-identified': {
		message: () => 'The Licenses page names an AI image source and does not say which images are AI-generated',
		description: 'The name of this source shows that the template holds AI-generated images. A mention of AI elsewhere on the page does not say which images are AI-generated (guideline images-and-assets-15). This check does not block yet.',
		howToFix: 'On the Licenses page, say which images are AI-generated (for example "Hero and team images: AI-generated with Lummi") and link the terms of the tool.'
	},
	'licenses-icons-logos-not-listed': {
		message: () => 'The Licenses page has no entry for the icons or logos that the template uses',
		description: 'The template uses SVG icons or a row of logos. Icons and logos need their source and license on the Licenses page, or the page must say that you made them. This check does not block yet.',
		howToFix: 'Add an entry for the icons and an entry for the logos to the Licenses page. Give the source and the license link of each, or write that you drew them for this template. A placeholder logo set, for example Logoipsum, needs an entry with its link.'
	},
	'form-labels-missing': {
		category: 'Accessibility & WCAG',
		message: (n) => `Form inputs have no label on ${n} page(s)`,
		description: 'Form inputs without labels are inaccessible to screen reader users. A label counts when it is linked to the input (the label "for" value is the id of the input), when it wraps the input, or when the input has an aria-label or an aria-labelledby attribute. A placeholder is not a label.',
		howToFix: 'Add a <label> for each form input and set its "for" value to the id of the input, or give the input an aria-label. The label can be hidden visually.'
	},
	'assets-other-project': {
		message: (n) => `Images, videos, icons or Lottie files load from ${n} other Webflow project(s)`,
		description: 'An asset that is stored in another project is not part of this template: the buyer cannot manage it, and it disappears when the other project changes. This check reads images and videos, the favicon and the webclip (app icon) in the page head, and the file of each Lottie animation.',
		howToFix: 'Upload the asset to this project and select it again in the Designer. For the favicon and the webclip, upload your own files in Site settings > General. For a Lottie animation, upload the file to this project and select it again in the Lottie element settings.'
	},
	'instructions-library-not-named': {
		message: (n) => `${n} script library(ies) in use are not named on the Instructions page`,
		description: 'The site loads a known script library (for example Lenis smooth scroll). A buyer must find on the Instructions page what the library does, where its code is and how to change or remove it. This check reads the text of the page at /instructions and looks for the name of each library that the published pages load. Libraries that it looks for: Lenis, Swiper, Splide, Locomotive Scroll, Flickity, Three.js, Barba.js, AOS and Lottie Web.',
		howToFix: 'On the Instructions page, add a short section for each library in the list. Use the name of the library, and say what it does, where its code is (Site settings > Custom code, a page, or an HTML Embed) and how to change its settings or turn it off. If the site has no page at /instructions, create it.'
	},
	'self-promotion-wording': {
		message: (n) => `Text on ${n} page(s) offers a Figma file or uses sales wording`,
		description: 'A buyer publishes the template as their own site. An offer to send or sell a Figma file, a link to a Figma file, and sales wording ("Trusted by 2,000+ customers", "Buy this template") do not belong on a template page. This check reads the visible text and the links of every page except Licenses, Changelog and Instructions. A reviewer reads the context.',
		howToFix: 'Remove the offer, the Figma link or the sales wording from the page, or remove the page and the links to it.'
	}
};

/** Read one published page. `elements` is the rendered element list of the parsed page. */
export function auditReviewNotes(elements: MarkupNode[], root: MarkupNode, pageUrl: URL, path: string): ReviewNotePageData {
	const data: ReviewNotePageData = {
		isCmsItemPage: false,
		placeholderLinks: [],
		ownDomainLinks: [],
		otherWebflowSites: [],
		internalTargets: [],
		cmsItemPaths: [],
		footerWebflowLinks: [],
		assetPrefixes: {},
		loadsGsap: false,
		usesVideo: false,
		usesLottie: false,
		libraries: [],
		selfPromotion: [],
		unlabeledInputs: [],
		usesSvgIcons: false,
		hasLogoStrip: false
	};
	const internal = new Set<string>();
	const items = new Set<string>();
	const otherSites = new Set<string>();
	const specimenPage = SPECIMEN_PATHS.has(path);
	const placeholderExempt = PLACEHOLDER_EXEMPT_PATHS.has(path);
	const selfPromotionExempt = SELF_PROMOTION_EXEMPT_PATHS.has(path);
	const promotion: string[] = [];
	const libraries = new Set<string>();

	for (const el of elements) {
		if (el.name === 'html') {
			data.siteId = attr(el, 'data-wf-site').toLowerCase() || undefined;
			data.isCmsItemPage = attr(el, 'data-wf-collection') !== '';
		}
		if (el.name === 'script') {
			const src = attr(el, 'src').trim();
			if (GSAP_SCRIPT.test(src) && !NATIVE_GSAP_SCRIPT.test(src)) data.loadsGsap = true;
			// A library in a script file, or in inline code.
			const code = src ? '' : rawText(el);
			for (const library of LIBRARIES) if ((src && library.file.test(src)) || (code && library.inline.test(code))) libraries.add(library.name);
		}
		if (el.name === 'link' && /(?:^|\s)(?:stylesheet|modulepreload|preload)(?:\s|$)/i.test(attr(el, 'rel'))) {
			const sheet = attr(el, 'href').trim();
			for (const library of LIBRARIES) if (library.file.test(sheet)) libraries.add(library.name);
		}
		// A video file, a YouTube or Vimeo embed (iframe or Webflow video element) and a lightbox that opens a video all need a Licenses entry.
		if (el.name === 'video' || classes(el).includes('w-background-video') || classes(el).includes('w-video')) data.usesVideo = true;
		if (el.name === 'iframe' && VIDEO_HOST.test(`${attr(el, 'src')} ${attr(el, 'data-src')}`)) data.usesVideo = true;
		if (el.name === 'script' && classes(el).includes('w-json') && LIGHTBOX_VIDEO.test(rawText(el)) && ancestors(el).some((parent) => classes(parent).includes('w-lightbox'))) data.usesVideo = true;
		if (!specimenPage && (el.name === 'svg' || (el.name === 'img' && /\.svg$/i.test(fileName(attr(el, 'src')))))) data.usesSvgIcons = true;
		if (attr(el, 'data-animation-type') === 'lottie' || el.name === 'lottie-player' || el.name === 'dotlottie-player') data.usesLottie = true;
		collectAssetPrefixes(el, data);
		if (el.name !== 'a') continue;

		const href = attr(el, 'href').trim();
		if (href === '#' || HASH_ADDRESS.test(href)) {
			if (!placeholderExempt && !isControl(el)) data.placeholderLinks.push({ context: linkContext(el), label: linkLabel(el) });
			continue;
		}
		let target: URL;
		try {
			target = new URL(href, pageUrl);
		} catch {
			continue;
		}
		if (!/^https?:$/.test(target.protocol)) continue;
		const targetHost = target.hostname.toLowerCase();
		if (!selfPromotionExempt && /^(?:www\.)?figma\.com$/i.test(targetHost) && FIGMA_FILE_LINK.test(target.pathname)) promotion.push(`link to ${targetHost}${target.pathname.slice(0, 30)}`);
		if (targetHost === pageUrl.hostname.toLowerCase()) {
			const targetPath = target.pathname.replace(/\/+$/, '') || '/';
			if (/^(?:https?:)?\/\//i.test(href) && data.ownDomainLinks.length < MAX_SAMPLES) data.ownDomainLinks.push(href.slice(0, 120));
			// A path that starts with "//" resolves to another host when it is joined to the site again, so it is not a target of this site.
			const sitePath = !targetPath.startsWith('//');
			if (sitePath && !ERROR_STATUS_PATHS.has(targetPath) && !NOT_A_PAGE_TARGET.test(targetPath)) internal.add(targetPath);
			if (sitePath && targetPath.split('/').length === 3 && ancestors(el).some((parent) => classes(parent).includes('w-dyn-item'))) items.add(targetPath);
		} else if (/\.webflow\.io$/i.test(targetHost)) {
			// The Licenses and Instructions pages name sources and guides, and one of those can be a webflow.io site.
			if (!specimenPage && !isDesignCredit(el)) otherSites.add(targetHost);
		} else if (ancestors(el).some(isFooter)) {
			// The footer credit: a link to webflow.com, or a link that reads "Webflow" and opens another address.
			const label = normalize(text(el)).slice(0, 60);
			const isWebflow = /^(?:www\.)?webflow\.com$/i.test(targetHost);
			if (isWebflow || /\bwebflow\b/i.test(label)) {
				data.footerWebflowLinks.push({ text: label, target: isWebflow ? `webflow.com${target.pathname.replace(/\/+$/, '')}` : `${targetHost}${target.pathname.replace(/\/+$/, '')}` });
			}
		}
	}

	data.unlabeledInputs = findUnlabeledInputs(elements);
	if (!specimenPage) data.hasLogoStrip = hasLogoStrip(elements);
	data.internalTargets = [...internal];
	data.cmsItemPaths = [...items];
	data.otherWebflowSites = [...otherSites];
	data.libraries = [...libraries];
	if (!selfPromotionExempt) {
		const body = normalize(text(elements.find((el) => el.name === 'body') ?? root));
		for (const pattern of SELF_PROMOTION_WORDING) {
			const match = pattern.exec(body);
			if (match) promotion.push(`"${match[0].slice(0, 80)}"`);
		}
		data.selfPromotion = [...new Set(promotion)].slice(0, MAX_SAMPLES);
	}
	if (path === LICENSES_PATH || path === CHANGELOG_PATH || path === INSTRUCTIONS_PATH) {
		// The page's own content: a word in the navbar or the footer does not list an asset.
		data.pageText = normalize(text(elements.find((el) => el.name === 'body') ?? root, (el) => isNav(el) || isFooter(el)));
		if (path === LICENSES_PATH) data.licenseEntries = collectLicenseEntries(elements);
	}
	return data;
}

const NON_LABELABLE_INPUT_TYPES = new Set(['button', 'hidden', 'image', 'reset', 'submit']);

/**
 * Inputs of the page's forms that no label names. A label names an input when its "for" value is the input's id
 * (within the same form), when it wraps the input, or when the input has aria-label or aria-labelledby.
 */
function findUnlabeledInputs(elements: MarkupNode[]): ReviewNotePageData['unlabeledInputs'] {
	const unlabeled: ReviewNotePageData['unlabeledInputs'] = [];
	for (const form of elements.filter((el) => el.name === 'form')) {
		const inside = renderedDescendants(form);
		const labelTargets = new Set(inside.filter((el) => el.name === 'label').map((label) => attr(label, 'for')).filter(Boolean));
		for (const field of inside) {
			if (field.name !== 'input' && field.name !== 'textarea' && field.name !== 'select') continue;
			const type = (attr(field, 'type') || 'text').toLowerCase();
						if (field.name === 'input' && NON_LABELABLE_INPUT_TYPES.has(type)) continue;
			// The password page's own input is platform markup, as in the form name check.
			if (classes(field).includes('w-password-page') || classes(form).includes('w-password-page')) continue;
			if (/g-recaptcha-response/.test(`${attr(field, 'id')} ${attr(field, 'name')} ${attr(field, 'class')}`)) continue;
			const id = attr(field, 'id');
			const labelled =
				(id && labelTargets.has(id)) ||
				field.attribs?.['aria-label'] !== undefined ||
				field.attribs?.['aria-labelledby'] !== undefined ||
				// An explicit "for" overrides the wrapping: the wrapping label counts only when it has no "for" or the "for" is this input.
				ancestors(field).some((parent) => parent.name === 'label' && (attr(parent, 'for') === '' ? firstLabelable(parent) === field : attr(parent, 'for') === id));
			if (labelled) continue;
			unlabeled.push({
				tag: field.name,
				type,
				id: id || undefined,
				name: attr(field, 'data-name') || attr(field, 'name') || undefined,
				placeholder: attr(field, 'placeholder') || undefined
			});
		}
	}
	return unlabeled;
}

/** The control that a label without a "for" attribute labels: its first labelable descendant. */
function firstLabelable(label: MarkupNode): MarkupNode | undefined {
	return renderedDescendants(label).find((el) => el.name === 'textarea' || el.name === 'select' || el.name === 'button' || (el.name === 'input' && attr(el, 'type').toLowerCase() !== 'hidden'));
}

/** A row of 3 or more logo images (in the content, not the navbar or the footer), or a marquee that holds 3 or more images. */
function hasLogoStrip(elements: MarkupNode[]): boolean {
	const inContent = (el: MarkupNode) => !ancestors(el).some((parent) => isNav(parent) || isFooter(parent));
	const images = elements.filter((el) => el.name === 'img' && inContent(el));
	for (const el of elements) {
		if (MARQUEE_CLASS.test(attr(el, 'class')) && inContent(el) && renderedDescendants(el).filter((child) => child.name === 'img').length >= LOGO_STRIP_SIZE) return true;
	}
	const counts = new Map<MarkupNode, number>();
	for (const img of images) {
		const around = ancestors(img).slice(0, 2);
		const names = `${attr(img, 'class')} ${attr(img, 'alt')} ${fileName(attr(img, 'src'))} ${around.map((parent) => attr(parent, 'class')).join(' ')}`;
		if (!LOGO_NAME.test(names)) continue;
		for (const parent of around) counts.set(parent, (counts.get(parent) ?? 0) + 1);
	}
	return [...counts.values()].some((count) => count >= LOGO_STRIP_SIZE);
}

/**
 * The blocks of the Licenses page that can hold one asset entry: a text block, the list item or row around it
 * (up to two levels up), and a heading with the blocks that follow it up to the next heading. A link in a block
 * is written as a marker word, because the page text leaves out the address.
 */
function collectLicenseEntries(elements: MarkupNode[]): string[] {
	const skip = (el: MarkupNode) => isNav(el) || isFooter(el);
	const entries = new Set<string>();
	const read = (nodes: MarkupNode[]) => {
		const value = normalize(nodes.map((node) => text(node, skip)).join(' '));
		const hasLink = nodes.some((node) => node.name === 'a' || renderedDescendants(node).some((el) => el.name === 'a' && attr(el, 'href').trim() !== ''));
		return hasLink ? `${value} ⟨link⟩` : value;
	};
	for (const el of elements) {
		if (entries.size >= MAX_ENTRIES) break;
		if (ancestors(el).some(skip) || skip(el)) continue;
		const own = normalize((el.children ?? []).filter((child) => child.type === 'text').map((child) => child.data ?? '').join(' '));
		// A heading whose text is inside an inline element (<h2><strong>Videos</strong></h2>) has no text of its own, but it still opens a section.
		const isHeading = /^h[1-6]$/.test(el.name ?? '');
		if (!own && !isHeading) continue;
		let current: MarkupNode | null | undefined = el;
		for (let level = 0; own && level < 3 && current && current.name !== 'body' && current.name !== 'html'; level++, current = current.parent) {
			const value = read([current]);
			if (value.length <= MAX_ENTRY_CHARS && !LICENSES_INTRO.test(value)) entries.add(value);
		}
		if (isHeading && el.parent) {
			const siblings = (el.parent.children ?? []).filter((child) => child.name);
			const following: MarkupNode[] = [];
			for (const sibling of siblings.slice(siblings.indexOf(el) + 1)) {
				if (/^h[1-6]$/.test(sibling.name ?? '')) break;
				following.push(sibling);
			}
			const value = read([el, ...following]);
			if (value.length <= MAX_ENTRY_CHARS * 2 && !LICENSES_INTRO.test(value)) entries.add(value);
		}
	}
	return [...entries];
}

/** True when an entry of the Licenses page names the asset type and gives a source for it. */
function hasLicenseEntry(entries: string[] | undefined, words: RegExp): boolean {
	return (entries ?? []).some((entry) => words.test(entry) && ENTRY_SOURCE.test(entry));
}

/** Internal link targets of a run that no audited page covers. The caller asks the site for their status. */
export function uncheckedInternalTargets(audits: ReviewerPageAudit[], limit: number): string[] {
	const known = new Set(audits.map((audit) => audit.path));
	const targets = new Set<string>();
	for (const audit of audits) for (const path of audit.notes?.internalTargets ?? []) if (!known.has(path)) targets.add(path);
	return [...targets].sort().slice(0, limit);
}

/** The finding blocks only when the worker variable `CMS_ITEM_COUNT_BLOCK` is "on". With each other value, or no value, it is a warning. */
export function cmsItemCountBlockFromEnv(env: unknown): boolean {
	return (env as { CMS_ITEM_COUNT_BLOCK?: unknown } | null | undefined)?.CMS_ITEM_COUNT_BLOCK === 'on';
}

export interface ReviewNoteContext {
	/** Utility paths the site answered with HTTP 404 (known only on a full-site run). */
	missingPaths?: string[];
	/** Internal link targets the site answered with HTTP 404. */
	notFoundTargets?: string[];
	/** The worker variable `CMS_ITEM_COUNT_BLOCK` is "on": cms-collection-over-item-limit is an error. Only the worker sets it. */
	cmsItemCountBlock?: boolean;
	/** Day the run was made. A date later than the next day counts as a future date. */
	now?: Date;
}

/** One issue per check, listing every page that shows the finding. A check in BLOCKING is an error; the others are warnings. `cms-collection-over-item-limit` is an error only when `context.cmsItemCountBlock` is true. */
export function generateReviewNoteIssues(audits: ReviewerPageAudit[], context: ReviewNoteContext = {}): ValidationIssue[] {
	const pages = audits.filter((audit) => audit.notes).map((audit) => ({ ...audit, notes: audit.notes! }));
	if (pages.length === 0) return [];
	const byPath = new Map(pages.map((page) => [page.path, page]));
	const found = new Map<ReviewNoteCheckId, Array<{ url: string; detail: string }>>();
	const add = (id: ReviewNoteCheckId, url: string, detail: string) => found.set(id, [...(found.get(id) ?? []), { url, detail }]);
	const home = byPath.get('/');
	const siteUrl = (home ?? pages[0]).url;

	for (const page of pages) {
		const { notes } = page;
		// A social icon that links to "#" does not block: a template has no social accounts of its own.
		const social = notes.placeholderLinks.filter((link) => link.context === 'social');
		const others = notes.placeholderLinks.filter((link) => link.context !== 'social');
		if (others.length) add('links-placeholder-href', page.url, placeholderDetail(others));
		if (social.length) add('links-placeholder-social', page.url, placeholderDetail(social));
		if (notes.ownDomainLinks.length) add('links-own-domain-absolute', page.url, notes.ownDomainLinks.join(', '));
		if (notes.unlabeledInputs.length) add('form-labels-missing', page.url, unlabeledDetail(notes.unlabeledInputs));
		if (notes.otherWebflowSites.length) add('links-other-webflow-site', page.url, notes.otherWebflowSites.slice(0, MAX_SAMPLES).join(', '));
	}

	const notFound = new Set(context.notFoundTargets ?? []);
	for (const target of [...notFound].sort()) {
		const sources = pages.filter((page) => page.notes.internalTargets.includes(target)).map((page) => page.path);
		if (sources.length) add('links-internal-not-found', new URL(target, siteUrl).href, `linked from ${sources.slice(0, 3).join(', ')}${sources.length > 3 ? ` and ${sources.length - 3} more` : ''}`);
	}

	const collections = new Map<string, Set<string>>();
	for (const page of pages) {
		for (const item of page.notes.cmsItemPaths) {
			const collection = item.split('/')[1];
			collections.set(collection, (collections.get(collection) ?? new Set()).add(item));
		}
	}
	for (const [collection, items] of [...collections].sort()) {
		if (items.size > COLLECTION_ITEM_LIMIT && !HELPER_COLLECTION.test(collection)) add('cms-collection-over-item-limit', new URL(`/${collection}`, siteUrl).href, `at least ${items.size} items`);
	}

	const changelog = byPath.get(CHANGELOG_PATH);
	const futureDate = changelog?.notes.pageText ? firstFutureDate(changelog.notes.pageText, context.now ?? new Date()) : null;
	if (changelog && futureDate) add('changelog-future-date', changelog.url, futureDate);

	if (home) {
		// One footer link to the Webflow home page is the credit. A footer that names or links Webflow without it has the wrong target.
		const links = home.notes.footerWebflowLinks;
		if (links.length && !links.some((link) => link.target === 'webflow.com')) {
			const credit = links.find((link) => /webflow/i.test(link.text)) ?? links[0];
			add('powered-by-webflow-target', home.url, `the footer link opens ${credit.target}, not https://webflow.com`);
		}
	}

	if (context.missingPaths?.includes(INSTRUCTIONS_PATH) && !byPath.has(INSTRUCTIONS_PATH) && !pages.some((page) => page.usesCustomGsap)) {
		const loader = home?.notes.loadsGsap ? home : pages.find((page) => page.notes.loadsGsap);
		if (loader) add('gsap-interactions-instructions-page', loader.url, 'GSAP script from outside Webflow\'s own GSAP path found; /instructions was not found');
	}

	// An asset folder is this project's (the site id) or the CMS database's. The CMS folder shows in collection lists and
	// Rich Text, or only on CMS item pages (an image bound to the item). A folder that is neither is another project's.
	// The platform marks an item page on its html element, so a run that reads one item page alone knows what it reads.
	const siteId = home?.notes.siteId ?? pages.find((page) => page.notes.siteId)?.notes.siteId;
	if (siteId) {
		const itemPages = new Set(pages.flatMap((page) => page.notes.cmsItemPaths));
		const prefixes = new Map<string, { count: number; cms: boolean; offItemPages: boolean; page: string }>();
		for (const page of pages) {
			for (const [prefix, use] of Object.entries(page.notes.assetPrefixes)) {
				const entry = prefixes.get(prefix) ?? { count: 0, cms: false, offItemPages: false, page: page.url };
				prefixes.set(prefix, {
					count: entry.count + use.count,
					cms: entry.cms || use.inCollectionList,
					offItemPages: entry.offItemPages || !(page.notes.isCmsItemPage || itemPages.has(page.path)),
					page: entry.page
				});
			}
		}
		for (const [prefix, use] of [...prefixes].sort()) {
			if (prefix !== siteId && !use.cms && use.offItemPages) add('assets-other-project', use.page, `${use.count} asset reference(s) in cdn.prod.website-files.com/${prefix}/`);
		}
	}

	const instructions = byPath.get(INSTRUCTIONS_PATH);
	if (instructions || context.missingPaths?.includes(INSTRUCTIONS_PATH)) {
		const instructionsText = instructions?.notes.pageText ?? '';
		const loaded = new Map<string, string>();
		for (const page of pages) for (const name of page.notes.libraries ?? []) if (!loaded.has(name)) loaded.set(name, page.url);
		for (const library of LIBRARIES) {
			const url = loaded.get(library.name);
			if (url && !library.named.test(instructionsText)) add('instructions-library-not-named', url, `${library.name} is loaded; ${instructions ? 'the Instructions page does not name it' : 'there is no Instructions page at /instructions'}`);
		}
	}

	for (const page of pages) {
		if (page.notes.selfPromotion?.length) add('self-promotion-wording', page.url, page.notes.selfPromotion.slice(0, 3).join('; '));
	}

	const licenses = byPath.get(LICENSES_PATH);
	const licensesText = licenses?.notes.pageText;
	if (licenses && licensesText) {
		const missing = [
			...(pages.some((page) => page.notes.usesVideo) && !hasLicenseEntry(licenses.notes.licenseEntries, VIDEO_WORDS) ? ['video'] : []),
			...(pages.some((page) => page.notes.usesLottie) && !LOTTIE_WORDS.test(licensesText) ? ['Lottie animation'] : [])
		];
		if (missing.length) add('licenses-asset-type-not-listed', licenses.url, `used in the template, not named on the page: ${missing.join(', ')}`);
		if (pages.some((page) => page.notes.usesSvgIcons || page.notes.hasLogoStrip) && !hasLicenseEntry(licenses.notes.licenseEntries, ICON_LOGO_WORDS)) {
			const used = [
				...(pages.some((page) => page.notes.usesSvgIcons) ? ['SVG icons'] : []),
				...(pages.some((page) => page.notes.hasLogoStrip) ? ['a logo strip'] : [])
			];
			add('licenses-icons-logos-not-listed', licenses.url, `used in the template, with no icons or logos entry on the page: ${used.join(', ')}`);
		}
		if (FLATICON.test(licensesText) && !FLATICON_COVERED.test(licensesText)) add('licenses-flaticon-attribution', licenses.url, 'Flaticon is named; no attribution and no Premium license found');
		if (!AI_IDENTIFIED.test(licensesText)) {
			const imageSource = AI_IMAGE_SOURCE.exec(licensesText);
			const source = imageSource ?? AI_OTHER_SOURCE.exec(licensesText);
			// The error covers a page with no mention of AI. This warning covers the page that mentions AI (so the error is off) and still does not say which images.
			if (imageSource && AI_MENTIONED.test(licensesText)) add('licenses-ai-images-not-identified', licenses.url, `"${imageSource[0]}" is named; the page does not say which images are AI-generated`);
			if (imageSource && !AI_MENTIONED.test(licensesText)) add('licenses-ai-not-identified', licenses.url, `"${imageSource[0]}" is named; the page does not say which images are AI-generated`);
			else if (source) add('licenses-ai-source-unclear', licenses.url, `"${source[0]}" is named; the page does not clearly say which images are AI-generated`);
		}
	}

	return (Object.keys(CHECKS) as ReviewNoteCheckId[]).flatMap((id) => {
		const failing = found.get(id);
		if (!failing?.length) return [];
		const check = CHECKS[id];
		return [
			{
				id,
				category: check.category ?? CATEGORY,
				severity: BLOCKING.has(id) || (id === 'cms-collection-over-item-limit' && context.cmsItemCountBlock === true) ? ('error' as const) : ('warning' as const),
				message: check.message(failing.length),
				description: check.description,
				howToFix: check.howToFix,
				details: {
					pages: failing,
					// Shadow data: with the variable off, mark the finding that the variable would make an error.
					...(id === 'cms-collection-over-item-limit' && context.cmsItemCountBlock !== true
						? { wouldBlock: true, collections: [...new Set(failing.map((entry) => new URL(entry.url).pathname.split('/')[1]))].sort() }
						: {})
				}
			}
		];
	});
}

function isControl(link: MarkupNode): boolean {
	if (classes(link).some((name) => CONTROL_CLASS.test(name))) return true;
	if (CONTROL_ATTRIBUTES.some((name) => link.attribs?.[name] !== undefined)) return true;
	if (CONTROL_ROLES.has(attr(link, 'role').toLowerCase()) || attr(link, 'type').toLowerCase() === 'button') return true;
	if (attr(link, 'aria-hidden') === 'true') return true;
	if ([link, ...ancestors(link)].some((el) => classes(el).some((name) => HIDDEN_CLASS.test(name)))) return true;
	if (Object.keys(link.attribs ?? {}).some((name) => CUSTOM_DATA_ATTRIBUTE.test(name))) return true;
	const label = linkLabel(link);
	if (CONTROL_LABEL.test(label) || CONTROL_LABEL.test(attr(link, 'aria-label').trim())) return true;
	// An icon with no text names its action in its alt text or in the title of an inline SVG ("Play", "Close", "Back to top").
	if (!normalize(text(link))) {
		const iconNames = renderedDescendants(link).map((el) => (el.name === 'title' ? rawText(el) : attr(el, 'alt')).trim());
		if (iconNames.some((name) => CONTROL_LABEL.test(name) || BACK_TO_TOP.test(name))) return true;
	}
	const ownClasses = classes(link).filter((name) => !name.startsWith('w-'));
	if (ownClasses.some((name) => CONTROL_CLASS_WORD.test(name))) return true;
	// An arrow with no text is the control of a slider or a carousel. An arrow next to text is a link with an icon.
	if (!normalize(text(link)) && !attr(link, 'aria-label').trim() && ownClasses.some((name) => ICON_CONTROL_CLASS.test(name))) return true;
	// "#" is a valid target for a link that returns to the top of the page.
	return BACK_TO_TOP.test(label) || ownClasses.some((name) => BACK_TO_TOP_CLASS.test(name));
}

function isDesignCredit(link: MarkupNode): boolean {
	if (!ancestors(link).some(isFooter)) return false;
	// The credit is the link itself or the phrase the link completes. A navigation link next to a copyright line is not a credit.
	return CREDIT_IN_LINK.test(normalize(text(link))) || CREDIT_BEFORE_LINK.test(textBefore(link));
}

/** The text that comes right before a node in its parent. A node that starts its parent takes the text before the parent. */
function textBefore(node: MarkupNode): string {
	let current = node;
	for (let level = 0; level < 3 && current.parent; level++) {
		const siblings = current.parent.children ?? [];
		const before = normalize(siblings.slice(0, siblings.indexOf(current)).map((sibling) => text(sibling)).join(''));
		if (before) return before.slice(-60);
		current = current.parent;
	}
	return '';
}

function linkLabel(link: MarkupNode): string {
	return (normalize(text(link)) || attr(link, 'aria-label').trim() || classes(link).filter((name) => !name.startsWith('w-'))[0] || 'link').slice(0, 40);
}

function linkContext(link: MarkupNode): ReviewNotePageData['placeholderLinks'][number]['context'] {
	const parents = ancestors(link);
	// A social icon often shows its network only in the icon inside the link: the class, the alt text or the file name of the image.
	const elements = [link, ...parents.slice(0, 1), ...renderedDescendants(link)];
	const classNames = elements.map((el) => attr(el, 'class')).join(' ');
	const labels = [...elements.map(iconLabel), normalize(text(link))].join(' ');
	if (SOCIAL.test(`${classNames} ${labels}`) || SOCIAL_X.test(labels)) return 'social';
	if (parents.some(isNav)) return 'navigation';
	if (parents.some(isFooter)) return 'footer';
	if (classes(link).some((name) => name === 'w-button' || BUTTON_CLASS.test(name))) return 'button';
	return 'other';
}

/**
 * The words an element gives an icon: its label attributes, the file name of an image, the <title> of an inline SVG,
 * and the symbol an SVG <use> points to. The page text leaves SVG content out, so the title is read here.
 */
function iconLabel(el: MarkupNode): string {
	const title = el.name === 'title' ? rawText(el) : '';
	const symbol = el.name === 'use' ? `${attr(el, 'href')} ${attr(el, 'xlink:href')}` : '';
	return `${attr(el, 'aria-label')} ${attr(el, 'alt')} ${attr(el, 'title')} ${fileName(attr(el, 'src'))} ${title} ${symbol}`;
}

/** The file name of an asset address, without the folder and the query. */
function fileName(src: string): string {
	return src.split(/[?#]/)[0].split('/').pop() ?? '';
}

function unlabeledDetail(inputs: ReviewNotePageData['unlabeledInputs']): string {
	const samples = inputs.slice(0, MAX_SAMPLES).map((input) => {
		const name = input.placeholder ?? input.name ?? input.id;
		return `${input.tag === 'input' ? `${input.type} input` : input.tag}${name ? ` "${name}"` : ''}`;
	});
	return `${inputs.length} input(s) without a label: ${samples.join(', ')}${inputs.length > MAX_SAMPLES ? ` and ${inputs.length - MAX_SAMPLES} more` : ''}`;
}

function placeholderDetail(links: ReviewNotePageData['placeholderLinks']): string {
	const counts = new Map<string, number>();
	for (const link of links) counts.set(link.context, (counts.get(link.context) ?? 0) + 1);
	const groups = [...counts].map(([context, count]) => `${count} ${context === 'other' ? 'other link(s)' : `${context} link(s)`}`).join(', ');
	const samples = [...new Set(links.map((link) => `"${link.label}"`))].slice(0, 3).join(', ');
	return `${groups}: ${samples}`;
}

function collectAssetPrefixes(el: MarkupNode, data: ReviewNotePageData): void {
	let sources: string;
	if (el.name === 'img' || el.name === 'source' || el.name === 'video') sources = `${attr(el, 'src')} ${attr(el, 'srcset')} ${attr(el, 'poster')}`;
	// The favicon and the webclip: <link rel="icon">, <link rel="shortcut icon">, <link rel="apple-touch-icon">.
	else if (el.name === 'link' && attr(el, 'rel').toLowerCase().split(/\s+/).some((token) => token === 'icon' || token.startsWith('apple-touch-icon'))) sources = `${attr(el, 'href')} ${attr(el, 'imagesrcset')}`;
	// A Webflow Lottie element keeps the file in data-src; the player elements keep it in src.
	else if (attr(el, 'data-animation-type') === 'lottie' || el.name === 'lottie-player' || el.name === 'dotlottie-player') sources = `${attr(el, 'data-src')} ${attr(el, 'src')}`;
	else return;
	const inCollectionList = ancestors(el).some((parent) => classes(parent).some((name) => name === 'w-dyn-item' || name === 'w-richtext'));
	for (const match of sources.matchAll(ASSET_URL)) {
		const prefix = match[1].toLowerCase();
		if (prefix === PLATFORM_ASSET_PREFIX) continue;
		const entry = (data.assetPrefixes[prefix] ??= { count: 0, inCollectionList: false });
		entry.count++;
		entry.inCollectionList ||= inCollectionList;
	}
}

function monthIndex(name: string): number {
	return MONTHS.findIndex((month) => month.startsWith(name.toLowerCase().replace(/^sept$/, 'sep')));
}

/** The first date on the page that is later than the day after `now`, as written on the page. */
function firstFutureDate(pageText: string, now: Date): string | null {
	const limit = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 23, 59, 59);
	for (const { pattern, read } of DATE_PATTERNS) {
		for (const match of pageText.matchAll(pattern)) {
			const [year, month, day] = read(match as RegExpExecArray);
			if (month < 0 || month > 11 || day < 1 || day > 31 || year < 2000 || year > 2100) continue;
			if (Date.UTC(year, month, day) > limit) return `"${match[0]}"`;
		}
	}
	return null;
}
