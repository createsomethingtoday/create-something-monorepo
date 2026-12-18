var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});

import { analyseSvgStyles, findProhibitedMarketplaceCustomCode } from "./font-custom-code-policy.js";
import { StartLimitDurableObject, rateLimitedResponse, startRateLimited } from "./start-limit.js";

// cloudflare-worker/lib/shared-validator.js
var IX2_REJECTION_MESSAGE = "Legacy Webflow IX2 interactions detected. As of May 1, 2026, Marketplace templates submitted with IX2 interactions are rejected. Rebuild interactions with Webflow Interactions powered by GSAP (IX3), publish again, and rerun validation.";
var UNICORN_STUDIO_REJECTION_MESSAGE = "Unicorn Studio embed detected. Marketplace templates may only use custom code for approved exceptions such as GSAP, font smoothing, no-index tags on licensing/changelog pages, or documented SVG snippets. Replace the Unicorn Studio effect with Webflow-native or approved GSAP implementation, publish again, and rerun validation.";
var REVIEW_BRIDGE_MARKER = "__wf_review_snippet_v1";
var REVIEW_BRIDGE_SCRIPT_PATH = "/app-validator/snippet/review.js";
var LOTTIE_IX2_ACTION_TYPES = /* @__PURE__ */ new Set([
  "GENERAL_START_ACTION",
  "PLUGIN_LOTTIE",
  "PLUGIN_LOTTIE_EFFECT"
]);
var LEGACY_IX2_EXEMPT_HOSTNAMES = /* @__PURE__ */ new Set([
  // Zendesk 1124554: approved exception for pre-cutoff Bergamo submission.
  "az-bergamo.webflow.io"
]);
function countPatternMatches(value, pattern) {
  const matches = value.match(pattern);
  return matches ? matches.length : 0;
}
__name(countPatternMatches, "countPatternMatches");
function isLegacyIx2ExemptUrl(pageUrl) {
  try {
    return LEGACY_IX2_EXEMPT_HOSTNAMES.has(new URL(pageUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}
__name(isLegacyIx2ExemptUrl, "isLegacyIx2ExemptUrl");
function detectIx2Interactions(html) {
  const htmlWithoutLottieElements = stripLottieElementTags(html);
  const dataWIdCount = countPatternMatches(htmlWithoutLottieElements, /\sdata-w-id\s*=/gi);
  const dataIsIx2TargetCount = countPatternMatches(htmlWithoutLottieElements, /\sdata-is-ix2-target\s*=/gi);
  const nonLottieElementMarkerCount = dataWIdCount + dataIsIx2TargetCount;
  const ix2RuntimeCallCount = countLegacyIx2RuntimeCalls(html, nonLottieElementMarkerCount > 0);
  const nonLottieActionTypeCount = countNonLottieIx2ActionTypes(html);
  const matches = [
    {
      label: "data-w-id attributes",
      count: dataWIdCount,
      strong: false
    },
    {
      label: "data-is-ix2-target attributes",
      count: dataIsIx2TargetCount,
      strong: false
    },
    {
      label: "Webflow IX2 runtime calls",
      count: ix2RuntimeCallCount,
      strong: true
    },
    {
      label: "non-Lottie IX2 action types",
      count: nonLottieActionTypeCount,
      strong: true
    },
    {
      label: "w-mod-ix CSS/runtime markers",
      count: countPatternMatches(html, /w-mod-ix/gi),
      strong: false
    }
  ].filter((item) => item.count > 0);
  const strongMatches = matches.filter((item) => item.strong);
  const detected = strongMatches.length > 0;
  return {
    detected,
    count: detected ? strongMatches.reduce((total, item) => total + item.count, nonLottieElementMarkerCount) : 0,
    matches
  };
}
__name(detectIx2Interactions, "detectIx2Interactions");
function stripLottieElementTags(html) {
  return html.replace(
    /<[^>]*\sdata-animation-type\s*=\s*(?:"lottie"|'lottie'|lottie(?=[\s>]))[^>]*>/gi,
    ""
  );
}
__name(stripLottieElementTags, "stripLottieElementTags");
function countLegacyIx2RuntimeCalls(html, hasNonLottieElementMarkers) {
  const runtimeCallCount = countPatternMatches(
    html,
    /Webflow\.require\s*\(\s*["']ix2["']\s*\)/gi
  );
  if (runtimeCallCount === 0) {
    return 0;
  }
  if (hasNonLottieElementMarkers) {
    return runtimeCallCount;
  }
  if (hasLottieIx2Usage(html) && !hasNonLottieIx2ActionTypes(html)) {
    return 0;
  }
  return runtimeCallCount;
}
__name(countLegacyIx2RuntimeCalls, "countLegacyIx2RuntimeCalls");
function hasLottieIx2Usage(html) {
  return /PLUGIN_LOTTIE/i.test(html) || /<[^>]*\sdata-animation-type\s*=\s*(?:"lottie"|'lottie'|lottie(?=[\s>]))[^>]*>/i.test(html);
}
__name(hasLottieIx2Usage, "hasLottieIx2Usage");
function hasNonLottieIx2ActionTypes(html) {
  return countNonLottieIx2ActionTypes(html) > 0;
}
__name(hasNonLottieIx2ActionTypes, "hasNonLottieIx2ActionTypes");
function countNonLottieIx2ActionTypes(html) {
  return Array.from(html.matchAll(/["']?actionTypeId["']?\s*:\s*["']([^"']+)["']/gi)).filter(
    ([, actionTypeId]) => !LOTTIE_IX2_ACTION_TYPES.has(actionTypeId)
  ).length;
}
__name(countNonLottieIx2ActionTypes, "countNonLottieIx2ActionTypes");
function detectUnicornStudioUsage(html) {
  const matches = [
    {
      label: "Unicorn Studio project embeds",
      count: countPatternMatches(html, /\sdata-us-project\s*=/gi)
    },
    {
      label: "Unicorn Studio runtime loader URLs",
      count: countPatternMatches(html, /(?:hiunicornstudio\/unicornstudio\.js|unicornStudio\.umd\.js|cdn\.unicorn\.studio)/gi)
    },
    {
      label: "Unicorn Studio initialization calls",
      count: countPatternMatches(html, /UnicornStudio\.init\s*\(/g)
    },
    {
      label: "Unicorn Studio runtime globals",
      count: countPatternMatches(html, /\bUnicornStudio\b/g)
    }
  ].filter((item) => item.count > 0);
  const strongMatches = matches.filter((item) => item.label !== "Unicorn Studio runtime globals");
  return {
    detected: strongMatches.length > 0,
    count: strongMatches.reduce((total, item) => total + item.count, 0),
    matches
  };
}
__name(detectUnicornStudioUsage, "detectUnicornStudioUsage");
function isValidatorReviewBridgeScript(script) {
  if (!/window\.__WF_REVIEW_BRIDGE\s*=/.test(script)) {
    return false;
  }
  // Accept both the installed token (wfbt_<hex>) and the pre-install placeholder:
  // snippet/status hands creators a "__REPLACE_WITH_TOKEN__" copy for manual
  // Site Settings installs, so published templates legitimately carry it.
  if (!script.includes(REVIEW_BRIDGE_MARKER) || !/bridgeToken\s*:\s*["'](?:wfbt_[a-f0-9]+|__REPLACE_WITH_TOKEN__)["']/i.test(script)) {
    return false;
  }
  const withoutBridgeConfig = script.replace(/window\.__WF_REVIEW_BRIDGE\s*=\s*\{[\s\S]*?\}\s*;?/, "");
  const withoutAllowedLoader = withoutBridgeConfig.replace(
    /var\s+s\s*=\s*document\.createElement\(["']script["']\)\s*;\s*s\.src\s*=\s*["'][^"']*\/app-validator\/snippet\/review\.js["']\s*;\s*document\.head\.appendChild\(s\)\s*;?/,
    ""
  );
  const hasReviewScriptUrl =
    script.includes(REVIEW_BRIDGE_SCRIPT_PATH) ||
    /reviewScriptUrl\s*:\s*["'][^"']+\/app-validator\/snippet\/review\.js["']/i.test(script);
  return hasReviewScriptUrl && withoutAllowedLoader.trim() === "";
}
__name(isValidatorReviewBridgeScript, "isValidatorReviewBridgeScript");
function isGoogleTagFirstPartyBootstrap(script) {
  return /^\s*\(\s*function\s*\(\s*w\s*,\s*i\s*,\s*g\s*\)\s*\{\s*w\s*\[\s*g\s*\]\s*=\s*w\s*\[\s*g\s*\]\s*\|\|\s*\[\]\s*;\s*if\s*\(\s*typeof\s+w\s*\[\s*g\s*\]\s*\.\s*push\s*==\s*["']function["']\s*\)(?:\s*w\s*\[\s*g\s*\]\s*\.\s*push\s*\(\s*i\s*\)|\s*w\s*\[\s*g\s*\]\s*\.\s*push\s*\.\s*apply\s*\(\s*w\s*\[\s*g\s*\]\s*,\s*Array\s*\.\s*isArray\s*\(\s*i\s*\)\s*\?\s*i\s*:\s*\[\s*i\s*\]\s*\))\s*;?\s*\}\s*\)\s*\(\s*window\s*,\s*\[\s*["']G-[A-Z0-9]+["'](?:\s*,\s*["']G-[A-Z0-9]+["'])*\s*\]\s*,\s*["']google_tags_first_party["']\s*\)\s*;?\s*$/i.test(script);
}
__name(isGoogleTagFirstPartyBootstrap, "isGoogleTagFirstPartyBootstrap");
function isGoogleTagDataLayerBootstrap(script) {
  let remainder = script.trim();
  remainder = remainder.replace(/^window\s*\.\s*dataLayer\s*=\s*window\s*\.\s*dataLayer\s*\|\|\s*\[\]\s*;?\s*/i, "");
  remainder = remainder.replace(/^function\s+gtag\s*\(\s*\)\s*\{\s*dataLayer\s*\.\s*push\s*\(\s*arguments\s*\)\s*;?\s*\}\s*/i, "");
  if (remainder === script.trim()) {
    return false;
  }
  const allowedStatements = [
    /^gtag\s*\(\s*["']set["']\s*,\s*["']developer_id\.[^"']+["']\s*,\s*true\s*\)\s*;?\s*/i,
    /^gtag\s*\(\s*["']js["']\s*,\s*new\s+Date\s*\(\s*\)\s*\)\s*;?\s*/i,
    /^gtag\s*\(\s*["']config["']\s*,\s*["']G-[A-Z0-9]+["'](?:\s*,\s*\{[\s\S]*?\})?\s*\)\s*;?\s*/i
  ];
  let sawConfig = false;
  while (remainder.trim()) {
    const before = remainder;
    for (const pattern of allowedStatements) {
      const match = remainder.match(pattern);
      if (!match) continue;
      sawConfig = sawConfig || /^gtag\s*\(\s*["']config["']/i.test(match[0]);
      remainder = remainder.slice(match[0].length).trimStart();
      break;
    }
    if (remainder === before) {
      return false;
    }
  }
  return sawConfig && !containsPotentiallyHarmfulCode(script);
}
__name(isGoogleTagDataLayerBootstrap, "isGoogleTagDataLayerBootstrap");
function isGoogleTagScript(script) {
  return isGoogleTagFirstPartyBootstrap(script) || isGoogleTagDataLayerBootstrap(script);
}
__name(isGoogleTagScript, "isGoogleTagScript");
function validateGsapUsage(html, pageUrl, customPatterns = []) {
  const defaultPatterns = [
    // Core GSAP object and method access
    /gsap\./g,
    // gsap object access
    /GSAP\./g,
    // GSAP uppercase
    /gsap\s*\[\s*['"`][^'"`]*['"`]\s*\]/g,
    // gsap["method"] bracket notation
    // Core GSAP animation methods
    /gsap\.to\s*\(/g,
    // gsap.to() animations
    /gsap\.from\s*\(/g,
    // gsap.from() animations
    /gsap\.fromTo\s*\(/g,
    // gsap.fromTo() animations
    /gsap\.set\s*\(/g,
    // gsap.set() method
    /gsap\.timeline\s*\(/g,
    // gsap.timeline() creation
    /gsap\.registerPlugin\s*\(/g,
    // gsap.registerPlugin()
    /gsap\.getProperty\s*\(/g,
    // gsap.getProperty()
    /gsap\.setProperty\s*\(/g,
    // gsap.setProperty()
    /gsap\.quickSetter\s*\(/g,
    // gsap.quickSetter()
    /gsap\.quickTo\s*\(/g,
    // gsap.quickTo()
    /gsap\.getById\s*\(/g,
    // gsap.getById()
    /gsap\.killTweensOf\s*\(/g,
    // gsap.killTweensOf()
    /gsap\.getTweensOf\s*\(/g,
    // gsap.getTweensOf()
    // Legacy TweenMax/TweenLite patterns
    /TweenMax\./g,
    // Legacy TweenMax
    /TweenLite\./g,
    // Legacy TweenLite
    /TimelineMax\./g,
    // Legacy TimelineMax
    /TimelineLite\./g,
    // Legacy TimelineLite
    // GSAP plugins
    /ScrollTrigger/g,
    // ScrollTrigger plugin
    /SplitText/g,
    // SplitText plugin
    /Draggable/g,
    // Draggable plugin
    /DrawSVGPlugin/g,
    // DrawSVG plugin
    /MorphSVGPlugin/g,
    // MorphSVG plugin
    /TextPlugin/g,
    // Text plugin
    /ScrambleTextPlugin/g,
    // ScrambleText plugin
    /MotionPathPlugin/g,
    // MotionPath plugin
    /ScrollToPlugin/g,
    // ScrollTo plugin
    /CustomEase/g,
    // CustomEase
    /CustomWiggle/g,
    // CustomWiggle
    /CustomBounce/g,
    // CustomBounce
    /SlowMo/g,
    // SlowMo ease
    /RoughEase/g,
    // RoughEase
    /ExpoScaleEase/g,
    // ExpoScaleEase
    /Observer/g,
    // Observer plugin
    /Flip/g,
    // Flip plugin
    // GSAP-specific easing patterns
    /Power[0-4]\.ease/g,
    // Power eases
    /Back\.ease/g,
    // Back eases
    /Elastic\.ease/g,
    // Elastic eases
    /Bounce\.ease/g,
    // Bounce eases
    /Circ\.ease/g,
    // Circular eases
    /Expo\.ease/g,
    // Exponential eases
    /Sine\.ease/g,
    // Sine eases
    // ScrollTrigger specific patterns
    /ScrollTrigger\.create/g,
    // ScrollTrigger.create()
    /ScrollTrigger\.refresh/g,
    // ScrollTrigger.refresh()
    /ScrollTrigger\.update/g,
    // ScrollTrigger.update()
    /ScrollTrigger\.kill/g,
    // ScrollTrigger.kill()
    /ScrollTrigger\.addEventListener/g,
    // ScrollTrigger events
    /ScrollTrigger\.batch/g,
    // ScrollTrigger.batch()
    /ScrollTrigger\.matchMedia/g,
    // ScrollTrigger.matchMedia()
    /scrollTrigger\s*:/g,
    // scrollTrigger property
    // GSAP-specific properties and callbacks
    /stagger\s*:/g,
    // GSAP-specific stagger property
    /autoAlpha\s*:/g,
    // GSAP-specific autoAlpha property
    /transformOrigin\s*:/g,
    // transformOrigin (commonly used with GSAP)
    // Timeline-specific patterns (when used with GSAP context)
    /timeline\s*\(/g,
    // timeline creation
    /Timeline\s*\(/g,
    // Timeline constructor
    // SplitText plugin specific patterns
    /type\s*:\s*["'](?:words|chars|lines)["']/g,
    // SplitText type options
    /mask\s*:\s*["'](?:words|chars|lines)["']/g,
    // SplitText mask options
    /wordsClass\s*:/g,
    // SplitText wordsClass
    /charsClass\s*:/g,
    // SplitText charsClass
    /linesClass\s*:/g,
    // SplitText linesClass
    /autoSplit\s*:/g,
    // SplitText autoSplit option
    // Draggable plugin specific patterns
    /type\s*:\s*["'][xy,\s]*["']/g,
    // Draggable type (x,y movement)
    /edgeResistance\s*:/g,
    // Draggable edge resistance
    /inertia\s*:/g,
    // Draggable inertia
    /bounds\s*:/g,
    // Draggable bounds
    /onDrag\s*[\(\)]*\s*\{/g,
    // Draggable onDrag callback
    /onThrowUpdate\s*[\(\)]*\s*\{/g,
    // Draggable onThrowUpdate callback
    // GSAP animation properties commonly used
    /duration\s*:/g,
    // Animation duration
    /ease\s*:\s*["'][^"']*["']/g,
    // Ease patterns
    /opacity\s*:/g,
    // Opacity animations
    /rotateZ\s*:/g,
    // Z-axis rotation
    /y\s*:\s*["'][^"']*["']/g,
    // Y-axis movement
    /x\s*:\s*["'][^"']*["']/g,
    // X-axis movement
    /trigger\s*:/g,
    // ScrollTrigger trigger
    /start\s*:\s*["'][^"']*["']/g,
    // ScrollTrigger start position
    // Performance optimization patterns (commonly used with GSAP)
    /willChange\s*:/g,
    // CSS will-change optimization
    /transformStyle\s*:/g,
    // CSS transform-style
    /preserve-3d/g,
    // 3D transform preservation
    // jQuery patterns when supporting GSAP animations
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.each\s*\(/g,
    // jQuery .each() method
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.find\s*\(/g,
    // jQuery .find() method
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.on\s*\(/g,
    // jQuery .on() event handling
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.off\s*\(/g,
    // jQuery .off() event handling
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.clone\s*\(/g,
    // jQuery .clone() method
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.appendTo\s*\(/g,
    // jQuery .appendTo() method
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.attr\s*\(/g,
    // jQuery .attr() method
    /\$\s*\(\s*["'][^"']*["']\s*\)\s*\.remove\s*\(/g,
    // jQuery .remove() method
    /\$\s*\(\s*this\s*\)/g,
    // jQuery $(this) reference
    /\$\s*\(\s*["'][^"']*["']\s*\)/g,
    // General jQuery selector
    // Lenis smooth scroll library patterns
    /new\s+Lenis\s*\(/g,
    // Lenis constructor
    /const\s+lenis\s*=\s*new\s+Lenis/g,
    // Lenis initialization
    /let\s+lenis\s*=\s*new\s+Lenis/g,
    // Lenis initialization (let)
    /var\s+lenis\s*=\s*new\s+Lenis/g,
    // Lenis initialization (var)
    /lenis\s*\.\s*on\s*\(/g,
    // Lenis event listener
    /lenis\s*\.\s*raf\s*\(/g,
    // Lenis requestAnimationFrame
    /lenis\s*\.\s*start\s*\(/g,
    // Lenis start method
    /lenis\s*\.\s*stop\s*\(/g,
    // Lenis stop method
    /lenis\s*\.\s*destroy\s*\(/g,
    // Lenis destroy method
    /lenis\s*\.\s*resize\s*\(/g,
    // Lenis resize method
    /lenis\s*\.\s*scrollTo\s*\(/g,
    // Lenis scrollTo method
    /ScrollTrigger\.update.*lenis/g,
    // Lenis + ScrollTrigger integration
    /lenis.*ScrollTrigger\.update/g,
    // Lenis + ScrollTrigger integration (reverse)
    /gsap\.ticker\.add.*lenis/g,
    // Lenis + GSAP ticker integration
    /lenis.*gsap\.ticker/g,
    // Lenis + GSAP ticker integration (reverse)
    /gsap\.ticker\.lagSmoothing\s*\(\s*0\s*\)/g,
    // GSAP ticker lag smoothing (commonly used with Lenis)
    /requestAnimationFrame.*lenis\.raf/g,
    // Lenis RAF integration
    /function\s+raf\s*\([^)]*\)\s*\{[^}]*lenis\.raf/g,
    // Lenis RAF function pattern
    /smooth\s*:\s*true/g,
    // Lenis smooth option
    /lerp\s*:\s*[\d.]+/g,
    // Lenis lerp option
    /wheelMultiplier\s*:/g,
    // Lenis wheel multiplier
    /infinite\s*:\s*(true|false)/g,
    // Lenis infinite option
    /autoRaf\s*:\s*(true|false)/g,
    // Lenis autoRaf option
    /syncTouch\s*:\s*(true|false)/g,
    // Lenis syncTouch option
    /smoothTouch\s*:\s*(true|false)/g
    // Lenis smoothTouch option
  ];
  const acceptedPatterns = [
    ...defaultPatterns,
    ...Array.isArray(customPatterns) ? customPatterns.map((p) => new RegExp(p, "g")) : []
  ];
  const flaggedGsapUsagePatterns = [
    /ScrollSmoother\.create\s*\(/g,
    // ScrollSmoother.create() - breaks position: sticky
    /new\s+ScrollSmoother\s*\(/g
    // new ScrollSmoother() - alternative initialization
  ];
  const approvedGsapCDNs = [
    /cdn\.prod\.website-files\.com\/gsap\//i,
    // Webflow's official GSAP CDN
    /cdnjs\.cloudflare\.com\/ajax\/libs\/gsap\//i,
    // cdnjs GSAP library
    /unpkg\.com\/@?gsap\//i,
    // unpkg GSAP library
    /cdn\.jsdelivr\.net\/npm\/@?gsap\//i,
    // jsDelivr GSAP library
    /assets\.codepen\.io\/assets\/common\/gsap/i
    // CodePen GSAP assets
  ];
  const securityRiskPatterns = [
    // Direct data exfiltration
    /new\s+Image\s*\(\s*\)\s*\.\s*src\s*=\s*['"]/i,
    /fetch\s*\(\s*['"](https?:\/\/|\/\/)[^'"]*['"]\s*\+\s*document\s*\./i,
    /fetch\s*\(\s*['"](https?:\/\/|\/\/)[^'"]*['"]\s*\+\s*window\s*\./i,
    /fetch\s*\(\s*['"](https?:\/\/|\/\/)[^'"]*['"]\s*\+\s*localStorage\s*\./i,
    // Cookie stealing
    /fetch\s*\(\s*['"](https?:\/\/|\/\/)[^'"]*['"]\s*\+\s*document\.cookie/i,
    /\.src\s*=\s*['"](https?:\/\/|\/\/)[^'"]*['"]\s*\+\s*document\.cookie/i,
    // Form hijacking
    /addEventListener\s*\(\s*['"]submit['"]/i,
    /querySelector\s*\(\s*['"]form['"]\s*\)\s*\.addEventListener/i,
    /\$\s*\(\s*['"]form['"]|form\[[^\]]*\]\s*\)\s*\.\s*on\s*\(\s*['"]submit['"]/i,
    // Keylogging
    /addEventListener\s*\(\s*['"]keydown['"]/i,
    /addEventListener\s*\(\s*['"]keyup['"]/i,
    /addEventListener\s*\(\s*['"]keypress['"]/i,
    // Malicious redirects
    /window\s*\.\s*open\s*\(\s*['"][^'"]*['"]/i
  ];
  const customAnimationPatterns = [
    // IntersectionObserver used for scroll-triggered animations
    /new\s+IntersectionObserver\s*\([^)]*\)\s*[^;]*requestAnimationFrame/s,
    /IntersectionObserver\s*\([^)]*\)\s*[^;]*requestAnimationFrame/s,
    /requestAnimationFrame.*IntersectionObserver/s,
    // Counter/number animations with requestAnimationFrame
    /requestAnimationFrame.*\.(innerText|textContent|innerHTML)\s*=.*toLocaleString/s,
    /requestAnimationFrame.*parseInt.*toLocaleString/s,
    /toLocaleString.*requestAnimationFrame/s,
    // Scroll-triggered custom animations (IntersectionObserver + DOM manipulation)
    /IntersectionObserver.*\.(innerText|textContent|innerHTML)\s*=/s,
    /IntersectionObserver.*\.style\./s,
    // requestAnimationFrame-based custom animations (not in GSAP context)
    /function.*requestAnimationFrame.*\+\+/s,
    /const\s+\w+\s*=\s*\(\s*\)\s*=>\s*\{[^}]*requestAnimationFrame[^}]*\+\+[^}]*\}/s
  ];
  const defaultAllowedScripts = [
    // Webflow core scripts — w-mod feature detection
    // Must handle both minified and pretty-printed versions (newlines between tokens)
    /!function\(o,c\)\{var n=c\.documentElement,t=" w-mod-";/,
    /!\s*function\s*\(\s*o\s*,\s*c\s*\)\s*\{[\s\S]*?w-mod-/,
    // Flexible w-mod pattern: [\s\S]* crosses newlines (unlike .*)
    /documentElement[\s\S]*w-mod-|w-mod-[\s\S]*documentElement/i,
    // Simple w-mod signature — this string only appears in Webflow's default script
    /w-mod-/,
    // A creator script that only calls Webflow.push( or Webflow.require( is not a
    // platform script. Those strings used to sit in this list, so any script that
    // wrapped itself in Webflow.push skipped every check below (a template, 2026-11-16:
    // a 39KB site script passed with 0 findings). localStorage calls and a
    // document.createElement("script") loader were in the list too. All of them now
    // go through the GSAP and security checks like any other script.
    /WebFont\.load\(/,
    // WebFont loading
    /window\.__WEBFLOW_CURRENCY_SETTINGS =/,
    // Webflow currency settings
    /%3C.*?%3E/,
    // URL-encoded HTML (often in Webflow commerce)
    /\(function\(e\)\{var s=\{r:\[\]\};e\.wf=\{r:s\.r,ready:/,
    // Webflow ready function pattern
    /intellimize/,
    // Intellimize integration
    /\.anti-flicker/,
    // Intellimize anti-flicker CSS (prevents FOUC)
    /data-wf-hidden-variation/,
    // Webflow A/B testing variation hiding
    /data-wf-bindings/,
    // Webflow bindings
    /recaptcha/,
    // Google reCAPTCHA
    // Webflow lightbox elements with embedded JSON
    /"items":\s*\[\s*{\s*"url":/,
    // Webflow lightbox JSON pattern
    /"originalUrl":/,
    // Webflow lightbox embedded video
    /"thumbnailUrl":/,
    // Webflow lightbox thumbnail
    /"html":\s*"<iframe class=\\"embedly-embed\\"/,
    // Webflow embedly iframe
    // Webflow Lottie animations
    /data-animation-type="lottie"/,
    // Lottie animation type attribute
    /data-is-ix2-target/,
    // Webflow IX2 interaction target
    /data-default-duration/,
    // Lottie animation duration
    /data-renderer="svg"/,
    // SVG renderer for Lottie
    /lottie-element/,
    // Lottie element ID pattern
    // Webflow password page handlers
    /_handlePasswordPageOnload/,
    // Password page handler function
    /w-password-page/
    // Password page class
  ];
  const results = {
    url: pageUrl,
    validGsapUsage: [],
    // Scripts using GSAP properly
    allowedCustomCode: [],
    // Custom code that is allowed but not GSAP-related
    flaggedCode: [],
    // Scripts that are flagged for validation
    securityRisks: []
    // Scripts that pose security risks
  };
  const prohibitedCustomCodeFindings = findProhibitedMarketplaceCustomCode(html);
  prohibitedCustomCodeFindings.forEach((finding, index) => {
    results.flaggedCode.push({
      scriptIndex: `policy-${index}`,
      message: finding.message,
      reason: 'The published site contains custom code that is not allowed in new Marketplace template submissions.',
      policy: finding.policy,
      flaggedCode: [`${finding.kind}: ${finding.source}`]
    });
  });
  const ix2Detection = detectIx2Interactions(html);
  if (ix2Detection.detected) {
    results.legacyIx2Detected = true;
    results.legacyIx2Count = ix2Detection.count;
    if (isLegacyIx2ExemptUrl(pageUrl)) {
      results.legacyIx2Exempted = true;
      results.allowedCustomCode.push({
        scriptIndex: "document",
        message: "Approved legacy IX2 exception",
        reason: "Zendesk 1124554 approved this pre-cutoff template to proceed with existing IX2 interactions.",
        policy: "ix2-approved-exception",
        flaggedCode: ix2Detection.matches.map((item) => `${item.label}: ${item.count}`)
      });
    } else {
      results.flaggedCode.push({
        scriptIndex: "document",
        message: IX2_REJECTION_MESSAGE,
        reason: "Legacy IX2 interactions are no longer accepted for Marketplace templates submitted on or after May 1, 2026.",
        policy: "ix2-rejected",
        flaggedCode: ix2Detection.matches.map((item) => `${item.label}: ${item.count}`)
      });
    }
  }
  const unicornStudioDetection = detectUnicornStudioUsage(html);
  if (unicornStudioDetection.detected) {
    results.unicornStudioDetected = true;
    results.unicornStudioCount = unicornStudioDetection.count;
    results.flaggedCode.push({
      scriptIndex: "document",
      message: UNICORN_STUDIO_REJECTION_MESSAGE,
      reason: "Unicorn Studio is a third-party custom-code runtime and is not one of the Marketplace custom-code exceptions.",
      policy: "custom-code-third-party-unicorn-studio",
      flaggedCode: unicornStudioDetection.matches.map((item) => `${item.label}: ${item.count}`)
    });
  }
  const scriptContents = extractScriptContents(html);
  const styleContents = extractStyleContents(html);
  const svgStyles = analyseSvgStyles(html);
  scriptContents.forEach((script, index) => {
    if (!script.trim()) return;
    if (script.startsWith("/* Webflow Lightbox JSON */")) {
      results.allowedCustomCode.push({
        scriptIndex: index,
        message: "Webflow lightbox JSON (allowed)"
      });
      return;
    }
    if (script.startsWith("/* Webflow Lottie Animation */")) {
      results.allowedCustomCode.push({
        scriptIndex: index,
        message: "Webflow Lottie animation (allowed)"
      });
      return;
    }
    const isSchemaJsonLd = /"@context"\s*:\s*"https?:\/\/(www\.)?schema\.org"/.test(script) && /"@type"\s*:/.test(script);
    if (isSchemaJsonLd) {
      // The shared raw-HTML policy already recorded the blocking finding.
      // Stop here so valid JSON-LD does not also receive a generic JS error.
      return;
    }
    if (isValidatorReviewBridgeScript(script)) {
      results.allowedCustomCode.push({
        scriptIndex: index,
        message: "Webflow Way Validator bridge script (allowed)",
        policy: "validator-review-bridge"
      });
      return;
    }
    if (isGoogleTagScript(script)) {
      results.allowedCustomCode.push({
        scriptIndex: index,
        message: "Google tag script (allowed)",
        policy: "analytics-google-tag"
      });
      return;
    }
    const hasCustomAnimation = customAnimationPatterns.some((pattern) => testPattern(pattern, script));
    // The bare word "timeline" is not GSAP: a ".timeline" class name used to switch this check off.
    const hasAnyGsap = /gsap|ScrollTrigger|SplitText|TweenMax|TweenLite/i.test(script);
    if (hasCustomAnimation && !hasAnyGsap) {
      const matchedPatterns = customAnimationPatterns.filter((pattern) => testPattern(pattern, script)).map((pattern) => pattern.source.substring(0, 50) + "...");
      results.flaggedCode.push({
        scriptIndex: index,
        message: "Custom animation detected - should use GSAP for animations",
        flaggedCode: [`Contains custom animation patterns: ${matchedPatterns.join(", ")}`, truncateScript(script, 200)]
      });
      return;
    }
    const isDefaultScript = defaultAllowedScripts.some((pattern) => testPattern(pattern, script));
    if (isDefaultScript) {
      results.allowedCustomCode.push({
        scriptIndex: index,
        message: "Webflow default or approved script"
      });
      return;
    }
    const hasFlaggedGsapUsage = flaggedGsapUsagePatterns.some((pattern) => testPattern(pattern, script));
    if (hasFlaggedGsapUsage) {
      const flaggedPatterns = flaggedGsapUsagePatterns.filter((pattern) => testPattern(pattern, script)).map((pattern) => pattern.source);
      results.flaggedCode.push({
        scriptIndex: index,
        message: "Script contains problematic GSAP usage (ScrollSmoother breaks position: sticky and Webflow interactions)",
        flaggedCode: [`Contains flagged GSAP usage patterns: ${flaggedPatterns.join(", ")}`]
      });
      return;
    }
    // Keyboard listeners that only react to specific navigation keys are
    // accessibility handlers, not keyloggers; see isKeyboardAccessibilityScript.
    const applicableSecurityPatterns = isKeyboardAccessibilityScript(script) ? securityRiskPatterns.filter((pattern) => !isKeyboardListenerRiskPattern(pattern)) : securityRiskPatterns;
    const hasSecurityRisks2 = applicableSecurityPatterns.some((pattern) => testPattern(pattern, script));
    if (hasSecurityRisks2) {
      const riskPatterns = applicableSecurityPatterns.filter((pattern) => testPattern(pattern, script)).map((pattern) => pattern.source);
      results.securityRisks.push({
        scriptIndex: index,
        message: "Script contains security risk patterns",
        flaggedCode: [`Contains security risk patterns: ${riskPatterns.join(", ")}`]
      });
      return;
    }
    const hasGsapUsage = acceptedPatterns.some((pattern) => testPattern(pattern, script));
    const coreGsapPatterns = [
      /gsap\./g,
      /GSAP\./g,
      /TweenMax\./g,
      /TweenLite\./g,
      /TimelineMax\./g,
      /TimelineLite\./g,
      /ScrollTrigger/g,
      /SplitText/g,
      /Draggable/g
    ];
    const hasCoreGsapUsage = coreGsapPatterns.some((pattern) => testPattern(pattern, script));
    const maxLength = 150;
    if (script.trim().length < maxLength && !containsPotentiallyHarmfulCode(script)) {
      results.allowedCustomCode.push({
        scriptIndex: index,
        message: "Simple initialization script (allowed)"
      });
      return;
    }
    if (hasGsapUsage) {
      if (hasGsapUsage && !hasCoreGsapUsage) {
        const pluginSpecificPatterns = [
          /type\s*:\s*["'](?:words|chars|lines)["']/g,
          /mask\s*:\s*["'](?:words|chars|lines)["']/g,
          /wordsClass\s*:/g,
          /charsClass\s*:/g,
          /linesClass\s*:/g,
          /autoSplit\s*:/g,
          /type\s*:\s*["'][xy,\s]*["']/g,
          /edgeResistance\s*:/g,
          /inertia\s*:/g,
          /bounds\s*:/g,
          /duration\s*:/g,
          /ease\s*:\s*["'][^"']*["']/g,
          /opacity\s*:/g,
          /rotateZ\s*:/g,
          /y\s*:\s*["'][^"']*["']/g,
          /x\s*:\s*["'][^"']*["']/g,
          /trigger\s*:/g,
          /start\s*:\s*["'][^"']*["']/g,
          /willChange\s*:/g,
          /transformStyle\s*:/g,
          /preserve-3d/g
        ];
        const onlyHasPluginPatterns = pluginSpecificPatterns.some((pattern) => testPattern(pattern, script));
        if (onlyHasPluginPatterns) {
          results.flaggedCode.push({
            scriptIndex: index,
            message: "Script contains GSAP plugin patterns but no core GSAP usage - may be using these properties outside GSAP context",
            flaggedCode: [truncateScript(script, 200)]
          });
          return;
        }
      }
      const unacceptedCode = findUnacceptedCode(script, acceptedPatterns);
      // Checked only when the count passes, so a script the count already
      // flags keeps the same finding and guidance as before.
      const blockingBehavior = unacceptedCode.length === 0 ? findBlockingGsapBehavior(script) : [];
      if (blockingBehavior.length > 0) {
        // Same message as the count's finding, so each caller shows it the
        // same way. The guidance names only what failed the script.
        results.flaggedCode.push({
          scriptIndex: index,
          message: "Mixed GSAP usage with unapproved code",
          flaggedCode: blockingBehavior.map((entry) => entry.line),
          guidance: blockingBehavior
        });
      } else if (unacceptedCode.length === 0) {
        results.validGsapUsage.push({
          scriptIndex: index,
          message: "Valid GSAP usage detected"
        });
      } else {
        results.flaggedCode.push({
          scriptIndex: index,
          message: "Mixed GSAP usage with unapproved code",
          flaggedCode: unacceptedCode,
          guidance: describeUnapprovedGsapScript(script)
        });
      }
    } else {
      results.flaggedCode.push({
        scriptIndex: index,
        message: "Custom script detected without approved GSAP patterns",
        flaggedCode: [truncateScript(script, 200)]
      });
    }
  });
  styleContents.forEach((style, index) => {
    if (!style.trim()) return;
    if (svgStyles.svgStyleContents.has(style) && isSvgPresentationCSS(style, svgStyles.htmlClassNames)) {
      results.allowedCustomCode.push({
        scriptIndex: `style-${index}`,
        message: "SVG presentation styles inside inline SVG (allowed)"
      });
      return;
    }
    const isHarmlessCSS = isCommonStylingCSS(style);
    if (isHarmlessCSS) {
      results.allowedCustomCode.push({
        scriptIndex: `style-${index}`,
        message: "Common styling CSS (allowed)"
      });
      return;
    }
    const hasGsapUsage = acceptedPatterns.some((pattern) => testPattern(pattern, style));
    if (!hasGsapUsage) {
      results.flaggedCode.push({
        scriptIndex: `style-${index}`,
        message: "Custom CSS detected without corresponding GSAP implementation",
        flaggedCode: [truncateScript(style, 200)]
      });
    } else {
      results.allowedCustomCode.push({
        scriptIndex: `style-${index}`,
        message: "CSS supporting GSAP implementation"
      });
    }
  });
  const externalScripts = extractExternalScripts(html);
  if (externalScripts.length > 0) {
    results.externalScripts = externalScripts;
    externalScripts.forEach((externalScript, index) => {
      if (externalScript.src && /ScrollSmoother/i.test(externalScript.src)) {
        results.flaggedCode.push({
          scriptIndex: `external-${index}`,
          message: "ScrollSmoother plugin is enabled in your Webflow project settings",
          flaggedCode: [
            "ScrollSmoother breaks position: sticky and Webflow native scroll interactions.",
            "To fix: In Webflow Designer, go to Site Settings \u2192 GSAP \u2192 uncheck 'ScrollSmoother'",
            `Found at: ${externalScript.src}`
          ],
          externalScript: externalScript.src,
          fixable: true
          // Indicates this can be fixed in Webflow settings
        });
      }
    });
  }
  const hasFlaggedCode = results.flaggedCode.length > 0;
  const hasSecurityRisks = results.securityRisks.length > 0;
  const hasValidGsap = results.validGsapUsage.length > 0;
  const actualGsapScripts = results.validGsapUsage.filter(
    (item) => !item.scriptIndex.toString().startsWith("style-")
  ).length;
  const passed = !hasFlaggedCode && !hasSecurityRisks && (actualGsapScripts === 0 || hasValidGsap);
  return {
    passed,
    summary: {
      url: pageUrl,
      scriptCount: scriptContents.length,
      styleCount: styleContents.length,
      externalScriptCount: externalScripts.length,
      validGsapCount: results.validGsapUsage.length,
      allowedCustomCodeCount: results.allowedCustomCode.length,
      flaggedCodeCount: results.flaggedCode.length,
      securityRiskCount: results.securityRisks.length,
      legacyIx2Detected: results.legacyIx2Detected === true,
      legacyIx2Count: results.legacyIx2Count || 0,
      legacyIx2Exempted: results.legacyIx2Exempted === true,
      unicornStudioDetected: results.unicornStudioDetected === true,
      unicornStudioCount: results.unicornStudioCount || 0,
      passed
    },
    details: results
  };
}
__name(validateGsapUsage, "validateGsapUsage");
function extractScriptContents(html) {
  const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/g;
  const scripts = [];
  const lottieRegex = /<div[^>]*data-animation-type=["']lottie["'][^>]*>([\s\S]*?)<\/div>/g;
  let match = scriptRegex.exec(html);
  while (match !== null) {
    const scriptAttributes = match[1] || "";
    const scriptContent = match[2].trim();
    if (scriptContent) {
      if (scriptAttributes.includes('class="w-json"') || scriptAttributes.includes('type="application/json"')) {
        scripts.push(`/* Webflow Lightbox JSON */ ${scriptContent}`);
      } else {
        scripts.push(scriptContent);
      }
    }
    match = scriptRegex.exec(html);
  }
  let lottieMatch = lottieRegex.exec(html);
  while (lottieMatch !== null) {
    const lottieElement = lottieMatch[0];
    scripts.push(`/* Webflow Lottie Animation */ ${lottieElement}`);
    lottieMatch = lottieRegex.exec(html);
  }
  return scripts;
}
__name(extractScriptContents, "extractScriptContents");
function extractStyleContents(html) {
  const styleRegex = /<style([^>]*)>([\s\S]*?)<\/style>/g;
  const styles = [];
  let match = styleRegex.exec(html);
  while (match !== null) {
    const styleContent = match[2].trim();
    if (styleContent) {
      styles.push(styleContent);
    }
    match = styleRegex.exec(html);
  }
  return styles;
}
__name(extractStyleContents, "extractStyleContents");
function isSvgPresentationCSS(css, htmlClassNames) {
  // Design-tool SVG exports (e.g. Illustrator `.st0{opacity:0.1;}`) only.
  // No at-rules, url(), or non-SVG properties; anything else stays flagged.
  const allowedProperties = /* @__PURE__ */ new Set([
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-dasharray",
    "stroke-dashoffset",
    "opacity",
    "clip-rule",
    "stop-color",
    "stop-opacity",
    "enable-background"
  ]);
  const cleanCSS = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!\[CDATA\[|\]\]>/g, "").trim();
  if (!cleanCSS || /[@\\]|url\s*\(|expression\s*\(/i.test(cleanCSS)) return false;
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
  let consumed = "";
  let match = ruleRegex.exec(cleanCSS);
  while (match !== null) {
    const selectors = match[1].split(",").map((selector) => selector.trim());
    if (!selectors.every((selector) => /^(?:path|circle|rect|ellipse|line|polyline|polygon|g|text|tspan|stop|use)?(?:\.[a-z_][\w-]*)+$/i.test(selector))) {
      return false;
    }
    // An SVG <style> applies document-wide; a class also used on HTML would style the page.
    if (selectors.some((selector) => selector.split(".").slice(1).some((name) => htmlClassNames.has(name)))) {
      return false;
    }
    const declarations = match[2].split(";").map((declaration) => declaration.trim()).filter(Boolean);
    for (const declaration of declarations) {
      const [property, ...value] = declaration.split(":");
      if (!allowedProperties.has(property.trim().toLowerCase()) || !value.join(":").trim()) return false;
    }
    consumed += match[0];
    match = ruleRegex.exec(cleanCSS);
  }
  return consumed.replace(/\s+/g, "") === cleanCSS.replace(/\s+/g, "");
}
__name(isSvgPresentationCSS, "isSvgPresentationCSS");
function testPattern(pattern, text) {
  // Accepted patterns carry /g for match(); reset so repeated test() calls are not stateful.
  pattern.lastIndex = 0;
  return pattern.test(text);
}
__name(testPattern, "testPattern");
function appendExternalScript(externalScripts, seenScriptSources, src, source = "script-src", type = "text/javascript") {
  if (!src || seenScriptSources.has(src)) {
    return;
  }
  seenScriptSources.add(src);
  externalScripts.push({
    src,
    type,
    source
  });
}
__name(appendExternalScript, "appendExternalScript");
function appendDynamicExternalScripts(html, externalScripts, seenScriptSources) {
  const dynamicScriptRegex = /\.src\s*=\s*['"](https?:\/\/[^'"]+)['"]/gi;
  let match;
  while ((match = dynamicScriptRegex.exec(html)) !== null) {
    appendExternalScript(externalScripts, seenScriptSources, match[1], "dynamic-script-assignment");
  }
}
__name(appendDynamicExternalScripts, "appendDynamicExternalScripts");
function extractExternalScripts(html) {
  if (typeof window === "undefined" && typeof __require === "undefined") {
    const scriptRegex = /<script[^>]+src\s*=\s*['"]([^'"]+)['"][^>]*>/gi;
    const externalScripts = [];
    const seenScriptSources = /* @__PURE__ */ new Set();
    let match;
    while ((match = scriptRegex.exec(html)) !== null) {
      appendExternalScript(externalScripts, seenScriptSources, match[1]);
    }
    appendDynamicExternalScripts(html, externalScripts, seenScriptSources);
    return externalScripts;
  } else {
    try {
      const cheerio = __require("cheerio");
      const $ = cheerio.load(html);
      const externalScripts = [];
      const seenScriptSources = /* @__PURE__ */ new Set();
      $("script[src]").each((_, element) => {
        const src = $(element).attr("src");
        if (src) {
          appendExternalScript(externalScripts, seenScriptSources, src, "script-src", $(element).attr("type") || "text/javascript");
        }
      });
      appendDynamicExternalScripts(html, externalScripts, seenScriptSources);
      return externalScripts;
    } catch (error) {
      const scriptRegex = /<script[^>]+src\s*=\s*['"]([^'"]+)['"][^>]*>/gi;
      const externalScripts = [];
      const seenScriptSources = /* @__PURE__ */ new Set();
      let match;
      while ((match = scriptRegex.exec(html)) !== null) {
        appendExternalScript(externalScripts, seenScriptSources, match[1]);
      }
      appendDynamicExternalScripts(html, externalScripts, seenScriptSources);
      return externalScripts;
    }
  }
}
__name(extractExternalScripts, "extractExternalScripts");
// GSAP wiring exemption. A GSAP script needs wiring around its tweens:
// guards, function and listener headers, flags, tween vars, and reordering of
// existing nodes for looping sliders. The original count treats that wiring
// as unapproved code. isGsapWiringOnlyScript passes a script only when EVERY
// statement has one of the allowed shapes below. It is an allowlist: any
// statement it does not recognize, including new syntax, keeps the original
// count.
// Second layer: the exemption is also off when the script does anything
// besides GSAP: creates elements, uses the network, timers, or storage,
// writes markup, text, styles, or URLs, reveals template content, changes UI state another way
// (classes, data attributes, attributes, form or visibility properties,
// programmatic clicks or scrolling), or animates without GSAP (Web
// Animations, jQuery).
var NON_GSAP_BEHAVIOR_PATTERN = new RegExp([
  String.raw`createElement\s*\(`,
  String.raw`\bfetch\s*\(`,
  String.raw`XMLHttpRequest|sendBeacon|WebSocket|EventSource`,
  String.raw`\bset(?:Interval|Timeout)\s*\(|requestAnimationFrame`,
  String.raw`localStorage|sessionStorage|indexedDB|document\.cookie`,
  String.raw`\b(?:eval|Function)\s*\(|\bimport\s*\(`,
  String.raw`innerHTML|outerHTML|insertAdjacent(?:HTML|Element|Text)|document\.write`,
  String.raw`\.(?:textContent|innerText|src|href|srcdoc|action)\s*\+?=(?!=)`,
  String.raw`\.style\.[\w$]+\s*\+?=(?!=)|\.style\[|\.style\.(?:setProperty|cssText)`,
  String.raw`setAttribute\s*\(|\blocation\b`,
  String.raw`classList\.(?:add|remove|toggle|replace)\s*\(|\.className\s*\+?=(?!=)`,
  String.raw`\.dataset\.[\w$]+\s*=(?!=)|\.dataset\[|(?:toggle|remove)Attribute\s*\(`,
  String.raw`\.(?:hidden|checked|disabled|open|value|selected)\s*=(?!=)`,
  String.raw`\.(?:click|scrollIntoView|scrollTo|scrollBy)\s*\(`,
  String.raw`\.(?:animate|getAnimations)\s*\(|\bnew\s+(?:Animation|KeyframeEffect)\b`,
  String.raw`\.content\b`
].join("|"));
// Why a script with GSAP in it was still flagged, in words a creator can act
// on: what the script does besides GSAP, the first line that does it, and the
// Designer or GSAP way to get the same result. A rule is advisory unless it
// has `blocking`: an advisory rule never changes whether a script passes.
// `blocking: true` means each match of `pattern` fails the script by itself;
// a pattern in `blocking` means only that part of the rule does. See
// findBlockingGsapBehavior.
// A jQuery setter is a call with an argument: `.text(value)`, `.html(value)`.
// `.text()` and `.html()` with no argument are reads. When the "(" ends a
// line, the argument or the ")" is on the next executable line; see ruleMatchText.
var GSAP_GUIDANCE_RULES = [
  {
    // A write through innerHTML or jQuery .html() blocks: it is the same
    // count-up, or text the script builds itself. Creating elements another
    // way (createElement, insertAdjacent*, outerHTML, document.write) stays advisory.
    id: "markup",
    blocking: /\.innerHTML\s*\+?=(?!=)|\.html\s*\(\s*[^)\s]/,
    pattern: /createElement\s*\(|\.(?:innerHTML|outerHTML)\s*\+?=(?!=)|\.html\s*\(\s*[^)\s]|insertAdjacent(?:HTML|Element|Text)\s*\(|document\.write(?:ln)?\s*\(/,
    reason: "It creates or writes HTML.",
    fix: "Build the elements in the Designer and animate them with GSAP. For a counter, let GSAP write the value: gsap.from(el, { textContent: 0, snap: { textContent: 1 } })."
  },
  {
    id: "network-or-storage",
    pattern: /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie/,
    reason: "It uses the network or browser storage.",
    fix: "Remove it. Custom code in a template can only animate with GSAP."
  },
  {
    id: "timer",
    pattern: /\bset(?:Interval|Timeout)\s*\(|requestAnimationFrame/,
    reason: "It uses a timer.",
    fix: "Use a GSAP timeline, a tween delay, or gsap.delayedCall."
  },
  {
    // A script that writes the text itself is custom code with GSAP as its
    // clock: a count-up that sets the number in onUpdate. GSAP can write the
    // value (see `fix`), so the script fails however much of it is GSAP.
    id: "text-write",
    blocking: true,
    pattern: /\.(?:textContent|innerText)\s*\+?=(?!=)|\.text\s*\(\s*[^)\s]/,
    reason: "It writes text into the page.",
    fix: "Let GSAP write the value. For a counter, tween textContent and round it with snap: gsap.from(el, { textContent: 0, snap: { textContent: 1 } })."
  },
  {
    id: "style-write",
    pattern: /\.style\.[\w$]+\s*\+?=(?!=)|\.style\[|\.style\.(?:setProperty|cssText)|setAttribute\s*\(\s*['"]style['"]|removeAttribute\s*\(\s*['"]style['"]/,
    reason: "It sets styles directly.",
    fix: "Set the style in the Designer (Style panel, or Custom properties for CSS that has no control), or use gsap.set and clearProps."
  },
  {
    id: "class-change",
    pattern: /classList\.(?:add|remove|toggle|replace)\s*\(|\.className\s*\+?=(?!=)/,
    reason: "It changes classes.",
    fix: "Animate the change with a GSAP tween, or use a Set action in Interactions with GSAP."
  },
  {
    id: "attribute-write",
    pattern: /(?:set|remove|toggle)Attribute\s*\(\s*(?!['"]style['"])|\.dataset\.[\w$]+\s*=(?!=)|\.dataset\[/,
    reason: "It sets attributes.",
    fix: "Use a native Webflow element for this state, or Interactions with GSAP."
  },
  {
    id: "url-write",
    pattern: /\.(?:src|href|srcdoc|action)\s*\+?=(?!=)|\blocation\s*\+?=(?!=)|\blocation\.[\w$]+\s*\+?=(?!=)|\blocation\.(?:assign|replace|reload)\s*\(/,
    reason: "It changes a link, a source, or the page address.",
    fix: "Set links and sources in the Designer."
  },
  {
    // Any other use of `location` is a read. Together with "url-write" this
    // names the same lines as before; only the words differ.
    id: "url-read",
    pattern: /\blocation\b(?!\s*\+?=(?!=)|\.[\w$]+\s*\+?=(?!=)|\.(?:assign|replace|reload)\s*\()/,
    reason: "It reads the page address.",
    fix: "Remove it. Custom code in a template can only animate with GSAP."
  },
  {
    id: "non-gsap-animation",
    pattern: /\.(?:animate|getAnimations)\s*\(|\bnew\s+(?:Animation|KeyframeEffect)\b/,
    reason: "It animates without GSAP.",
    fix: "Use a GSAP tween or Interactions with GSAP."
  }
];
var GSAP_GUIDANCE_NOT_STATIC_PATTERN = /\bgsap\.(?:to|from|fromTo|timeline|ticker|matchMedia|context|delayedCall|quickTo|quickSetter)\b|ScrollTrigger|Observer\b|matchMedia|addEventListener\s*\(\s*['"](?!DOMContentLoaded['"]|load['"])|\.on[a-z]+\s*=(?!=)/;
var GSAP_GUIDANCE_LINE_MAX = 140;
var GSAP_GUIDANCE_MAX = 4;
// The lines of a script without its comments, each as { text, match }:
// `text` is the line as written (quoted back to the creator) and `match` is
// the same line with the contents of string and template literals blanked, so
// a rule never fires on words inside a message or a code example. Short
// identifier-like literals ('style', 'resize', 'aria-expanded') are kept in
// `match` because rules read them as arguments. The contents of a regex
// literal are blanked in `match` too: pattern text is not code, and a quote
// or a comment marker inside a pattern must not change how the rest is read.
// Used for guidance and for the blocking rules. Limit: where a "/" can be a
// division or the start of a pattern, the code before it decides (see
// startsRegexLiteral). A wrong guess misreads the rest of that one line only:
// a pattern never continues past the end of its line.
var REGEX_LITERAL_PRECEDING_KEYWORDS = /* @__PURE__ */ new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "do", "else", "instanceof", "yield", "await"]);
// True when a "/" at this point starts a regex literal: at the start of the
// script, after an operator or an opening bracket, or after a keyword that
// takes an expression. After a name, a number, ")" or "]", a closing quote,
// "++" or "--", or a property with a keyword's name (`range.in / 2`), it is a
// division.
function startsRegexLiteral(codeBefore) {
  let end = codeBefore.length - 1;
  while (end >= 0 && /\s/.test(codeBefore[end])) end--;
  if (end < 0) return true;
  const previous = codeBefore[end];
  if (previous === ")" || previous === "]" || previous === "'" || previous === '"' || previous === "`") return false;
  if ((previous === "+" || previous === "-") && codeBefore[end - 1] === previous) return false;
  if (!/[\w$]/.test(previous)) return true;
  let start = end;
  while (start > 0 && /[\w$]/.test(codeBefore[start - 1])) start--;
  return codeBefore[start - 1] !== "." && REGEX_LITERAL_PRECEDING_KEYWORDS.has(codeBefore.slice(start, end + 1));
}
__name(startsRegexLiteral, "startsRegexLiteral");
function executableLines(script) {
  const source = String(script || "");
  let text = "";
  let match = "";
  let literal = "";
  let state = "code";
  // Open template interpolations: the brace depth inside each \`${ ... }\`.
  const interpolations = [];
  const flushLiteral = () => {
    match += /^[\w-]*$/.test(literal) ? literal : literal.replace(/[^\n]/g, " ");
    literal = "";
  };
  const closeLiteral = () => {
    flushLiteral();
    state = "code";
  };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    const next = source[index + 1];
    if (state === "line-comment") {
      if (char === "\n") {
        state = "code";
        text += char;
        match += char;
      }
      continue;
    }
    if (state === "block-comment") {
      if (char === "*" && next === "/") {
        state = "code";
        text += " ";
        match += " ";
        index++;
      } else if (char === "\n") {
        text += char;
        match += char;
      }
      continue;
    }
    if (state === "code") {
      if (char === "/" && next === "/") {
        state = "line-comment";
        index++;
        continue;
      }
      if (char === "/" && next === "*") {
        state = "block-comment";
        index++;
        continue;
      }
      if (char === "/" && startsRegexLiteral(match)) {
        // A regex literal: to its closing "/" on the same line. A "/" inside
        // a character class does not close it. `text` keeps the pattern;
        // `match` gets blanks. The flags after it are read as code.
        let close = index + 1;
        let inClass = false;
        while (close < source.length && source[close] !== "\n") {
          const current = source[close];
          if (current === "\\") close++;
          else if (current === "[") inClass = true;
          else if (current === "]") inClass = false;
          else if (current === "/" && !inClass) break;
          close++;
        }
        const closed = source[close] === "/";
        const stop = Math.min(closed ? close : close - 1, source.length - 1);
        text += source.slice(index, stop + 1);
        match += closed ? `/${" ".repeat(stop - index - 1)}/` : " ".repeat(stop - index + 1);
        index = stop;
        continue;
      }
      if (interpolations.length > 0) {
        if (char === "{") interpolations[interpolations.length - 1]++;
        if (char === "}") {
          if (interpolations[interpolations.length - 1] === 0) {
            // End of the interpolation: back to the template's text.
            interpolations.pop();
            state = "`";
            text += char;
            match += char;
            continue;
          }
          interpolations[interpolations.length - 1]--;
        }
      }
      if (char === "'" || char === '"' || char === "`") state = char;
      text += char;
      match += char;
      continue;
    }
    // Inside a string or template literal, up to its closing quote.
    text += char;
    if (char === "\\" && next !== undefined) {
      text += next;
      literal += "  ";
      index++;
    } else if (state === "`" && char === "$" && next === "{") {
      // Code inside a template interpolation is executable: read it as code.
      flushLiteral();
      text += next;
      match += "${";
      index++;
      interpolations.push(0);
      state = "code";
    } else if (char === state) {
      closeLiteral();
      match += char;
    } else if (char === "\n" && state !== "`") {
      closeLiteral();
      match += char;
    } else {
      literal += char;
    }
  }
  if (literal) closeLiteral();
  const textLines = text.split("\n");
  const matchLines = match.split("\n");
  return textLines.map((line, index) => ({ text: line.trim(), match: (matchLines[index] || "").trim() })).filter((line) => line.match);
}
__name(executableLines, "executableLines");
// The text a rule reads for one line. A jQuery `.text(` or `.html(` call whose
// "(" ends the line is read with the next executable line, so a rule sees the
// first argument (a write) or the ")" (a read). Comment-only lines between the
// two are not in `lines`.
var GSAP_GUIDANCE_OPEN_JQUERY_CALL_PATTERN = /\.(?:text|html)\s*\($/;
function ruleMatchText(lines, index) {
  const current = lines[index].match;
  if (!GSAP_GUIDANCE_OPEN_JQUERY_CALL_PATTERN.test(current) || index + 1 >= lines.length) return current;
  return current + lines[index + 1].match;
}
__name(ruleMatchText, "ruleMatchText");
// The first line a pattern matches, or undefined.
function findRuleLine(lines, pattern) {
  return lines.find((candidate, index) => pattern.test(ruleMatchText(lines, index)));
}
__name(findRuleLine, "findRuleLine");
function describeUnapprovedGsapScript(script) {
  const lines = executableLines(script);
  const guidance = [];
  for (const rule of GSAP_GUIDANCE_RULES) {
    const line = findRuleLine(lines, rule.pattern);
    if (!line) continue;
    guidance.push({ id: rule.id, reason: rule.reason, fix: rule.fix, line: truncateScript(line.text, GSAP_GUIDANCE_LINE_MAX) });
    if (guidance.length >= GSAP_GUIDANCE_MAX) return guidance;
  }
  // A lone gsap.set that runs once at load has no motion, so the Designer can
  // hold the same style. A set that can run again (on resize, pointer events,
  // the ticker, an observer or a media query) is behavior, not a static style.
  const staticLine = lines.find((candidate) => /\bgsap\.set\s*\(/.test(candidate.match));
  if (staticLine && !lines.some((candidate) => GSAP_GUIDANCE_NOT_STATIC_PATTERN.test(candidate.match))) {
    guidance.push({
      id: "static-style",
      reason: "It sets a style one time, with no motion.",
      fix: "Set the style in the Designer (Style panel, or Custom properties for CSS that has no control). No script is needed.",
      line: truncateScript(staticLine.text, GSAP_GUIDANCE_LINE_MAX)
    });
  }
  if (guidance.length === 0) {
    guidance.push({
      id: "unrecognized",
      reason: "It contains code that the check does not recognize as GSAP.",
      fix: "Keep only GSAP calls and the element lookups they need, and use fixed values in tweens. Or build the effect with Interactions with GSAP."
    });
  }
  return guidance;
}
__name(describeUnapprovedGsapScript, "describeUnapprovedGsapScript");
// The share-of-GSAP count in findUnacceptedCode passes a script when enough of
// it is GSAP, so it passed a count-up that writes its own text when the tween
// and ScrollTrigger settings around the write were long enough (three templates
// in review, 2026-12-18). A blocking rule does not depend on that share: one
// executable line that matches fails the script. Comments and the contents of
// strings are not read. Returns one guidance entry for each blocking rule that
// matched. What blocks: an assignment to textContent, innerText or innerHTML,
// and a jQuery .text() or .html() call with an argument.
function findBlockingGsapBehavior(script) {
  const lines = executableLines(script);
  const findings = [];
  for (const rule of GSAP_GUIDANCE_RULES) {
    if (!rule.blocking) continue;
    const line = findRuleLine(lines, rule.blocking === true ? rule.pattern : rule.blocking);
    if (line) findings.push({ id: rule.id, reason: rule.reason, fix: rule.fix, line: truncateScript(line.text, GSAP_GUIDANCE_LINE_MAX) });
  }
  return findings;
}
__name(findBlockingGsapBehavior, "findBlockingGsapBehavior");
var GSAP_WIRING_LISTENER_EVENTS = "DOMContentLoaded|load|click|resize|mouseenter|mouseleave|pointerenter|pointerleave";
var GSAP_WIRING_CALLBACK = String.raw`(?:\(?[\w$\s,]*\)?\s*=>|function\s*[\w$]*\s*\([\w$\s,]*\))`;
// Tween vars GSAP treats as data. A key outside this list could name a
// method GSAP would call as a getter/setter, so it is not wiring.
var GSAP_WIRING_TWEEN_KEYS = /* @__PURE__ */ new Set([
  "x", "y", "z", "xPercent", "yPercent", "rotation", "rotate", "rotationX", "rotationY", "rotationZ", "rotateX", "rotateY", "rotateZ",
  "scale", "scaleX", "scaleY", "skewX", "skewY", "transformOrigin", "transformPerspective", "force3D", "svgOrigin",
  "opacity", "autoAlpha", "visibility", "display", "zIndex", "width", "height", "top", "left", "right", "bottom",
  "color", "backgroundColor", "borderRadius", "clipPath", "filter", "willChange", "backfaceVisibility",
  "duration", "delay", "ease", "stagger", "repeat", "repeatDelay", "yoyo", "overwrite", "paused", "immediateRender"
]);
// A literal, or a reference coerced to a number (`-distance`). A bare
// reference could hold a function, which GSAP would call.
var GSAP_WIRING_TWEEN_VALUE = String.raw`(?:-?\d+(?:\.\d+)?|true|false|null|"[^"]*"|'[^']*'|[-+][\w$.]+)`;
// GSAP calls that only animate inline vars or read: `gsap.to(rail,`.
// One target, then inline vars (checked as separate statements).
var GSAP_WIRING_TWEEN_CALL_PATTERN = /^gsap\.(?:to|from|fromTo|set)\(\s*(?:[\w$.]+|"[^"]*"|'[^']*')\s*,$/;
var GSAP_WIRING_TWEEN_PAIR_PATTERN = new RegExp(String.raw`^([\w$]+)\s*:\s*${GSAP_WIRING_TWEEN_VALUE}$`);
// Inline tween callbacks; the body is checked as separate statements.
var GSAP_WIRING_TWEEN_CALLBACK_PATTERN = new RegExp(String.raw`^([\w$]+)\s*:\s*${GSAP_WIRING_CALLBACK}$`);
var GSAP_WIRING_TWEEN_CALLBACK_KEYS = /* @__PURE__ */ new Set(["onComplete", "onStart", "onUpdate", "onRepeat", "onReverseComplete", "onInterrupt"]);
var GSAP_WIRING_GSAP_READ_CALLS = /* @__PURE__ */ new Set(["gsap.utils.toArray", "gsap.isTweening"]);
// Guard or branch header with a call-free condition: `if (busy) return`
var GSAP_WIRING_GUARD_PATTERN = /^(?:else\s+)?if\s*\((.*)\)\s*(?:return)?$/;
// Flag or counter the script declares, set to a literal: `busy = true`
var GSAP_WIRING_FLAG_PATTERN = /^([\w$]+)\s*=\s*(?:true|false|null|-?\d+(?:\.\d+)?)$/;
var GSAP_WIRING_BLOCK_PATTERNS = [
  // Named function header: `function step(direction)`
  /^(?:async\s+)?function\s*[\w$]*\s*\([\w$\s,=]*\)$/,
  // UI listener header; the callback body is checked as separate statements
  new RegExp(String.raw`^[\w$.]+\.addEventListener\(\s*['"](?:${GSAP_WIRING_LISTENER_EVENTS})['"]\s*,\s*${GSAP_WIRING_CALLBACK}$`),
  // Event plumbing: `e.preventDefault()`
  /^[\w$.]+\.(?:preventDefault|stopPropagation)\(\)$/
];
// Moving existing nodes: `rail.appendChild(lead)`,
// `rail.insertBefore(cards[cards.length - 1], lead)`. Only methods that take
// nodes (a string throws), and only plain names or indexed items as arguments.
var GSAP_WIRING_REORDER_PATTERN = /^[\w$.]+\.(?:appendChild|insertBefore)\((.*)\)$/;
// Where an existing node comes from: an item of a list of existing elements,
// or a lookup with nothing read after it. Anything else (template content,
// strings, clones) is not a known existing node.
var GSAP_WIRING_LIST_SOURCE_PATTERN = /^(?:gsap\.utils\.toArray\([^()]*\)|[\w$.]+\.querySelectorAll\([^()]*\)|[\w$.]+\.children)$/;
var GSAP_WIRING_ELEMENT_SOURCE_PATTERN = /^[\w$.]+\.(?:querySelector|getElementById|closest)\([^()]*\)$/;
var GSAP_WIRING_LIST_ITEM_PATTERN = /^([\w$]+)\[[\w$.]+(?:\s*-\s*\d+)?\]$/;
function isExistingNodeArgument(argument, context) {
  const item = GSAP_WIRING_LIST_ITEM_PATTERN.exec(argument);
  if (item) return context.lists.has(item[1]);
  return context.elements.has(argument);
}
__name(isExistingNodeArgument, "isExistingNodeArgument");
// Statements with no behavior: closing punctuation, bare keywords, comments.
var GSAP_WIRING_INERT_PATTERN = /^(?:[)\],\s]+|else|return|break|continue|\/\/.*|\/\*(?:(?!\*\/)[\s\S])*\*\/)$/;
// Calls that only read the DOM or compute a value.
var GSAP_WIRING_READ_ONLY_CALLS = /* @__PURE__ */ new Set([
  "querySelector", "querySelectorAll", "getElementById", "getElementsByClassName", "getElementsByTagName",
  "closest", "matches", "contains", "getComputedStyle", "getBoundingClientRect",
  "parseFloat", "parseInt", "Number", "isNaN", "min", "max", "round", "floor", "ceil", "abs"
]);
var GSAP_WIRING_DECLARATION_PATTERN = /^(?:const|let|var)\s+[\w$]+\s*=\s*(.+)$/;
var GSAP_WIRING_CALLBACK_HEADER_PATTERN = new RegExp(String.raw`^(?:async\s*)?${GSAP_WIRING_CALLBACK}$`);
function stripStringLiterals(code) {
  return code.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, '""');
}
__name(stripStringLiterals, "stripStringLiterals");
// Any assignment (`=`, `+=`, `>>=`, `??=`), update (`++`, `--`), or delete.
function hasMutation(code) {
  const stripped = stripStringLiterals(code);
  if (/\+\+|--|<<=|>>>?=|\*\*=|\bdelete\b/.test(stripped)) return true;
  return stripped.replace(/===|!==|==|!=|<=|>=|=>/g, "").includes("=");
}
__name(hasMutation, "hasMutation");
// Paths of the functions an expression calls (`gsap.utils.toArray`,
// `parseFloat`), or null when any invocation has no plain name: computed
// (`a['x']()`), optional (`a.x?.()`), on a call result or group (`f()()`,
// `(a.x)()`), or a template tag. A `(` after an operator or at the start is
// grouping, not a call. A path that starts with `.` has an unknown receiver.
function findCallees(expression) {
  if (expression.includes("`")) return null;
  const code = stripStringLiterals(expression);
  const callees = [];
  for (let index = code.indexOf("("); index !== -1; index = code.indexOf("(", index + 1)) {
    let end = index - 1;
    while (end >= 0 && /\s/.test(code[end])) end--;
    if (end < 0) continue;
    if (code[end] === "." || code[end] === "]" || code[end] === ")") return null;
    if (!/[\w$]/.test(code[end])) continue;
    let start = end;
    while (start > 0 && /[\w$.]/.test(code[start - 1])) start--;
    callees.push(code.slice(start, end + 1));
  }
  return callees;
}
__name(findCallees, "findCallees");
function isAllowedCallee(path, localFunctions) {
  const segments = path.split(".");
  if (GSAP_WIRING_GSAP_READ_CALLS.has(path)) return true;
  if (GSAP_WIRING_READ_ONLY_CALLS.has(segments[segments.length - 1])) return true;
  return segments.length === 1 && localFunctions.has(path);
}
__name(isAllowedCallee, "isAllowedCallee");
// Tween vars: `x: -distance, duration: 0.7,` or `onComplete: () =>`.
function isTweenVarsBlock(block) {
  const callback = GSAP_WIRING_TWEEN_CALLBACK_PATTERN.exec(block);
  if (callback) return GSAP_WIRING_TWEEN_KEYS.has(callback[1]) || GSAP_WIRING_TWEEN_CALLBACK_KEYS.has(callback[1]);
  return block.replace(/,\s*$/, "").split(",").every((pair) => {
    const match = GSAP_WIRING_TWEEN_PAIR_PATTERN.exec(pair.trim());
    return Boolean(match) && GSAP_WIRING_TWEEN_KEYS.has(match[1]);
  });
}
__name(isTweenVarsBlock, "isTweenVarsBlock");
function isGsapWiringBlock(block, context = {}) {
  if (containsPotentiallyHarmfulCode(block)) return false;
  const guard = GSAP_WIRING_GUARD_PATTERN.exec(block);
  if (guard) {
    const callees = findCallees(guard[1]);
    return callees !== null && callees.length === 0 && !hasMutation(guard[1]);
  }
  const flag = GSAP_WIRING_FLAG_PATTERN.exec(block);
  if (flag) return Boolean(context.variables && context.variables.has(flag[1]));
  const reorder = GSAP_WIRING_REORDER_PATTERN.exec(block);
  if (reorder) return Boolean(context.lists && context.elements) && reorder[1].split(",").every((argument) => isExistingNodeArgument(argument.trim(), context));
  return isTweenVarsBlock(block) || GSAP_WIRING_BLOCK_PATTERNS.some((pattern) => pattern.test(block));
}
__name(isGsapWiringBlock, "isGsapWiringBlock");
function isReadOnlyDeclaration(block, localFunctions) {
  const declaration = GSAP_WIRING_DECLARATION_PATTERN.exec(block);
  if (!declaration) return false;
  const value = declaration[1].trim();
  // `const step = (direction) =>`: the body is checked as separate statements.
  if (GSAP_WIRING_CALLBACK_HEADER_PATTERN.test(value)) return true;
  // An expression body, an assignment, or a constructor in the value is behavior.
  if (value.includes("=>") || hasMutation(value) || /\bnew\b/.test(stripStringLiterals(value))) return false;
  const callees = findCallees(value);
  return callees !== null && callees.every((path) => isAllowedCallee(path, localFunctions));
}
__name(isReadOnlyDeclaration, "isReadOnlyDeclaration");
// The start of a tween with inline vars: `gsap.to(rail,`.
function isGsapCallBlock(block) {
  return GSAP_WIRING_TWEEN_CALL_PATTERN.test(block);
}
__name(isGsapCallBlock, "isGsapCallBlock");
// A call to a function the script declares; its body is checked separately.
function isLocalCallBlock(block, localFunctions) {
  const call = /^([\w$]+)\(([^()]*)\)$/.exec(block);
  if (!call || !localFunctions.has(call[1]) || hasMutation(call[2])) return false;
  const argumentCallees = findCallees(call[2]);
  return argumentCallees !== null && argumentCallees.length === 0;
}
__name(isLocalCallBlock, "isLocalCallBlock");
function isGsapWiringOnlyScript(script) {
  if (script.includes("`") || NON_GSAP_BEHAVIOR_PATTERN.test(script)) return false;
  const localFunctions = /* @__PURE__ */ new Set();
  for (const match of script.matchAll(/\bfunction\s+([\w$]+)\s*\(/g)) localFunctions.add(match[1]);
  for (const match of script.matchAll(new RegExp(String.raw`\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?${GSAP_WIRING_CALLBACK}`, "g"))) {
    localFunctions.add(match[1]);
  }
  const declarations = Array.from(script.matchAll(/\b(?:const|let|var)\s+([\w$]+)(?:\s*=\s*([^;\n]*))?/g), (match) => [match[1], (match[2] || "").trim()]);
  const lists = new Set(declarations.filter(([, value]) => GSAP_WIRING_LIST_SOURCE_PATTERN.test(value)).map(([name]) => name));
  const elements = new Set(declarations.filter(([, value]) => {
    const item = GSAP_WIRING_LIST_ITEM_PATTERN.exec(value);
    return item ? lists.has(item[1]) : GSAP_WIRING_ELEMENT_SOURCE_PATTERN.test(value);
  }).map(([name]) => name));
  const context = { variables: new Set(declarations.map(([name]) => name)), lists, elements };
  // Every statement counts, however short; the original count skips blocks of 10 characters or fewer.
  return script.split(/[;\n\r{}]/).map((block) => block.trim()).filter(Boolean).every(
    (block) => GSAP_WIRING_INERT_PATTERN.test(block) || isGsapWiringBlock(block, context) || isReadOnlyDeclaration(block, localFunctions) || isGsapCallBlock(block) || isLocalCallBlock(block, localFunctions)
  );
}
__name(isGsapWiringOnlyScript, "isGsapWiringOnlyScript");
function findUnacceptedCode(script, acceptedPatterns) {
  const totalLength = script.length;
  let acceptedLength = 0;
  for (const pattern of acceptedPatterns) {
    const matches = script.match(pattern);
    if (matches) {
      for (const match of matches) {
        acceptedLength += match.length;
      }
    }
  }
  const acceptedRatio = acceptedLength / totalLength;
  if (acceptedRatio >= 0.4) {
    return [];
  }
  const codeBlocks = script.split(/[;\n\r{}]/).map((block) => block.trim()).filter((block) => block.length > 10);
  if (codeBlocks.length === 0) return [];
  const unacceptedBlocks = codeBlocks.filter((block) => {
    if (block.trim().length < 10) return false;
    if (block.trim().startsWith("//") || block.trim().startsWith("/*")) return false;
    return !acceptedPatterns.some((pattern) => testPattern(pattern, block));
  });
  const blockAcceptedRatio = (codeBlocks.length - unacceptedBlocks.length) / codeBlocks.length;
  if (blockAcceptedRatio >= 0.3) {
    return [];
  }
  const harmlessUnacceptedBlocks = unacceptedBlocks.filter((block) => {
    if (/^(var|let|const)\s+\w+\s*=/.test(block.trim())) return false;
    if (/^\w+\.\w+$/.test(block.trim())) return false;
    if (/^\w+\([^)]*\)$/.test(block.trim()) && !containsPotentiallyHarmfulCode(block)) return false;
    if (/^\w+\.\w+\s*=\s*[^;]*$/.test(block.trim())) return false;
    if (/\.(push|pop|shift|unshift|splice|slice)\s*\(/.test(block)) return false;
    if (/\.(substring|substr|slice|charAt|indexOf|split|replace)\s*\(/.test(block)) return false;
    return true;
  });
  if (harmlessUnacceptedBlocks.length <= Math.ceil(unacceptedBlocks.length * 0.3)) {
    return [];
  }
  if (isGsapWiringOnlyScript(script)) {
    return [];
  }
  return harmlessUnacceptedBlocks.map((block) => truncateScript(block, 100));
}
__name(findUnacceptedCode, "findUnacceptedCode");
function truncateScript(script, maxLength = 100) {
  if (script.length <= maxLength) return script;
  return `${script.substring(0, maxLength)}...`;
}
__name(truncateScript, "truncateScript");
function isCommonStylingCSS(css) {
  const harmlessPatterns = [
    // Typography enhancements
    /-webkit-font-smoothing\s*:\s*antialiased/i,
    /-moz-osx-font-smoothing\s*:\s*grayscale/i,
    /text-rendering\s*:\s*optimizeLegibility/i,
    // Basic body/html styling
    /body\s*\{[^}]*font-smoothing[^}]*\}/i,
    /html\s*\{[^}]*font-smoothing[^}]*\}/i,
    // Webflow background video fallback for accessibility
    /\[data-wf-bgvideo-fallback-img\]/i,
    /@media\s*\(prefers-reduced-motion\s*:\s*reduce\)/i,
    // Webflow IX2 interaction system CSS
    /html\.w-mod-js:not\(\.w-mod-ix\)/i,
    /\[data-w-id\s*=\s*["'][^"']*["']\]/i,
    /w-mod-ix/i,
    // Webflow platform-injected CSS patterns
    /\.anti-flicker/i,
    // Intellimize anti-flicker CSS
    /data-wf-hidden-variation/i,
    // Webflow A/B testing variation hiding
    // Webflow SVG color inheritance patterns
    /svg\s*\[data-color\s*=\s*["']\d+["']\]\s*\{\s*fill\s*:\s*currentColor\s*;\s*\}/i,
    /#[a-z0-9-]+\s+svg\s*\[data-color\s*=\s*["']\d+["']\]\s*\{\s*fill\s*:\s*currentColor\s*;\s*\}/i,
    /\[data-color\s*=\s*["']\d+["']\]/i,
    // General data-color attribute patterns
    /fill\s*:\s*currentColor/i,
    // SVG fill inheritance
    // Color inheritance CSS (ensures all elements inherit color from parent)
    /\/\*\s*Ensure all elements inherit the color from its parent\s*\*\//i,
    /color\s*:\s*inherit\s*[;!]/i
  ];
  const cleanCSS = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim();
  // Every rule must be one of the allowed kinds. One allowed line used to pass the
  // whole block, so a full custom stylesheet passed when it held a font-smoothing rule.
  const rules = splitTopLevelCssRules(cleanCSS);
  return rules.length > 0 && rules.every((rule) => harmlessPatterns.some((pattern) => pattern.test(rule)));
}
__name(isCommonStylingCSS, "isCommonStylingCSS");
// Top-level rules of a stylesheet. An at-rule with a block (@media) is one rule.
function splitTopLevelCssRules(css) {
  const rules = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < css.length; index += 1) {
    const char = css[index];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        rules.push(css.slice(start, index + 1).trim());
        start = index + 1;
      }
    } else if (char === ";" && depth === 0) {
      rules.push(css.slice(start, index + 1).trim());
      start = index + 1;
    }
  }
  const rest = css.slice(start).trim();
  if (rest) rules.push(rest);
  return rules.filter(Boolean);
}
__name(splitTopLevelCssRules, "splitTopLevelCssRules");
// Keyboard listeners are listed under "Keylogging" in securityRiskPatterns, but a
// keylogger reads whatever key was pressed and stores or transmits it. Handlers
// that only dispatch on specific navigation keys (Escape closes a menu, Enter or
// Space activates a custom control, arrows move a slider) are accessibility code
// the Marketplace asks for. Every keyboard listener in the script must qualify:
// the handler window has to compare against a named key and must not capture or
// send key values. Anything else stays flagged.
var KEYBOARD_LISTENER_PATTERN = /addEventListener\s*\(\s*['"]key(?:down|up|press)['"]/gi;
var KEYBOARD_NAMED_KEYS = "Escape|Esc|Enter|Tab|Space|Spacebar| |Arrow(?:Up|Down|Left|Right)|Home|End|Page(?:Up|Down)";
var KEYBOARD_NAMED_KEY_CODES = "9|13|27|32|3[3-9]|40";
var KEYBOARD_EXFILTRATION_PATTERN = /fromCharCode|fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|new\s+Image|document\.cookie|localStorage|sessionStorage|\.src\s*=|eval\s*\(|Function\s*\(|\.\s*(?:value|innerText|textContent|innerHTML)\b/i;
var KEYBOARD_GLOBAL_EVENT_PATTERN = /\b(?:window|self|globalThis)\s*\.\s*event\b/;
var KEYBOARD_SCRIPT_KEY_READ_PATTERN = /\.\s*(?:key|keyCode|which)\b|\[\s*['"`](?:key|code|keyCode|which)['"`]\s*\]|\{[^{}]*\b(?:key|code|keyCode|which)\b[^{}]*\}\s*=(?!=)/;
var KEYBOARD_LITERAL_COMPARISON_PATTERN = /[\w$.]*\.(?:key|code)\s*(?:===?|!==?)\s*(['"])[^'"]*\1|(['"])[^'"]*\2\s*(?:===?|!==?)\s*[\w$.]*\.(?:key|code)\b|[\w$.]*\.(?:keyCode|which)\s*(?:===?|!==?)\s*\d+\b|\b\d+\s*(?:===?|!==?)\s*[\w$.]*\.(?:keyCode|which)\b/g;
var KEYBOARD_EVENT_MEMBERS = /* @__PURE__ */ new Set([
  "key",
  "code",
  "keyCode",
  "which",
  "preventDefault",
  "stopPropagation",
  "stopImmediatePropagation",
  "shiftKey",
  "ctrlKey",
  "altKey",
  "metaKey",
  "repeat",
  "isComposing",
  "target",
  "currentTarget",
  "defaultPrevented"
]);
var KEYBOARD_INLINE_CALLBACK_HEAD = /^\s*,\s*(?:function\s*[\w$]*\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*(?=\{)|(?:\(\s*([A-Za-z_$][\w$]*)\s*\)|([A-Za-z_$][\w$]*))\s*=>\s*)/;
var KEYBOARD_LISTENER_CALL_END = /^\s*(?:,\s*(?:true|false|\{[^{}()]*\}))?\s*\)/;
function isKeyboardListenerRiskPattern(pattern) {
  return /key\(\?:down\|up\|press\)|keydown|keyup|keypress/.test(pattern.source);
}
__name(isKeyboardListenerRiskPattern, "isKeyboardListenerRiskPattern");
function scanCallbackEnd(source, start) {
  // Returns the index just past the callback: the matching "}" of a block
  // body, or the first top-level "," or ")" of an expression body.
  const isBlock = source[start] === "{";
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      for (i++; i < source.length && source[i] !== ch; i++) {
        if (source[i] === "\\") i++;
      }
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      i = source.indexOf("\n", i);
      if (i === -1) return -1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i = source.indexOf("*/", i + 2);
      if (i === -1) return -1;
      i++;
      continue;
    }
    if (ch === "{" || ch === "(" || ch === "[") depth++;
    else if (ch === "}" || ch === ")" || ch === "]") {
      depth--;
      if (isBlock && depth === 0) return i + 1;
      if (!isBlock && depth < 0) return i;
    } else if (!isBlock && ch === "," && depth === 0) return i;
  }
  return -1;
}
__name(scanCallbackEnd, "scanCallbackEnd");
function sanitizeKeyboardCallback(body) {
  // Drops comments and blanks string contents (except bare named keys) so
  // checks only see executable tokens. Template literals and any "/" outside
  // a comment (regex literal or division) make the body unanalysable.
  const namedKeyLiteral = new RegExp(`^(?:${KEYBOARD_NAMED_KEYS})$`);
  let output = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "/" && body[i + 1] === "/") {
      const end = body.indexOf("\n", i);
      if (end === -1) return null;
      i = end - 1;
      continue;
    }
    if (ch === "/" && body[i + 1] === "*") {
      const end = body.indexOf("*/", i + 2);
      if (end === -1) return null;
      output += " ";
      i = end + 1;
      continue;
    }
    if (ch === "/" || ch === "`") return null;
    if (ch === "'" || ch === '"') {
      let end = i + 1;
      while (end < body.length && body[end] !== ch) end += body[end] === "\\" ? 2 : 1;
      if (end >= body.length) return null;
      const content = body.slice(i + 1, end);
      output += namedKeyLiteral.test(content) ? ch + content + ch : ch + ch;
      i = end;
      continue;
    }
    output += ch;
  }
  return output;
}
__name(sanitizeKeyboardCallback, "sanitizeKeyboardCallback");
function isAccessibleKeyboardCallback(rawBody, param) {
  if (KEYBOARD_EXFILTRATION_PATTERN.test(rawBody)) return false;
  const body = sanitizeKeyboardCallback(rawBody);
  if (body === null) return false;
  const name = param.replace(/\$/g, "\\$");
  const namedKeyCheck = new RegExp(`(?<![\\w$.])${name}\\s*\\.\\s*(?:key|code)\\s*(?:===?|!==?)\\s*(['"])(?:${KEYBOARD_NAMED_KEYS})\\1|(['"])(?:${KEYBOARD_NAMED_KEYS})\\2\\s*(?:===?|!==?)\\s*${name}\\s*\\.\\s*(?:key|code)\\b|(?<![\\w$.])${name}\\s*\\.\\s*(?:keyCode|which)\\s*(?:===?|!==?)\\s*(?:${KEYBOARD_NAMED_KEY_CODES})\\b`, "g");
  if (!namedKeyCheck.test(body)) return false;
  // Only named navigation-key comparisons are removed. Anything else that
  // touches the key (other comparisons, aliasing, passing the event on)
  // could identify arbitrary keystrokes.
  const remaining = body.replace(namedKeyCheck, " ");
  if (/\.\s*(?:key|code|keyCode|which)\b|\[\s*['"](?:key|code|keyCode|which)['"]\s*\]/.test(remaining)) return false;
  const uses = [...remaining.matchAll(new RegExp(`(?<![\\w$.])${name}\\b(\\s*\\.\\s*([A-Za-z_$][\\w$]*))?`, "g"))];
  return uses.every((use) => use[2] && KEYBOARD_EVENT_MEMBERS.has(use[2]));
}
__name(isAccessibleKeyboardCallback, "isAccessibleKeyboardCallback");
function isKeyboardAccessibilityScript(script) {
  // Only inline callbacks are exempt: a named handler (addEventListener("keydown", save))
  // is not inspected, so it keeps the keyboard-listener risk.
  const listeners = [...script.matchAll(KEYBOARD_LISTENER_PATTERN)];
  if (listeners.length === 0 || KEYBOARD_GLOBAL_EVENT_PATTERN.test(script)) {
    return false;
  }
  if (KEYBOARD_SCRIPT_KEY_READ_PATTERN.test(script.replace(KEYBOARD_LITERAL_COMPARISON_PATTERN, " "))) {
    return false;
  }
  return listeners.every((listener) => {
    const afterListener = listener.index + listener[0].length;
    const head = script.slice(afterListener).match(KEYBOARD_INLINE_CALLBACK_HEAD);
    if (!head) return false;
    const param = head[1] || head[2] || head[3];
    const bodyStart = afterListener + head[0].length;
    const bodyEnd = scanCallbackEnd(script, bodyStart);
    if (bodyEnd === -1 || !KEYBOARD_LISTENER_CALL_END.test(script.slice(bodyEnd))) return false;
    return isAccessibleKeyboardCallback(script.slice(bodyStart, bodyEnd), param);
  });
}
__name(isKeyboardAccessibilityScript, "isKeyboardAccessibilityScript");
function containsPotentiallyHarmfulCode(script) {
  const harmfulPatterns = [
    /eval\s*\(/,
    // Direct eval calls
    /Function\s*\(\s*['"`]/,
    // Function constructor with string
    /document\.write\s*\(/,
    // document.write
    /XMLHttpRequest/,
    // XHR usage (might be legitimate but flag it)
    /fetch\s*\(/,
    // fetch API
    /\.open\s*\(\s*['"`]POST/,
    // XHR POST requests
    /\.open\s*\(\s*['"`]PUT/,
    // XHR PUT requests
    /\.open\s*\(\s*['"`]DELETE/,
    // XHR DELETE requests
    /\.setRequestHeader/,
    // Setting custom request headers
    /window\.open\s*\(/,
    // Opening new windows
    /window\.location\s*=/,
    // Changing window location
    /document\.cookie/,
    // Cookie manipulation
    /setAttribute\(\s*['"`]src/,
    // Setting src via setAttribute
    /sessionStorage\./,
    // SessionStorage usage
    /indexedDB\./,
    // IndexedDB usage
    /navigator\.sendBeacon/,
    // SendBeacon API
    /new Worker\(/
    // Web Workers
  ];
  const gsapRelated = /gsap|ScrollTrigger|SplitText|timeline|tween|Draggable/i.test(script);
  const conditionalPatterns = gsapRelated ? [] : [
    /\.innerHTML\s*=/,
    // Allow innerHTML in GSAP scripts
    /\.src\s*=/,
    // Allow src changes in GSAP scripts
    /style\s*\.\s*position\s*=/,
    // Allow position changes in GSAP scripts
    /style\s*\.\s*display\s*=/,
    // Allow display changes in GSAP scripts
    /style\s*\.\s*zIndex\s*=/,
    // Allow zIndex changes in GSAP scripts
    /style\s*\.\s*overflow\s*=/
    // Allow overflow changes in GSAP scripts
  ];
  const patternsToCheck = [...harmfulPatterns, ...conditionalPatterns];
  return patternsToCheck.some((pattern) => {
    if (testPattern(pattern, script)) {
      const match = script.match(pattern);
      if (match) {
        const matchIndex = match.index;
        const precedingCode = script.substring(0, matchIndex);
        const commentStartsCount = (precedingCode.match(/\/\*/g) || []).length;
        const commentEndsCount = (precedingCode.match(/\*\//g) || []).length;
        if (commentStartsCount > commentEndsCount) return false;
        const lastLineBreak = precedingCode.lastIndexOf("\n");
        const currentLine = precedingCode.substring(lastLineBreak + 1);
        if (currentLine.includes("//")) return false;
      }
      return true;
    }
    return false;
  });
}
__name(containsPotentiallyHarmfulCode, "containsPotentiallyHarmfulCode");

// cloudflare-worker/lib/crawler.js
var urlCache = /* @__PURE__ */ new Set();
async function crawlWebsite(baseUrl, options = {}, customEnv = {}) {
  urlCache.clear();
  const maxDepth = options.maxDepth || 1;
  const maxPages = options.maxPages || 50;
  const timeout = options.timeout || 25e3;
  const baseUrlObj = new URL(baseUrl);
  const pages = [];
  const siteMap = {
    "/": {
      url: baseUrl,
      links: []
    }
  };
  const fetchImpl = customEnv.fetch || fetch;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  try {
    const startTime = Date.now();
    await breadthFirstCrawl(baseUrl, baseUrlObj, maxDepth, maxPages, pages, siteMap, controller.signal, fetchImpl);
    const endTime = Date.now();
    const crawlStats = {
      maxDepth,
      maxPages,
      pagesDiscovered: Object.keys(siteMap).length,
      pagesProcessed: pages.length,
      processingTime: endTime - startTime
    };
    return {
      url: baseUrl,
      pages,
      siteMap,
      crawlStats
    };
  } catch (error) {
    if (error.name === "AbortError") {
      console.log("Crawl operation timed out, returning partial results");
      return {
        url: baseUrl,
        pages,
        siteMap,
        partial: true,
        error: "Crawl operation timed out"
      };
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
__name(crawlWebsite, "crawlWebsite");
async function breadthFirstCrawl(baseUrl, baseUrlObj, maxDepth, maxPages, pages, siteMap, signal, fetchImpl = fetch) {
  const queue = [{ url: baseUrl, depth: 0 }];
  while (queue.length > 0 && pages.length < maxPages) {
    if (signal && signal.aborted) {
      throw new DOMException("Crawl aborted due to timeout", "AbortError");
    }
    const { url, depth } = queue.shift();
    if (urlCache.has(url) || depth > maxDepth) {
      continue;
    }
    urlCache.add(url);
    try {
      const response = await fetchImpl(url, {
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 CloudflareWorker/1.0 GSAP-Validator"
        }
      });
      if (!response.ok) {
        pages.push({
          url,
          error: `HTTP error: ${response.status}`,
          depth,
          success: false
        });
        continue;
      }
      const html = await response.text();
      if (!html) {
        throw new Error("Empty response");
      }
      const { title, links } = extractPageInfo(html, url, baseUrlObj);
      let validationResult;
      try {
        validationResult = await validateGsapUsage(html);
      } catch (validationError) {
        validationResult = {
          success: false,
          passed: false,
          error: validationError.message,
          flaggedCodeCount: 0
        };
      }
      pages.push({
        url,
        title,
        depth,
        success: true,
        passed: validationResult.passed,
        flaggedCodeCount: validationResult.flaggedCodeCount || 0,
        summary: validationResult.summary
      });
      siteMap[url] = {
        url,
        title,
        links: links.map((l) => l.url)
      };
      if (depth < maxDepth) {
        links.forEach((link) => {
          if (!urlCache.has(link.url)) {
            queue.push({
              url: link.url,
              depth: depth + 1
            });
          }
        });
      }
    } catch (error) {
      console.error(`Error fetching ${url}:`, error);
      pages.push({
        url,
        error: error.message,
        depth,
        success: false,
        passed: false
      });
    }
  }
  return {
    pagesDiscovered: urlCache.size,
    pagesProcessed: pages.length
  };
}
__name(breadthFirstCrawl, "breadthFirstCrawl");
function extractPageInfo(html, sourceUrl, baseUrlObj) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const title = doc.querySelector("title")?.textContent || "";
  const links = [];
  const anchorElements = doc.querySelectorAll("a[href]");
  anchorElements.forEach((anchor) => {
    const href = anchor.getAttribute("href");
    if (!href) return;
    try {
      let fullUrl;
      let relativeUrl;
      if (href.startsWith("/")) {
        fullUrl = new URL(href, baseUrlObj.origin).href;
        relativeUrl = href;
      } else if (!href.includes("://")) {
        fullUrl = new URL(href, sourceUrl).href;
        relativeUrl = "/" + href.replace(/^\.\//, "");
      } else {
        fullUrl = href;
        const linkUrlObj = new URL(fullUrl);
        if (linkUrlObj.hostname !== baseUrlObj.hostname) {
          return;
        }
        relativeUrl = linkUrlObj.pathname;
      }
      if (!fullUrl.match(/\.(css|js|png|jpg|jpeg|gif|pdf|svg|ico|mp4|webp|woff|ttf|otf)$/i) && !fullUrl.includes("#") && !fullUrl.startsWith("mailto:") && !fullUrl.startsWith("tel:")) {
        links.push({
          url: fullUrl,
          relativeUrl
        });
      }
    } catch (error) {
      console.error(`Error processing URL ${href}:`, error.message);
    }
  });
  return { title, links };
}
__name(extractPageInfo, "extractPageInfo");
var DOMParser = class {
  static {
    __name(this, "DOMParser");
  }
  parseFromString(html, mimeType) {
    if (mimeType !== "text/html") {
      throw new Error("Only text/html mime type is supported");
    }
    if (!html || typeof html !== "string") {
      html = "<html><head><title>Empty Page</title></head><body></body></html>";
    }
    return {
      querySelector(selector) {
        if (selector === "title") {
          const titleMatch = html.match(/<title[^>]*>(.*?)<\/title>/i);
          return titleMatch ? { textContent: titleMatch[1] } : { textContent: "Untitled Page" };
        }
        return null;
      },
      querySelectorAll(selector) {
        if (selector === "a[href]") {
          const links = [];
          const regex = /<a[^>]*href=["']([^"']*)["'][^>]*>/gi;
          let match;
          while ((match = regex.exec(html)) !== null) {
            const href = match[1];
            if (href) {
              links.push({
                getAttribute: /* @__PURE__ */ __name((attr) => attr === "href" ? href : null, "getAttribute")
              });
            }
          }
          return links;
        }
        return [];
      }
    };
  }
};

// cloudflare-worker/lib/markdown.js
function generateMarkdownReport(results) {
  if (!results) {
    return "# GSAP Validation Report\n\nNo results to display.\n";
  }
  let markdown = "# GSAP Validation Report\n\n";
  markdown += "## Site Overview\n\n";
  if (results.url) {
    markdown += `**Site URL**: ${results.url}

`;
  }
  if (results.siteResults) {
    const { pageCount, analyzedCount, passedCount, failedCount } = results.siteResults;
    markdown += `**Total Pages**: ${pageCount}
`;
    markdown += `**Successfully Analyzed**: ${analyzedCount}
`;
    markdown += `**Passed Validation**: ${passedCount}
`;
    markdown += `**Failed Validation**: ${failedCount}

`;
    if (pageCount > 0) {
      const passPercentage = Math.round(passedCount / pageCount * 100);
      markdown += `**Overall Pass Rate**: ${passPercentage}%

`;
    }
  }
  markdown += "## Validation Summary\n\n";
  if (results.passed) {
    markdown += "\u2705 **PASSED**: All pages passed GSAP validation.\n\n";
  } else {
    markdown += "\u274C **FAILED**: Some pages did not pass GSAP validation.\n\n";
  }
  if (results.error) {
    markdown += `**Error**: ${results.error}

`;
  }
  if (results.crawlStats) {
    markdown += "## Crawl Statistics\n\n";
    markdown += `**Maximum Depth**: ${results.crawlStats.maxDepth}
`;
    markdown += `**Maximum Pages**: ${results.crawlStats.maxPages}
`;
    markdown += `**Pages Discovered**: ${results.crawlStats.pagesDiscovered}
`;
    markdown += `**Pages Processed**: ${results.crawlStats.pagesProcessed}
`;
    markdown += `**Processing Time**: ${results.crawlStats.processingTime}ms

`;
  }
  if (results.pageResults && results.pageResults.length > 0) {
    markdown += "## Page Results\n\n";
    markdown += "| Page URL | Status | GSAP Scripts | Flagged Scripts | Issues |\n";
    markdown += "|----------|--------|-------------|-----------------|--------|\n";
    results.pageResults.forEach((page) => {
      const status = page.success === false ? "\u274C Request failed" : page.passed ? "\u2705 Pass" : "\u274C Fail";
      const gsapCount = page.success === false ? "N/A" : page.summary?.validGsapCount ?? 0;
      const flaggedCount = page.success === false ? "N/A" : (page.summary?.flaggedCodeCount || 0) + (page.summary?.securityRiskCount || 0);
      const issuesCount = page.success === false ? 1 : (page.summary?.flaggedCodeCount || 0) + (page.summary?.securityRiskCount || 0);
      markdown += `| ${page.url} | ${status} | ${gsapCount} | ${flaggedCount} | ${issuesCount} |
`;
    });
    markdown += "\n";
    markdown += "## Detailed Issues\n\n";
    let hasDetailedIssues = false;
    results.pageResults.forEach((page) => {
      if (page.success === false) {
        hasDetailedIssues = true;
        markdown += `### ${page.url}

`;
        markdown += `- **Request Failure**: ${page.error || "Unknown crawl error"}
`;
        if (Array.isArray(page.referrers) && page.referrers.length > 0) {
          markdown += `- **Linked From**: ${page.referrers.join(", ")}
`;
        }
        markdown += `
`;
        return;
      }
      if (page.success && !page.passed) {
        hasDetailedIssues = true;
        markdown += `### ${page.url}

`;
        if (page.summary) {
          markdown += `- **Issues Found**: ${page.flaggedCodeCount}
`;
          if (Array.isArray(page.details?.flaggedCode) && page.details.flaggedCode.length > 0) {
            markdown += `
**Problematic Code Snippets**:

`;
            page.details.flaggedCode.forEach((issue, index) => {
              const flaggedText = Array.isArray(issue.flaggedCode) ? issue.flaggedCode.join(" ") : issue.message || "Flagged code";
              const flaggedPreview = flaggedText.slice(0, 50);
              markdown += `${index + 1}. \`${flaggedPreview}${flaggedText.length > 50 ? "..." : ""}\`
`;
              if (issue.reason) {
                markdown += `   - Reason: ${issue.reason}
`;
              }
              markdown += `
`;
            });
          }
        }
      }
    });
    if (!hasDetailedIssues) {
      markdown += `No detailed issue information available.
`;
    }
  }
  if (!results.passed) {
    markdown += "## Recommendations\n\n";
    markdown += "1. **Review Flagged Code**: Check all flagged code snippets for potential issues.\n";
    markdown += "2. **Fix Security Risks**: Immediately address any security risk issues identified.\n";
    markdown += "3. **Verify GSAP Usage**: Ensure GSAP is properly imported and used in your templates.\n";
    markdown += "4. **Minimize External Scripts**: Reduce reliance on external scripts when possible.\n";
    markdown += "5. **Use Official CDNs**: When using external libraries, use official CDNs like cdnjs, unpkg, or jsdelivr.\n";
  }
  markdown += `
---

`;
  markdown += `Report generated on: ${(/* @__PURE__ */ new Date()).toLocaleString()}
`;
  return markdown;
}
__name(generateMarkdownReport, "generateMarkdownReport");
function normalizePublishedSiteUrl(value) {
  if (typeof value !== "string") {
    throw new Error("Published URL is required");
  }
  const trimmed = value.trim();
  const matched = trimmed.match(/https:\/\/[a-z0-9-]+\.webflow\.io(?:\/[^\s]*)?/i);
  const candidate = matched ? matched[0] : trimmed;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Invalid URL provided");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Published URL must start with https://");
  }
  if (!parsed.hostname.toLowerCase().endsWith(".webflow.io")) {
    throw new Error("Published URL must use a .webflow.io hostname");
  }
  parsed.hash = "";
  if (!parsed.pathname) {
    parsed.pathname = "/";
  }
  return parsed.toString();
}
__name(normalizePublishedSiteUrl, "normalizePublishedSiteUrl");

// cloudflare-worker/lib/cors.js
var ALLOWED_ORIGINS = [
  "https://wf-form-validation-with-airtable-databa.webflow.io",
  "https://webflow.com",
  "https://www.webflow.com",
  "https://gsap-validator.vercel.app"
];
var ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/([a-z0-9-]+\.)*webflow\.com$/i,
  /^https:\/\/[a-z0-9-]+\.webflow\.io$/i,
  /^https:\/\/[a-z0-9-]+\.webflow-dashboard\.pages\.dev$/i
];
function handleCors(request) {
  const origin = request.headers.get("Origin");
  const requestedHeaders = request.headers.get("Access-Control-Request-Headers");
  const isAllowedOrigin = !origin || ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
  const corsHeaders = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": requestedHeaders && requestedHeaders.trim() !== "" ? requestedHeaders : "Content-Type, Authorization, X-Correlation-Id",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin, Access-Control-Request-Headers"
  };
  if (isAllowedOrigin) {
    corsHeaders["Access-Control-Allow-Origin"] = origin || "*";
  }
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }
  return {
    corsHeaders,
    isAllowedOrigin
  };
}
__name(handleCors, "handleCors");

// cloudflare-worker/workflow.js
import { WorkflowEntrypoint } from "cloudflare:workers";
var GsapValidationWorkflow = class extends WorkflowEntrypoint {
  static {
    __name(this, "GsapValidationWorkflow");
  }
  async run(event, step) {
    const params = event?.params || event?.payload || event || {};
    const { url, maxDepth = 10, maxPages = 1000 } = params;
    const crawlResults = await step.do("crawl website", {
      retries: {
        limit: 3,
        delay: "2 seconds",
        backoff: "exponential"
      },
      timeout: "5 minutes"
    }, async () => {
      const results = await crawlWebsite(url, {
        maxDepth,
        maxPages,
        timeout: 24e4
      });
      return {
        pages: results.pages || [],
        siteMap: results.siteMap || {},
        crawlStats: results.crawlStats || {},
        partial: Boolean(results.partial),
        error: results.error || null
      };
    });
    const pageResults = [];
    const pages = crawlResults.pages;
    const batchSize = 10;
    for (let i = 0; i < pages.length; i += batchSize) {
      const batch = pages.slice(i, Math.min(i + batchSize, pages.length));
      const batchResults = await step.do(`validate pages ${i}-${i + batch.length - 1}`, {
        retries: {
          limit: 2,
          delay: "1 second",
          backoff: "linear"
        },
        timeout: "2 minutes"
      }, async () => {
        const results = [];
        for (const page of batch) {
          try {
            if (page.error) {
              results.push({
                url: page.url,
                success: false,
                error: page.error
              });
              continue;
            }
            const response = await fetch(page.url, {
              headers: {
                "User-Agent": "Mozilla/5.0 (compatible; Cloudflare-Worker/1.0; +https://gsap-validation-worker.createsomething.workers.dev/)"
              }
            });
            if (!response.ok) {
              results.push({
                url: page.url,
                success: false,
                error: `HTTP error: ${response.status}`
              });
              continue;
            }
            const html = await response.text();
            const validation = validateGsapUsage(html, page.url);
            const validationSummary = validation.summary || {};
            const validationDetails = validation.details || {};
            results.push({
              url: page.url,
              title: page.title || "",
              success: true,
              passed: validation.passed,
              summary: {
                url: page.url,
                scriptCount: validationSummary.scriptCount || 0,
                styleCount: validationSummary.styleCount || 0,
                externalScriptCount: validationSummary.externalScriptCount || 0,
                validGsapCount: validationSummary.validGsapCount || 0,
                allowedCustomCodeCount: validationSummary.allowedCustomCodeCount || 0,
                flaggedCodeCount: validationSummary.flaggedCodeCount || 0,
                securityRiskCount: validationSummary.securityRiskCount || 0,
                legacyIx2Detected: validationSummary.legacyIx2Detected === true,
                legacyIx2Count: validationSummary.legacyIx2Count || 0,
                unicornStudioDetected: validationSummary.unicornStudioDetected === true,
                unicornStudioCount: validationSummary.unicornStudioCount || 0,
                passed: validation.passed
              },
              details: {
                url: page.url,
                validGsapUsage: validationDetails.validGsapUsage || [],
                allowedCustomCode: validationDetails.allowedCustomCode || [],
                flaggedCode: validationDetails.flaggedCode || [],
                securityRisks: validationDetails.securityRisks || [],
                unicornStudioDetected: validationDetails.unicornStudioDetected === true,
                unicornStudioCount: validationDetails.unicornStudioCount || 0,
                externalScripts: validationDetails.externalScripts || []
              },
              flaggedCodeCount: validationSummary.flaggedCodeCount || 0
            });
          } catch (error) {
            results.push({
              url: page.url,
              success: false,
              error: error.message
            });
          }
        }
        return results;
      });
      pageResults.push(...batchResults);
    }
    const finalResults = await step.do("aggregate results", async () => {
      return finalizeCrawlResponse(url, pageResults, crawlResults, crawlResults.siteMap);
    });
    return finalResults;
  }
};

// cloudflare-worker/worker.js
var worker_default = {
  async fetch(request, env, ctx) {
    const corsResult = handleCors(request);
    if (corsResult instanceof Response) {
      return corsResult;
    }
    const { corsHeaders, isAllowedOrigin } = corsResult;
    if (!isAllowedOrigin) {
      return new Response(JSON.stringify({ error: "Origin not allowed" }), {
        status: 403,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/" && request.method === "GET") {
      return new Response(JSON.stringify({
        name: "GSAP Validation API",
        version: "1.0.0",
        endpoints: [
          { path: "/validateGsap", method: "POST", description: "Validate GSAP usage with site crawling" },
          { path: "/validateGsapUsage", method: "POST", description: "Validate GSAP usage on a single page with detailed results" },
          { path: "/crawlWebsite", method: "POST", description: "Crawl a website and validate all pages" }
        ]
      }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }
    try {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Method not allowed" }), {
          status: 405,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders
          }
        });
      }
      const contentType = request.headers.get("Content-Type") || "";
      if (!contentType.includes("application/json")) {
        return new Response(JSON.stringify({ error: "Content-Type must be application/json" }), {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders
          }
        });
      }
      let requestData;
      try {
        requestData = await request.json();
      } catch (error) {
        return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders
          }
        });
      }
      if (await startRateLimited(request, env, path, requestData)) {
        return rateLimitedResponse(corsHeaders);
      }
      if (path === "/validateGsap" || path === "/api/gsapValidation") {
        return await handleGsapValidation(requestData, env, ctx, corsHeaders);
      }
      if (path === "/validateGsapUsage" || path === "/api/validateGsapUsage") {
        return await handleSinglePageValidation(requestData, env, ctx, corsHeaders);
      }
      if (path === "/crawlWebsite" || path === "/api/crawlWebsite") {
        return await handleWebsiteCrawl(requestData, env, ctx, corsHeaders);
      }
      return new Response(JSON.stringify({
        error: "Route not found",
        availableRoutes: ["/validateGsap", "/validateGsapUsage", "/crawlWebsite"],
        requestedPath: path
      }), {
        status: 404,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    } catch (error) {
      console.error("Worker error:", error);
      return new Response(JSON.stringify({ error: error.message || "Internal server error" }), {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }
  }
};
async function handleSinglePageValidation(requestData, env, ctx, corsHeaders) {
  let urlToValidate = requestData.url || "";
  const customPatterns = requestData.customPatterns || [];
  try {
    urlToValidate = normalizePublishedSiteUrl(urlToValidate);
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message || "Invalid URL provided" }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
  try {
    const response = await fetch(urlToValidate);
    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }
    const html = await response.text();
    const validationResults = validateGsapUsage(html, urlToValidate, customPatterns);
    return new Response(JSON.stringify(validationResults), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error.message,
      message: "Error validating URL"
    }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
}
__name(handleSinglePageValidation, "handleSinglePageValidation");
async function handleWebsiteCrawl(requestData, env, ctx, corsHeaders) {
  let urlToValidate = requestData.url || "";
  const maxDepth = requestData.maxDepth || 10;
  const maxPages = requestData.maxPages || 250;
  const instanceId = requestData.instanceId;
  const runAsync = requestData.async === true;
  try {
    urlToValidate = normalizePublishedSiteUrl(urlToValidate);
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message || "Invalid URL provided" }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
  try {
    if (instanceId) {
      if (!env.GSAP_WORKFLOW) {
        return new Response(JSON.stringify({
          error: "Workflows not available"
        }), {
          status: 404,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders
          }
        });
      }
      try {
        const instance = await env.GSAP_WORKFLOW.get(instanceId);
        const status = await instance.status();
        if (status.status === "complete") {
          return new Response(JSON.stringify(status.output), {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              ...corsHeaders
            }
          });
        }
        return new Response(JSON.stringify({
          instanceId,
          status: status.status,
          error: status.error
        }), {
          status: status.status === "running" ? 202 : 200,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders
          }
        });
      } catch (error) {
        return new Response(JSON.stringify({
          error: "Failed to retrieve workflow instance",
          details: error.message
        }), {
          status: 404,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders
          }
        });
      }
    }
    if (runAsync) {
      if (!env.GSAP_WORKFLOW) {
        return new Response(JSON.stringify({
          error: "Workflows not available"
        }), {
          status: 404,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders
          }
        });
      }
      const instance = await env.GSAP_WORKFLOW.create({
        params: {
          url: urlToValidate,
          maxDepth,
          maxPages
        }
      });
      return new Response(JSON.stringify({
        success: true,
        status: "queued",
        instanceId: instance.id
      }), {
        status: 202,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }
    return await handleWebsiteCrawlSync(requestData, env, ctx, corsHeaders);
  } catch (error) {
    console.error("Worker error:", error);
    return new Response(JSON.stringify({
      error: error.message || "Internal server error"
    }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
}
__name(handleWebsiteCrawl, "handleWebsiteCrawl");
function summarizeCrawlPageResults(pageResults, pageCount) {
  const analyzedCount = pageResults.filter((page) => page.success).length;
  const passedCount = pageResults.filter((page) => page.success && page.passed).length;
  const requestFailureCount = pageResults.filter((page) => !page.success).length;
  const validationFailureCount = pageResults.filter((page) => page.success && !page.passed).length;
  const failedCount = requestFailureCount + validationFailureCount;
  return {
    pageCount,
    analyzedCount,
    passedCount,
    failedCount,
    requestFailureCount,
    validationFailureCount,
    passRate: pageCount > 0 ? Math.round(passedCount / pageCount * 100) : 0
  };
}
__name(summarizeCrawlPageResults, "summarizeCrawlPageResults");
function buildReferrerMap(siteMap) {
  const referrerMap = {};
  if (!siteMap || typeof siteMap !== "object") {
    return referrerMap;
  }
  Object.entries(siteMap).forEach(([sourceKey, entry]) => {
    if (!entry || typeof entry !== "object" || !Array.isArray(entry.links)) {
      return;
    }
    const sourceUrl = typeof entry.url === "string" ? entry.url : sourceKey;
    entry.links.forEach((linkUrl) => {
      if (typeof linkUrl !== "string") {
        return;
      }
      if (!referrerMap[linkUrl]) {
        referrerMap[linkUrl] = [];
      }
      if (!referrerMap[linkUrl].includes(sourceUrl)) {
        referrerMap[linkUrl].push(sourceUrl);
      }
    });
  });
  return referrerMap;
}
__name(buildReferrerMap, "buildReferrerMap");
function finalizeCrawlResponse(url, pageResults, crawlResults, siteMap) {
  const resolvedSiteMap = siteMap || crawlResults?.siteMap;
  const referrerMap = buildReferrerMap(resolvedSiteMap);
  const enrichedPageResults = pageResults.map((page) => {
    const referrers = typeof page?.url === "string" ? referrerMap[page.url] || [] : [];
    return referrers.length > 0 ? {
      ...page,
      referrers
    } : page;
  });
  const pageCount = Array.isArray(crawlResults?.pages) ? crawlResults.pages.length : 0;
  const siteResults = summarizeCrawlPageResults(enrichedPageResults, pageCount);
  const crawlStats = {
    ...(crawlResults?.crawlStats || {}),
    partial: Boolean(crawlResults?.partial),
    truncatedByPageLimit: Boolean(crawlResults?.crawlStats?.maxPages) && pageCount >= crawlResults.crawlStats.maxPages
  };
  const incomplete = crawlStats.partial || crawlStats.truncatedByPageLimit;
  const error = crawlResults?.error || (crawlStats.truncatedByPageLimit ? "Validation stopped before the full project could be analyzed. Increase maxPages and retry." : void 0);
  const results = {
    url,
    success: true,
    passed: siteResults.failedCount === 0 && siteResults.analyzedCount === siteResults.pageCount && siteResults.pageCount > 0 && !incomplete,
    siteResults: {
      ...siteResults,
      incomplete
    },
    pageResults: enrichedPageResults,
    siteMap: resolvedSiteMap,
    crawlStats,
    ...(error ? { error } : {})
  };
  results.markdown = generateMarkdownReport(results);
  return results;
}
__name(finalizeCrawlResponse, "finalizeCrawlResponse");
async function handleWebsiteCrawlSync(requestData, env, ctx, corsHeaders) {
  let urlToValidate = requestData.url || "";
  const maxDepth = requestData.maxDepth || 10;
  const maxPages = requestData.maxPages || 1000;
  try {
    urlToValidate = normalizePublishedSiteUrl(urlToValidate);
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message || "Invalid URL provided" }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
  try {
    const crawlResults = await crawlWebsite(urlToValidate, {
      maxDepth,
      maxPages,
      timeout: 24e4
    });
    const pages = crawlResults.pages || [];
    const pageResults = [];
    for (const page of pages) {
      try {
        if (page.error) {
          pageResults.push({
            url: page.url,
            success: false,
            error: page.error
          });
          continue;
        }
        const response = await fetch(page.url);
        if (!response.ok) {
          throw new Error(`HTTP error: ${response.status}`);
        }
        const html = await response.text();
        const validationResult = await validateGsapUsage(html, page.url);
        pageResults.push({
          url: page.url,
          title: page.title,
          success: true,
          passed: validationResult.passed,
          summary: validationResult.summary,
          details: validationResult.details,
          flaggedCodeCount: validationResult.summary.flaggedCodeCount || 0
        });
      } catch (pageError) {
        pageResults.push({
          url: page.url,
          success: false,
          error: pageError.message
        });
      }
    }
    const results = finalizeCrawlResponse(urlToValidate, pageResults, crawlResults, crawlResults.siteMap);
    return new Response(JSON.stringify(results), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error.message,
      success: false
    }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
}
__name(handleWebsiteCrawlSync, "handleWebsiteCrawlSync");
async function handleGsapValidation(requestData, env, ctx, corsHeaders) {
  let urlToValidate = requestData.url || "";
  const maxDepth = requestData.maxDepth || 10;
  const maxPages = requestData.maxPages || 1000;
  try {
    urlToValidate = normalizePublishedSiteUrl(urlToValidate);
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message || "Invalid URL provided" }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
  const results = {
    siteUrl: urlToValidate,
    totalPagesFound: 0,
    validatedPages: 0,
    passedPages: 0,
    failedPages: 0,
    pageResults: [],
    crawlMethod: "unknown"
  };
  try {
    const crawlResults = await crawlWebsite(urlToValidate, {
      maxDepth,
      maxPages,
      timeout: 2e4
      // 20 seconds max for entire crawl operation
    });
    results.totalPagesFound = crawlResults.pages.length;
    results.crawlMethod = "multi-page";
    results.crawlIncomplete = Boolean(crawlResults.partial) || Boolean(crawlResults.crawlStats?.maxPages) && crawlResults.pages.length >= crawlResults.crawlStats.maxPages;
    const pagesToValidate = crawlResults.pages.filter((page) => !page.error);
    results.failedPages += crawlResults.pages.length - pagesToValidate.length;
    const PAGE_BATCH_SIZE = 5;
    const pageBatches = [];
    for (let i = 0; i < pagesToValidate.length; i += PAGE_BATCH_SIZE) {
      pageBatches.push(pagesToValidate.slice(i, i + PAGE_BATCH_SIZE));
    }
    for (const batch of pageBatches) {
      const pagePromises = batch.map(async (page) => {
        try {
          const response = await fetch(page.url);
          if (!response.ok) {
            throw new Error(`HTTP error: ${response.status}`);
          }
          const html = await response.text();
          const validationResults = await validateGsapUsage(html, page.url);
          results.validatedPages++;
          if (validationResults.summary.passed) {
            results.passedPages++;
          } else {
            results.failedPages++;
          }
          return {
            url: page.url,
            success: true,
            passed: validationResults.summary.passed,
            flaggedCodeCount: validationResults.summary.flaggedCodeCount,
            summary: validationResults.summary,
            details: validationResults.details
          };
        } catch (pageError) {
          results.validatedPages++;
          results.failedPages++;
          return {
            url: page.url,
            success: false,
            error: pageError.message
          };
        }
      });
      const batchResults = await Promise.all(pagePromises);
      results.pageResults.push(...batchResults);
    }
  } catch (crawlError) {
    console.log("Crawling failed, falling back to single URL validation:", crawlError.message);
    try {
      results.crawlMethod = "single-page-fallback";
      const response = await fetch(urlToValidate);
      if (!response.ok) {
        throw new Error(`HTTP error: ${response.status}`);
      }
      const html = await response.text();
      const validationResults = await validateGsapUsage(html, urlToValidate);
      results.totalPagesFound = 1;
      results.validatedPages = 1;
      if (validationResults.summary.passed) {
        results.passedPages = 1;
        results.failedPages = 0;
      } else {
        results.passedPages = 0;
        results.failedPages = 1;
      }
      results.pageResults.push({
        url: urlToValidate,
        success: true,
        passed: validationResults.summary.passed,
        flaggedCodeCount: validationResults.summary.flaggedCodeCount,
        summary: validationResults.summary,
        details: validationResults.details
      });
    } catch (validationError) {
      results.crawlMethod = "failed";
      results.error = validationError.message;
      results.crawlError = crawlError.message;
    }
  }
  results.passRate = results.validatedPages > 0 ? Math.round(results.passedPages / results.validatedPages * 100) : 0;
  results.passed = results.failedPages === 0 && results.validatedPages > 0 && !results.crawlIncomplete;
  results.markdown = generateMarkdownReport(results);
  return new Response(JSON.stringify(results), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders
    }
  });
}
__name(handleGsapValidation, "handleGsapValidation");
export {
  GsapValidationWorkflow,
  StartLimitDurableObject,
  worker_default as default
};
//# sourceMappingURL=worker.js.map
