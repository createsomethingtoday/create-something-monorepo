/**
 * Designer Data Validator
 *
 * Validates Webflow Designer data (variables, components, styles, pages)
 * that can only be accessed through the Designer API.
 *
 * This replaces the Vercel /api/validate endpoint.
 */

import { DesignerData, ValidationIssue, VariableMode } from '../types';
import { followsPageTitleFormat, hasTemplateTitleSuffix, parseHomeTitle } from '../utils/template-title';
import { findStaticValuesMatchingVariables } from './static-style-values';

export interface DesignerValidationResult {
  categories: CategoryResult[];
  summary: {
    errors: number;
    warnings: number;
    infos: number;
    passedCategories: number;
    failedCategories: number;
  };
}

interface CategoryResult {
  category: string;
  passed: boolean;
  issues: ValidationIssue[];
  stats?: Record<string, any>;
}

/**
 * The CMS Open Graph image finding can block when the published site shows
 * that a collection's item pages are linked. `block` is the worker variable
 * `CMS_OG_IMAGE_BLOCK`. `linkedCollections` holds the collection slugs that have
 * at least one item linked on the published site; `null` means no published
 * crawl was read (a Designer-only run), so there is no evidence to block on.
 */
export interface CmsOgImageContext {
  block: boolean;
  linkedCollections: string[] | null;
}

/** The worker variable `CMS_OG_IMAGE_BLOCK` is "on" only when it is exactly "on". */
export function cmsOgImageBlockFromEnv(env: unknown): boolean {
  return (env as { CMS_OG_IMAGE_BLOCK?: unknown } | null | undefined)?.CMS_OG_IMAGE_BLOCK === 'on';
}

export async function validateDesignerData(designerData: DesignerData, cmsOgImage?: CmsOgImageContext): Promise<DesignerValidationResult> {
  const categories: CategoryResult[] = [];
  const variables = designerData.variables ?? { collections: [] };
  const components = Array.isArray(designerData.components) ? designerData.components : [];
  const styles = Array.isArray(designerData.styles) ? designerData.styles : [];
  const pages = Array.isArray(designerData.pages) ? designerData.pages : [];
  const assets = Array.isArray(designerData.assets) ? designerData.assets : undefined;

  // Always validate the core designer primitives so empty collections surface as failures
  // instead of silently disappearing from the report.
  categories.push(validateVariables(variables));
  if (variables.collections.length > 0) {
    categories.push(validateVariableModes(variables));
  }
  categories.push(validateComponents(components));
  categories.push(validateStyles(styles, designerData.mediaQueries, variables));
  categories.push(validateRequiredPages(pages));
  categories.push(validatePageStructure(pages));
  categories.push(validatePageSEO(pages, cmsOgImage));

  if (assets) {
    categories.push(validateDesignerAssets(assets));
  }

  // Calculate summary
  const errors = categories.reduce((acc, c) => acc + c.issues.filter(i => i.severity === 'error').length, 0);
  const warnings = categories.reduce((acc, c) => acc + c.issues.filter(i => i.severity === 'warning').length, 0);
  const infos = categories.reduce((acc, c) => acc + c.issues.filter(i => i.severity === 'info').length, 0);

  return {
    categories,
    summary: {
      errors,
      warnings,
      infos,
      passedCategories: categories.filter(c => c.passed).length,
      failedCategories: categories.filter(c => !c.passed).length
    }
  };
}

// --- Variable Validation ---
function validateVariables(variables: DesignerData['variables']): CategoryResult {
  const issues: ValidationIssue[] = [];
  let totalCollections = 0;
  let totalVariables = 0;
  const invalidNames: string[] = [];
  let hasOrganizedCollections = false;
  let hasOrderedRamps = false;

  if (variables?.collections) {
    totalCollections = variables.collections.length;
    const collectionTypes = new Set<string>();

    for (const collection of variables.collections) {
      if (collection.variables) {
        totalVariables += collection.variables.length;

        const collectionName = (collection.name || '').toLowerCase();
        if (collectionName.includes('color') || collectionName.includes('spacing') ||
            collectionName.includes('typography') || collectionName.includes('font')) {
          collectionTypes.add('organized');
        }

        const colorVariables = collection.variables.filter((v: any) =>
          v.type === 'color' || (v.name && /\d{2,3}|light|dark/i.test(v.name))
        );

        if (colorVariables.length >= 3) {
          const hasNumberedSequence = colorVariables.some((v: any) =>
            v.name && /\d{2,3}/.test(v.name)
          );
          if (hasNumberedSequence) hasOrderedRamps = true;
        }

        for (const variable of collection.variables) {
          if (variable.name && !isValidVariableName(variable.name)) {
            invalidNames.push(variable.name);
          }
        }
      }
    }

    hasOrganizedCollections = collectionTypes.size > 0 || totalCollections >= 3;
  }

  // Generate issues
  if (totalCollections === 0) {
    issues.push({
      id: 'variables.none',
      category: 'Variables',
      severity: 'error',
      message: 'No variable collections found. Design systems should use variables for consistency.',
      howToFix: 'Create variable collections for colors, spacing, and typography.'
    });
  } else {
    if (invalidNames.length > 0) {
      issues.push({
        id: 'variables.naming',
        category: 'Variables',
        severity: 'warning',
        message: `${invalidNames.length} variables don't follow Title Case naming conventions.`,
        details: { sample: invalidNames.slice(0, 5) },
        howToFix: 'Use Title Case with spaces and optional grouping slashes (e.g., "Primary 100", "Typography/Body Font", "Heading Size/2XLarge")'
      });
    }

    if (!hasOrganizedCollections) {
      issues.push({
        id: 'variables.organization',
        category: 'Variables',
        severity: 'warning',
        message: 'Variables should be organized into purposeful collections.',
        howToFix: 'Create separate collections for Colors, Spacing, Typography.'
      });
    }

    if (!hasOrderedRamps) {
      issues.push({
        id: 'variables.ramps',
        category: 'Variables',
        severity: 'warning',
        message: 'Color variables should use ordered ramps (e.g., light-to-dark).',
        howToFix: 'Organize colors in sequences: Primary 100, Primary 200... Primary 900'
      });
    }
  }

  if (issues.length === 0) {
    issues.push({
      id: 'variables.excellent',
      category: 'Variables',
      severity: 'info',
      message: 'Excellent variable usage! Well-organized design system.'
    });
  }

  return {
    category: 'Variables',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats: { totalCollections, totalVariables, hasOrganizedCollections, hasOrderedRamps }
  };
}

// --- Variable Modes Validation ---
function validateVariableModes(variables: DesignerData['variables']): CategoryResult {
  const issues: ValidationIssue[] = [];
  let totalModes = 0;
  let collectionsWithModes = 0;
  let responsiveModeNamesDetected = false;
  const responsiveModeNames = ['tablet', 'mobile', 'landscape', 'portrait', 'breakpoint', 'responsive'];
  const collections = variables?.collections || [];
  const modeAwareCollections = collections.filter(collection => Array.isArray(collection.modes));
  const allCollectionsModeAware = collections.length > 0 && modeAwareCollections.length === collections.length;
  const modeNames: string[] = [];
  const breakpointBoundModeNames: string[] = [];
  const nameMatchedModeNames: string[] = [];
  // Designer API 2.2+ reports which modes are bound to a breakpoint. The
  // extension omits the key for a mode whose lookup failed, so the decision is
  // made per mode: a present key is authoritative for that mode; an absent key
  // falls back to the name heuristic for that mode only.
  const hasBreakpointKey = (mode: unknown): mode is VariableMode & { breakpointId: unknown } =>
    isRecord(mode) && 'breakpointId' in mode;
  let modesWithBreakpointKey = 0;
  let modesWithoutBreakpointKey = 0;

  if (collections.length > 0 && modeAwareCollections.length === 0) {
    issues.push({
      id: 'modes.unavailable',
      category: 'Variable Modes',
      severity: 'info',
      message: 'Variable mode data was not available from the Designer payload.',
      howToFix: 'Update the Validator app and rerun validation to inspect variable modes.'
    });

    return {
      category: 'Variable Modes',
      passed: true,
      issues,
      stats: {
        totalModes,
        collectionsWithModes,
        hasResponsiveModes: responsiveModeNamesDetected,
        responsiveModeNamesDetected,
        modeNames: [],
        modeDataAvailable: false,
        collectionsCheckedForModes: 0
      }
    };
  }

  if (collections.length > 0) {
    for (const collection of modeAwareCollections) {
      const modes = collection.modes || [];
      if (modes.length > 0) {
        collectionsWithModes++;
        totalModes += modes.length;

        // Mode names are user-defined. Track responsive-looking names for detail,
        // but do not fail the category on names alone.
        for (const mode of modes) {
          const modeNameRaw = typeof mode?.name === 'string' ? mode.name.trim() : '';
          if (modeNameRaw) modeNames.push(modeNameRaw);
          if (hasBreakpointKey(mode)) {
            modesWithBreakpointKey++;
            if (typeof mode.breakpointId === 'string' && mode.breakpointId !== '') {
              breakpointBoundModeNames.push(modeNameRaw || String(mode.id));
            }
            continue;
          }
          modesWithoutBreakpointKey++;
          const modeName = modeNameRaw.toLowerCase();
          if (responsiveModeNames.some(keyword => modeName.includes(keyword))) {
            responsiveModeNamesDetected = true;
            nameMatchedModeNames.push(modeNameRaw);
          }
        }
      }
    }
  }

  // Generate issues
  if (collections.length > 0) {
    if (collectionsWithModes === 0) {
      if (allCollectionsModeAware) {
        issues.push({
          id: 'modes.none',
          category: 'Variable Modes',
          // Blocks submission. Partial or missing mode data stays informational,
          // so an old extension payload cannot fail a template.
          severity: 'error',
          message: 'No variable modes found. Modes enable responsive variable values.',
          howToFix: 'Create modes like "Tablet" and "Mobile" to adjust spacing and typography for smaller screens.'
        });
      } else {
        issues.push({
          id: 'modes.partial-data',
          category: 'Variable Modes',
          severity: 'info',
          message: 'Variable modes could not be checked for every variable collection.',
          howToFix: 'Rerun validation after refreshing the Validator app so all collections include mode data.'
        });
      }
    } else {
      issues.push({
        id: 'modes.good',
        category: 'Variable Modes',
        severity: 'info',
        message: `${totalModes} modes configured across ${collectionsWithModes} collections.`
      });
    }
  }

  // Stats shape follows the data source. Legacy (no breakpoint keys) keeps the
  // pre-2.2 shape byte-for-byte. 'breakpoint' means every mode reported the key;
  // 'mixed' means some modes fell back to the name heuristic, listed separately
  // so a reviewer can see which credit came from names rather than bindings.
  const sharedStats = {
    totalModes,
    collectionsWithModes,
    modeNames: modeNames.slice(0, 10),
    modeDataAvailable: true,
    collectionsCheckedForModes: modeAwareCollections.length
  };
  let stats: Record<string, unknown>;
  if (modesWithBreakpointKey === 0) {
    stats = { ...sharedStats, hasResponsiveModes: responsiveModeNamesDetected, responsiveModeNamesDetected };
  } else if (modesWithoutBreakpointKey === 0) {
    stats = {
      ...sharedStats,
      hasResponsiveModes: breakpointBoundModeNames.length > 0,
      responsiveModeSource: 'breakpoint',
      breakpointBoundModeNames: breakpointBoundModeNames.slice(0, 10)
    };
  } else {
    stats = {
      ...sharedStats,
      hasResponsiveModes: breakpointBoundModeNames.length > 0 || responsiveModeNamesDetected,
      responsiveModeSource: 'mixed',
      breakpointBoundModeNames: breakpointBoundModeNames.slice(0, 10),
      nameMatchedModeNames: nameMatchedModeNames.slice(0, 10)
    };
  }

  return {
    category: 'Variable Modes',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats
  };
}

// --- Component Validation ---
function validateComponents(components: DesignerData['components']): CategoryResult {
  const issues: ValidationIssue[] = [];
  const totalComponents = components.length;
  let navComponents = 0;
  let footerComponents = 0;
  let ctaComponents = 0;
  const invalidNames: string[] = [];
  // Designer API 2.2+ metadata. Library components were authored by the library
  // publisher, not the template creator. Policy on code/library components in
  // templates is a reviewer decision, so they are disclosed as info only.
  const codeComponentNames: string[] = [];
  const libraryComponentNames: string[] = [];
  const libraryNames = new Set<string>();
  // The 2.2 extension sends `codeComponent: null, library: null` on runtimes that
  // predate the getters. Only a measured value counts as reported; otherwise the
  // UI would print "Code components: 0" for data that was never collected.
  const componentMetadataReported = components.some(component =>
    isRecord(component) && (typeof component.codeComponent === 'boolean' || component.library != null)
  );

  for (const component of components) {
    if (!isRecord(component)) continue;
    const fromLibrary = component.library != null && typeof component.library === 'object';
    const label = component.name || String(component.id);
    if (component.codeComponent === true) codeComponentNames.push(label);
    if (fromLibrary) {
      libraryComponentNames.push(label);
      if (component.library?.name) libraryNames.add(component.library.name);
    }

    if (component.name) {
      // Read-only components (including ReadOnlyCodeComponent, which has no
      // library) cannot be renamed by the creator, so they are not naming-checked.
      if (!fromLibrary && component.readOnly !== true && !isValidTitleCase(component.name)) {
        invalidNames.push(component.name);
      }

      const nameLower = component.name.toLowerCase();
      if (nameLower.includes('nav') || nameLower.includes('menu') || nameLower.includes('header')) navComponents++;
      if (nameLower.includes('footer')) footerComponents++;
      if (nameLower.includes('cta') || nameLower.includes('button') || nameLower.includes('call')) ctaComponents++;
    }
  }

  if (totalComponents === 0) {
    issues.push({
      id: 'components.none',
      category: 'Components',
      severity: 'error',
      message: 'No components found. Templates should be built component-first.',
      howToFix: 'Create reusable components for shared elements like navigation, footer, CTAs.'
    });
  } else {
    if (invalidNames.length > 0) {
      issues.push({
        id: 'components.naming',
        category: 'Components',
        severity: 'warning',
        message: `${invalidNames.length} components don't follow Title Case naming.`,
        details: { sample: invalidNames.slice(0, 5) },
        howToFix: 'Use Title Case for components (e.g., "Navigation Bar", "Hero Section")'
      });
    }

    const hasRequiredComponents = navComponents > 0 && footerComponents > 0 && ctaComponents > 0;
    if (!hasRequiredComponents) {
      const missing = [];
      if (navComponents === 0) missing.push('Navigation');
      if (footerComponents === 0) missing.push('Footer');
      if (ctaComponents === 0) missing.push('Call To Action');

      issues.push({
        id: 'components.missing-required',
        category: 'Components',
        severity: 'warning',
        message: `Missing essential components: ${missing.join(', ')}.`,
        howToFix: 'Create reusable components for navigation, footer, and CTAs.'
      });
    }
  }

  // The instance count is a real 0 only when the runtime reports counts: an older
  // runtime sends 0 for every component, and that is "not measured".
  const instancesMeasured = components.some(component => isRecord(component) && typeof component.instances === 'number' && component.instances > 0);
  const unusedComponents = instancesMeasured
    ? components.filter(component => isRecord(component) && component.instances === 0 && component.library == null && component.name).map(component => component.name)
    : [];
  if (unusedComponents.length > 0) {
    issues.push({
      id: 'components.zero-instances',
      category: 'Components',
      severity: 'warning',
      message: `${unusedComponents.length} component${unusedComponents.length === 1 ? ' has' : 's have'} no instances.`,
      description: 'A component with 0 instances in the Components panel is not used on a page. Reviewers ask creators to remove unused components.',
      howToFix: 'Delete the component, or place it on a page. A component that is used only inside a CMS Rich Text field also shows 0 instances: keep it and ignore this warning for it.',
      details: { names: unusedComponents.slice(0, 20) }
    });
  }

  if (issues.length === 0) {
    issues.push({
      id: 'components.excellent',
      category: 'Components',
      severity: 'info',
      message: 'Excellent component usage! Following component-first approach.'
    });
  }

  // Disclosure only — added after the "excellent" check so it never changes that outcome.
  if (codeComponentNames.length > 0) {
    issues.push({
      id: 'components.code-components-present',
      category: 'Components',
      severity: 'info',
      message: `${codeComponentNames.length} code component${codeComponentNames.length === 1 ? '' : 's'} found. Reviewers decide whether code components are acceptable in this template.`,
      details: { names: codeComponentNames.slice(0, 10) }
    });
  }

  if (libraryComponentNames.length > 0) {
    issues.push({
      id: 'components.library-components-present',
      category: 'Components',
      severity: 'info',
      message: `${libraryComponentNames.length} component${libraryComponentNames.length === 1 ? '' : 's'} come from an installed library and were excluded from naming checks.`,
      details: { names: libraryComponentNames.slice(0, 10), libraries: Array.from(libraryNames).slice(0, 10) }
    });
  }

  const stats: Record<string, number> = { totalComponents, navComponents, footerComponents, ctaComponents };
  if (componentMetadataReported) {
    stats.codeComponents = codeComponentNames.length;
    stats.libraryComponents = libraryComponentNames.length;
  }

  return {
    category: 'Components',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats
  };
}

// --- Styles Validation ---
function validateStyles(
  styles: DesignerData['styles'],
  mediaQueries: DesignerData['mediaQueries'],
  variables: DesignerData['variables']
): CategoryResult {
  const issues: ValidationIssue[] = [];
  const totalClasses = styles.length;
  const inconsistentNaming: string[] = [];
  const elementScoped: string[] = [];
  let hasTypographyClasses = false;
  let hasHtmlTagStyles = false;

  for (const style of styles) {
    if (style.type === 'element') {
      elementScoped.push(style.name || style.id);
    }

    if (style.name) {
      // Naming applies to creator-authored class selectors only. Library imports
      // (Shared Library, AI Site Generation) were not named by the creator, and
      // tag/element/descendant styles carry Designer-generated names. This is an
      // exclusion, not an allow-list, so legacy payloads ('class', or any other
      // value) keep the old behavior.
      const generatedName = style.type === 'tag' || style.type === 'element' || style.type === 'descendant';
      if (!generatedName && style.source !== 'library' && !isValidClassName(style.name)) {
        inconsistentNaming.push(style.name);
      }

      const nameLower = style.name.toLowerCase();
      if (nameLower.includes('heading') || nameLower.includes('text') ||
          nameLower.includes('title') || nameLower.includes('body') ||
          nameLower.match(/^h[1-6]$/) || nameLower.includes('paragraph')) {
        hasTypographyClasses = true;
      }

      if (style.isHtmlTag || nameLower.match(/^(h1|h2|h3|h4|h5|h6|p|body|html)$/)) {
        hasHtmlTagStyles = true;
      }
    }
  }

  if (inconsistentNaming.length > 0) {
    issues.push({
      id: 'styles.naming-inconsistent',
      category: 'Styles',
      severity: 'warning',
      message: `${inconsistentNaming.length} classes don't follow consistent naming.`,
      details: { sample: inconsistentNaming.slice(0, 5) },
      howToFix: 'Use one consistent naming format (e.g., "section testimonials dark", "Hero Container Element", "component-element-modifier", or BEM). Avoid encoding literal units in class names (e.g., use "Max Width 30" not "Max Width 30px").'
    });
  }

  if (elementScoped.length > 0) {
    issues.push({
      id: 'styles.element-scoped',
      category: 'Styles',
      severity: 'warning',
      message: `${elementScoped.length} styles are scoped to a single element instead of a reusable class.`,
      details: { count: elementScoped.length, sample: elementScoped.slice(0, 5) },
      howToFix: 'Move element-level styling onto named classes so buyers can reuse and edit it from the Style panel.'
    });
  }

  const overflowing = findFixedWidthOverflow(styles, mediaQueries);
  if (overflowing.length > 0) {
    issues.push({
      id: 'styles.fixed-width-overflow',
      category: 'Styles',
      severity: 'warning',
      message: `${overflowing.length} classes set a fixed pixel width wider than a breakpoint, so content will overflow.`,
      details: { count: overflowing.length, sample: overflowing.slice(0, 5) },
      howToFix: 'At smaller breakpoints, use relative widths (%, vw) or a max-width of 100% instead of fixed px widths larger than the viewport.'
    });
  }

  // A list for the creator: each value has a Variable with the same value.
  const unlinked = findStaticValuesMatchingVariables(styles, variables);
  if (unlinked.length > 0) {
    const styleCount = new Set(unlinked.map((finding) => finding.style)).size;
    issues.push({
      id: 'styles.static-values-not-linked',
      category: 'Styles',
      severity: 'warning',
      message: `${unlinked.length} static value(s) in ${styleCount} style(s) match a Variable but are not linked to it.`,
      details: {
        count: unlinked.length,
        locations: unlinked
          .slice(0, 10)
          .map((finding) => `${finding.style}: ${finding.property} ${finding.value} (Variable "${finding.variable}")`)
      },
      howToFix: 'In the Style panel, link each listed value to the Variable that has the same value. A value that the template uses one time can stay static.'
    });
  }

  if (!hasTypographyClasses) {
    issues.push({
      id: 'styles.missing-typography',
      category: 'Styles',
      severity: 'error',
      message: 'No typography classes detected. Templates need text styles.',
      howToFix: 'Create typography classes for headings, body text, captions.'
    });
  }

  if (!hasHtmlTagStyles) {
    issues.push({
      id: 'styles.missing-html-baseline',
      category: 'Styles',
      severity: 'warning',
      message: 'HTML tags should have baseline styles (All H1 Tags, All Paragraphs).',
      howToFix: 'Style HTML tags directly first, then create semantic classes.'
    });
  }

  if (issues.length === 0) {
    issues.push({
      id: 'styles.excellent',
      category: 'Styles',
      severity: 'info',
      message: 'Excellent typography and styling!'
    });
  }

  return {
    category: 'Styles',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats: { totalClasses, hasTypographyClasses, hasHtmlTagStyles }
  };
}

const PX_VALUE = /^\s*(\d+(?:\.\d+)?)px\s*$/i;
const RELATIVE_WIDTH_VALUE = /^\s*\d+(?:\.\d+)?(?:%|vw)\s*$/i;
const OVERFLOW_PROPERTIES = ['width', 'min-width'] as const;
const CASCADE_PROPERTIES = ['width', 'min-width', 'max-width'] as const;

/** The subset of a property map that takes part in the overflow cascade. */
function pickCascadeProperties(source: unknown): Record<string, unknown> {
  if (!source || typeof source !== 'object') return {};
  const picked: Record<string, unknown> = {};
  for (const key of CASCADE_PROPERTIES) {
    if (key in (source as Record<string, unknown>)) picked[key] = (source as Record<string, unknown>)[key];
  }
  return picked;
}

function pxValue(value: unknown): number | null {
  const match = typeof value === 'string' ? value.match(PX_VALUE) : null;
  return match ? Number(match[1]) : null;
}

/**
 * Styles whose explicit width/min-width at a max-width-bounded breakpoint is a px
 * value wider than that breakpoint. Values cascade the way Webflow applies them:
 * base (Desktop) declarations apply at every bounded breakpoint, and each bounded
 * breakpoint inherits from the next wider one until it overrides the property.
 * An effective max-width clamps `width` only: any %/vw max-width, or a px
 * max-width that fits the breakpoint, suppresses a width finding; min-width wins
 * over max-width in CSS, so it is evaluated on its own. Other layout effects
 * (flex/grid shrink, overflow: hidden) are not modelled, so this stays a warning.
 *
 * Each entry is a plain string ("Hero Card (Tablet, Mobile landscape)") because
 * the extension panel renders `details.sample` items with String(item).
 */
function findFixedWidthOverflow(
  styles: DesignerData['styles'],
  mediaQueries: DesignerData['mediaQueries']
): string[] {
  if (!Array.isArray(mediaQueries) || mediaQueries.length === 0) return [];
  // Widest first: on Webflow's max-width stack each bounded breakpoint inherits
  // from the next wider one, and all of them inherit from the base breakpoint.
  const bounded = mediaQueries
    .filter((mq) => mq && !mq.isBase && typeof mq.maxWidth === 'number')
    .sort((a, b) => (b.maxWidth as number) - (a.maxWidth as number));
  if (bounded.length === 0) return [];

  const results: string[] = [];
  for (const style of styles) {
    const byBreakpoint =
      style.breakpointProperties && typeof style.breakpointProperties === 'object'
        ? style.breakpointProperties
        : {};
    const base = style.properties && typeof style.properties === 'object' ? style.properties : {};
    if (Object.keys(byBreakpoint).length === 0 && !CASCADE_PROPERTIES.some((p) => p in base)) continue;

    const breakpoints: string[] = [];
    let props: Record<string, unknown> = pickCascadeProperties(base);
    for (const mq of bounded) {
      props = { ...props, ...pickCascadeProperties(byBreakpoint[mq.id]) };
      const limit = mq.maxWidth as number;

      const maxWidth = props['max-width'];
      const maxWidthPx = pxValue(maxWidth);
      const clamped =
        (typeof maxWidth === 'string' && RELATIVE_WIDTH_VALUE.test(maxWidth)) ||
        (maxWidthPx !== null && maxWidthPx <= limit);

      // max-width only clamps `width`. CSS resolves min-width over a smaller
      // max-width, so an oversized min-width overflows regardless of max-width.
      const overflows = OVERFLOW_PROPERTIES.some((prop) => {
        if (prop === 'width' && clamped) return false;
        const px = pxValue(props[prop]);
        return px !== null && px > limit;
      });
      if (overflows) breakpoints.push(mq.name || mq.id);
    }

    if (breakpoints.length > 0) {
      results.push(`${style.name || style.id} (${breakpoints.join(', ')})`);
    }
  }
  return results;
}

// --- Required Pages Validation ---
/**
 * The collection slug of a CMS template page: the first segment of its path
 * ("/blog-posts/:slug" gives "blog-posts"), which is the first segment of its
 * item paths on the published site. When the path has no segment, the page slug
 * and then the collection name are used. A collection whose name differs from
 * its slug maps by the slug. Returns null when nothing names a collection.
 */
export function cmsCollectionSlug(page: DesignerData['pages'][number]): string | null {
  // The Designer names a template page "detail_<collection slug>"; the published item paths do not carry the prefix.
  const fromPath = (normalizePagePath(page).split('/')[1] ?? '').replace(/^detail_/, '');
  const fromSlug = String(page.slug ?? '').trim().toLowerCase().replace(/^\/+/, '').split('/')[0].replace(/^detail_/, '');
  const fromName = String(page.collectionName ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return fromPath || fromSlug || fromName || null;
}

function normalizePagePath(page: DesignerData['pages'][number]): string {
  const raw = page.publishPath || page.path || page.slug || '';
  let path = String(raw).trim().toLowerCase();
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path;
}

function validateRequiredPages(pages: DesignerData['pages']): CategoryResult {
  const issues: ValidationIssue[] = [];
  const publishedPages = pages.filter(p => !p.isDraft);
  const pagePaths = publishedPages.map(normalizePagePath);
  const pageNames = publishedPages.map(p => p.name?.toLowerCase() || '');

  const hasExactPath = (slug: string) => pagePaths.includes(`/${slug}`);
  const findNearMiss = (fragment: string, exactSlug: string) =>
    publishedPages.find((p, i) =>
      (pagePaths[i].includes(fragment) || pageNames[i].includes(fragment.replace(/-/g, ' '))) &&
      pagePaths[i] !== `/${exactSlug}`
    );

  const hasStyleGuide = hasExactPath('style-guide');
  const hasLicenses = hasExactPath('licenses');
  const hasChangelog = hasExactPath('changelog');
  const hasInstructions = hasExactPath('instructions');
  const hasCustom404 = pageNames.some(name =>
    name.includes('404') || name.includes('not found')
  ) || pagePaths.some(path => path === '/404');

  if (!hasStyleGuide) {
    const nearMiss = findNearMiss('style', 'style-guide');
    issues.push({
      id: 'required-pages.missing-style-guide',
      category: 'Required Pages',
      severity: 'error',
      message: 'A Style Guide page published at exactly /style-guide is required for template submission.',
      howToFix: nearMiss
        ? `Found "${nearMiss.name}" at ${normalizePagePath(nearMiss)} — move it to the root slug /style-guide.`
        : 'Create a Style Guide page at the root slug /style-guide with all HTML tags and typography.'
    });
  }

  if (!hasLicenses) {
    const nearMiss = findNearMiss('license', 'licenses');
    issues.push({
      id: 'required-pages.missing-license',
      category: 'Required Pages',
      severity: 'error',
      message: 'A Licenses page published at exactly /licenses (plural) is required for template submission.',
      howToFix: nearMiss
        ? `Found "${nearMiss.name}" at ${normalizePagePath(nearMiss)} — the required slug is exactly /licenses. Rename the page slug.`
        : 'Create a Licenses page at the root slug /licenses with licensing info for all custom assets.'
    });
  }

  if (!hasChangelog) {
    const nearMiss = findNearMiss('changelog', 'changelog');
    issues.push({
      id: 'required-pages.missing-changelog',
      category: 'Required Pages',
      severity: 'error',
      message: 'A Changelog page published at exactly /changelog is required for template submission.',
      howToFix: nearMiss
        ? `Found "${nearMiss.name}" at ${normalizePagePath(nearMiss)} — move it to the root slug /changelog.`
        : 'Create a Changelog page at the root slug /changelog documenting template versions.'
    });
  }

  // No /instructions check here. The guideline asks for the page only when the template uses GSAP custom
  // code, advanced interactions, hidden components or inline SVG code, and the Designer page list holds none
  // of that. The GSAP cases are checked on the published site (reviewer-standards, review-note-checks).

  if (!hasCustom404) {
    issues.push({
      id: 'required-pages.missing-404',
      category: 'Required Pages',
      severity: 'error',
      message: 'A custom 404 page is required for template submission.',
      howToFix: 'Create a custom branded 404 page with full navigation and CTAs.'
    });
  }

  if (issues.length === 0) {
    issues.push({
      id: 'required-pages.complete',
      category: 'Required Pages',
      severity: 'info',
      message: 'All required pages are present!'
    });
  }

  return {
    category: 'Required Pages',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats: { hasStyleGuide, hasLicenses, hasChangelog, hasInstructions, hasCustom404 }
  };
}

// --- Page SEO Validation (Designer API data — covers CMS template pages) ---
function validatePageSEO(pages: DesignerData['pages'], cmsOgImage?: CmsOgImageContext): CategoryResult {
  const issues: ValidationIssue[] = [];
  const eligiblePages = pages.filter(
    p => !p.isDraft &&
      (p.type === 'Page' || p.isCmsTemplate) &&
      // Webflow exposes the Ecommerce SKU collection template in Designer data,
      // but /sku is a reserved system root rather than a public item page.
      // Product variants resolve through their product page, and /sku returns 404.
      !(p.isCmsTemplate && normalizePagePath(p) === '/sku')
  );
  // The extension sets `seo` to null when Designer API collection failed for a
  // page. Only judge pages whose SEO data was actually collected — a collection
  // failure must not read as "missing metadata" and block submission.
  const publishedPages = eligiblePages.filter(
    p => p.seo && typeof p.seo === 'object'
  );

  if (eligiblePages.length > 0 && publishedPages.length === 0) {
    return {
      category: 'SEO Metadata',
      passed: true,
      issues: [{
        id: 'seo.data-unavailable',
        category: 'SEO Metadata',
        severity: 'warning',
        message: 'Page SEO data could not be collected from the Designer API, so SEO metadata was not validated.',
        howToFix: 'Re-run validation. If this persists, check page settings manually before submitting.'
      }],
      stats: { pagesChecked: 0, eligiblePages: eligiblePages.length }
    };
  }

  const staticPages = publishedPages.filter(p => !p.isCmsTemplate);
  const cmsTemplatePages = publishedPages.filter(p => p.isCmsTemplate);
  const label = (p: DesignerData['pages'][number]) => `${p.name} (${normalizePagePath(p)})`;

  // Pages missing SEO title / description. For CMS template pages the Designer API
  // returns the configured value including CMS-field bindings, so an empty value
  // means the dynamic SEO settings are genuinely missing.
  const missingTitle = publishedPages.filter(p => !p.seo?.title?.trim());
  const missingDescription = publishedPages.filter(p => !p.seo?.description?.trim());

  if (missingTitle.length > 0) {
    issues.push({
      id: 'seo.missing-title',
      category: 'SEO Metadata',
      severity: 'error',
      message: `${missingTitle.length} page(s) are missing an SEO title.`,
      details: { pages: missingTitle.map(label).slice(0, 10) },
      howToFix: 'Set a unique SEO title (30-60 characters) in each page\'s settings. CMS template pages should bind the title to a collection field.'
    });
  }

  if (missingDescription.length > 0) {
    issues.push({
      id: 'seo.missing-description',
      category: 'SEO Metadata',
      severity: 'error',
      message: `${missingDescription.length} page(s) are missing a meta description.`,
      details: { pages: missingDescription.map(label).slice(0, 10) },
      howToFix: 'Set a unique meta description (150-160 characters) in each page\'s settings. CMS template pages should bind the description to a collection field.'
    });
  }

  // Duplicate titles/descriptions across static pages (reviewers flag copy-pasted metadata).
  const findDuplicates = (extract: (p: DesignerData['pages'][number]) => string | undefined) => {
    const groups = new Map<string, string[]>();
    for (const page of staticPages) {
      const value = extract(page)?.trim().toLowerCase();
      if (!value) continue;
      const group = groups.get(value) || [];
      group.push(label(page));
      groups.set(value, group);
    }
    return [...groups.values()].filter(group => group.length > 1);
  };

  const duplicateTitles = findDuplicates(p => p.seo?.title);
  if (duplicateTitles.length > 0) {
    issues.push({
      id: 'seo.duplicate-title',
      category: 'SEO Metadata',
      severity: 'error',
      message: `${duplicateTitles.length} SEO title(s) are duplicated across multiple pages.`,
      details: { duplicates: duplicateTitles.map(group => group.slice(0, 6)).slice(0, 5) },
      howToFix: 'Write a unique SEO title for every static page instead of reusing the same one.'
    });
  }

  const duplicateDescriptions = findDuplicates(p => p.seo?.description);
  if (duplicateDescriptions.length > 0) {
    issues.push({
      id: 'seo.duplicate-description',
      category: 'SEO Metadata',
      severity: 'error',
      message: `${duplicateDescriptions.length} meta description(s) are duplicated across multiple pages.`,
      details: { duplicates: duplicateDescriptions.map(group => group.slice(0, 6)).slice(0, 5) },
      howToFix: 'Write a unique meta description for every static page instead of reusing the same one.'
    });
  }

  // Length guidance stays advisory. A title in the required format is longer
  // than other titles by its suffix, so the 60-character limit does not apply to it.
  const longTitles = staticPages.filter(p => {
    const title = p.seo?.title?.trim() || '';
    return title.length > 60 && !hasTemplateTitleSuffix(title);
  });
  if (longTitles.length > 0) {
    issues.push({
      id: 'seo.title-too-long',
      category: 'SEO Metadata',
      severity: 'warning',
      message: `${longTitles.length} SEO title(s) exceed 60 characters and may be truncated in search results.`,
      details: { pages: longTitles.map(label).slice(0, 10) },
      howToFix: 'Shorten SEO titles to 60 characters or fewer.'
    });
  }

  const longDescriptions = staticPages.filter(p => (p.seo?.description?.trim().length || 0) > 160);
  if (longDescriptions.length > 0) {
    issues.push({
      id: 'seo.description-too-long',
      category: 'SEO Metadata',
      severity: 'warning',
      message: `${longDescriptions.length} meta description(s) exceed 160 characters and may be truncated in search results.`,
      details: { pages: longDescriptions.map(label).slice(0, 10) },
      howToFix: 'Shorten meta descriptions to 150-160 characters.'
    });
  }

  const shortDescriptions = staticPages.filter(p => {
    const length = p.seo?.description?.trim().length || 0;
    return length > 0 && length < 150;
  });
  if (shortDescriptions.length > 0) {
    issues.push({
      id: 'seo.description-too-short',
      category: 'SEO Metadata',
      severity: 'warning',
      message: `${shortDescriptions.length} meta description(s) are shorter than 150 characters.`,
      details: { pages: shortDescriptions.map(label).slice(0, 10) },
      howToFix: 'Expand meta descriptions to 150-160 characters.'
    });
  }

  // Open Graph: the home page must define an OG image; other pages are advisory.
  // The root path is authoritative: the extension also flags pages named "Home" as
  // isHomePage, and older payloads may omit the flag entirely.
  const homePage = staticPages.find(p => normalizePagePath(p) === '/') ?? staticPages.find(p => p.isHomePage);
  if (homePage && !homePage.seo?.openGraphImage?.trim()) {
    issues.push({
      id: 'seo.missing-og-image-home',
      category: 'SEO Metadata',
      severity: 'error',
      message: 'The home page is missing an Open Graph image.',
      howToFix: 'Set an Open Graph image in the home page settings so shared links render a preview card.'
    });
  }

  // The submission guidelines fix the home SEO title to the template name plus a
  // set suffix. An empty title is already reported as seo.missing-title.
  const homeTitle = homePage?.seo?.title?.trim();
  const homeTitleParts = homeTitle ? parseHomeTitle(homeTitle) : null;
  if (homeTitle && !homeTitleParts) {
    issues.push({
      id: 'seo.home-title-format',
      category: 'SEO Metadata',
      severity: 'error',
      message: 'The home page SEO title does not follow the required template title format.',
      details: { currentTitle: homeTitle },
      howToFix: 'Set the home page SEO title to "{Template Name} - Webflow HTML website template". Ecommerce templates use "{Template Name} - Webflow Ecommerce website template".'
    });
  }

  // Each other page puts its own name before the Home title. The template name
  // comes from the Home title, so there is no finding until that title is in
  // its format. An empty title is already reported as seo.missing-title.
  if (homeTitleParts) {
    const offFormat = publishedPages.filter(p => {
      const title = p.seo?.title?.trim();
      return p !== homePage && !!title && !followsPageTitleFormat(title, homeTitleParts.templateName);
    });
    if (offFormat.length > 0) {
      issues.push({
        id: 'seo.page-title-format',
        category: 'SEO Metadata',
        severity: 'warning',
        message: `${offFormat.length} page(s) other than Home do not follow the SEO title format.`,
        // A CMS field binding is a long token in the Designer data; the list shows it as "{CMS field}".
        details: {
          pages: offFormat
            .slice(0, 10)
            .map(p => `${label(p)}: "${(p.seo?.title || '').trim().replace(/\{\{wf\s[\s\S]*?\}\}/g, '{CMS field}')}"`)
        },
        howToFix: `Set the SEO title of each page other than Home to "{Page Name} - ${homeTitleParts.templateName} - ${homeTitleParts.suffix}". On a CMS template page, use the item name field as the page name.`
      });
    }
  }

  const cmsMissingOgImage = cmsTemplatePages.filter(p => !p.seo?.openGraphImage?.trim());
  if (cmsMissingOgImage.length > 0) {
    const baseFix = 'Bind the Open Graph image to a collection field on each CMS template page.';
    if (!cmsOgImage?.block) {
      // Shadow data: with the variable off, record the pages the linked-page rule would make an error.
      // A Designer-only run (linkedCollections null) has no evidence, so it never would block.
      const wouldBlockCollections = cmsOgImage?.linkedCollections
        ? [...new Set(cmsMissingOgImage.map(cmsCollectionSlug).filter((slug): slug is string => slug !== null && cmsOgImage.linkedCollections!.some(l => l.toLowerCase() === slug)))].sort()
        : [];
      issues.push({
        id: 'seo.missing-og-image-cms',
        category: 'SEO Metadata',
        severity: 'warning',
        message: `${cmsMissingOgImage.length} CMS template page(s) have no Open Graph image selection.`,
        details: {
          pages: cmsMissingOgImage.map(label).slice(0, 10),
          ...(wouldBlockCollections.length > 0 ? { wouldBlock: true, linkedCollections: wouldBlockCollections } : {})
        },
        howToFix: baseFix
      });
    } else if (cmsOgImage.linkedCollections === null) {
      // Blocking needs the published site. A Designer-only run cannot tell which item pages visitors can open.
      issues.push({
        id: 'seo.missing-og-image-cms',
        category: 'SEO Metadata',
        severity: 'warning',
        message: `${cmsMissingOgImage.length} CMS template page(s) have no Open Graph image selection. The published site was not checked, so it is not known which of them visitors can open.`,
        details: { pages: cmsMissingOgImage.map(label).slice(0, 10) },
        howToFix: baseFix
      });
    } else {
      const linked = new Set(cmsOgImage.linkedCollections.map(slug => slug.toLowerCase()));
      const isLinked = (p: DesignerData['pages'][number]) => {
        const slug = cmsCollectionSlug(p);
        return slug !== null && linked.has(slug);
      };
      const open = cmsMissingOgImage.filter(isLinked);
      const unlinked = cmsMissingOgImage.filter(p => !isLinked(p));
      if (open.length > 0) {
        issues.push({
          id: 'seo.missing-og-image-cms',
          category: 'SEO Metadata',
          severity: 'error',
          message: `${open.length} CMS template page(s) that visitors can open have no Open Graph image.`,
          details: { pages: open.map(label).slice(0, 10) },
          howToFix: `Bind the Open Graph image to an image field of the collection on each of these CMS template pages: ${open.map(label).slice(0, 10).join(', ')}. Pages of a collection that no page links to are not counted.`
        });
      }
      if (unlinked.length > 0) {
        issues.push({
          id: 'seo.missing-og-image-cms-unlinked',
          category: 'SEO Metadata',
          severity: 'warning',
          message: `${unlinked.length} CMS template page(s) of a collection that no page links to have no Open Graph image selection.`,
          details: { pages: unlinked.map(label).slice(0, 10) },
          howToFix: baseFix
        });
      }
    }
  }

  if (issues.length === 0) {
    issues.push({
      id: 'seo.complete',
      category: 'SEO Metadata',
      severity: 'info',
      message: 'SEO titles, descriptions, and Open Graph settings look complete.'
    });
  }

  return {
    category: 'SEO Metadata',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats: {
      pagesChecked: publishedPages.length,
      cmsTemplatePagesChecked: cmsTemplatePages.length,
      missingTitle: missingTitle.length,
      missingDescription: missingDescription.length,
      duplicateTitleGroups: duplicateTitles.length,
      duplicateDescriptionGroups: duplicateDescriptions.length
    }
  };
}

// --- Page Structure Validation ---
function validatePageStructure(pages: DesignerData['pages']): CategoryResult {
  const issues: ValidationIssue[] = [];
  const totalPages = pages.length;
  const hasHomePage = pages.some(p => p.isHomePage);

  if (totalPages === 0) {
    issues.push({
      id: 'pages.no-pages',
      category: 'Page Structure',
      severity: 'error',
      message: 'No pages found in this project.',
      howToFix: 'Create at least one page in your project.'
    });
  } else {
    if (!hasHomePage) {
      issues.push({
        id: 'pages.no-home',
        category: 'Page Structure',
        severity: 'warning',
        message: 'No home page detected.',
        howToFix: 'Set one of your pages as the home page.'
      });
    }

    if (totalPages < 2) {
      issues.push({
        id: 'pages.minimal-structure',
        category: 'Page Structure',
        severity: 'info',
        message: 'Consider adding more pages for a complete website structure.'
      });
    }
  }

  if (issues.length === 0) {
    issues.push({
      id: 'pages.structure-good',
      category: 'Page Structure',
      severity: 'info',
      message: 'Page structure looks good.'
    });
  }

  return {
    category: 'Page Structure',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats: { totalPages, hasHomePage }
  };
}

// --- Designer Assets Validation (metadata only) ---
function validateDesignerAssets(assets: DesignerData['assets']): CategoryResult {
  const issues: ValidationIssue[] = [];
  const totalAssets = assets.length;
  const misnamedAssets: string[] = [];

  for (const asset of assets) {
    if (asset.name && /\s/.test(asset.name)) {
      misnamedAssets.push(asset.name);
    }
  }

  if (misnamedAssets.length > 0) {
    issues.push({
      id: 'assets.naming-conventions',
      category: 'Assets',
      severity: 'warning',
      message: `${misnamedAssets.length} assets don't follow naming conventions.`,
      details: { sample: misnamedAssets.slice(0, 5) },
      howToFix: 'Use descriptive, SEO-friendly names: "hero-image.webp" not "Hero Image.JPG"'
    });
  }

  return {
    category: 'Assets',
    passed: issues.filter(i => i.severity === 'error').length === 0,
    issues,
    stats: { totalAssets }
  };
}

// --- Helper Functions ---

/**
 * POST /api/validate accepts arbitrary JSON, so array elements may be primitives.
 * The `in` operator throws on non-objects; guard before using it.
 */
function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null;
}

function isValidTitleCase(name: string): boolean {
  if (!name || /[_-]/.test(name)) return false;
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return false;
  return parts.every(p => /^[A-Z][A-Za-z0-9]*$/.test(p));
}

function isValidVariableName(name: string): boolean {
  // Allow grouping with "/" (e.g., "Typography/Body Font"). Enforce Title Case per segment.
  // Allow numeric-only tokens for ramps (e.g., "Primary 100"). Disallow "_" and "-".
  if (!name || /[_-]/.test(name)) return false;
  const segments = name.split('/');
  if (segments.length === 0) return false;

  return segments.every(segment => {
    const seg = segment.trim();
    if (!seg) return false;
    const parts = seg.split(/\s+/);
    if (parts.length === 0) return false;

    return parts.every(p =>
      /^[0-9]+$/.test(p) || // e.g., "100"
      /^[A-Z][A-Za-z0-9]*$/.test(p) || // e.g., "Primary", "XLarge"
      /^[0-9]+[A-Z][A-Za-z0-9]*$/.test(p) // e.g., "2XLarge", "4K"
    );
  });
}

function isValidClassName(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed) return false;

  const CSS_UNIT_SUFFIXES = new Set([
    // Common length units
    'px', 'rem', 'em', 'ch', 'ex', 'vw', 'vh', 'vmin', 'vmax', 'vi', 'vb',
    'svw', 'svh', 'lvw', 'lvh', 'dvw', 'dvh', 'lh', 'rlh',
    'cm', 'mm', 'q', 'in', 'pt', 'pc',
    // Common grid/time/angle/resolution units (still "literal values" in names)
    'fr', 'ms', 's', 'deg', 'rad', 'grad', 'turn', 'dpi', 'dpcm', 'dppx'
  ]);

  const hasDisallowedUnitValue = (token: string) => {
    const segments = token.split(/[-_]/).filter(Boolean);
    for (const seg of segments) {
      const m = seg.match(/^(\d+(?:\.\d+)?)([a-z]+)$/i);
      if (!m) continue;
      const unit = m[2].toLowerCase();
      if (CSS_UNIT_SUFFIXES.has(unit)) return true; // e.g., "30px", "2rem"
    }
    return false;
  };

  // Webflow style selectors can include multiple "combo classes" separated by spaces.
  // We accept common naming formats called out in submission guidelines:
  // Default (words), Snake/Kebab/BEM, PascalCase, and camelCase.
  const tokens = trimmed.split(/\s+/);

  return tokens.every(token => {
    if (!token) return false;
    if (hasDisallowedUnitValue(token)) return false;
    // Numbers and numeric-leading modifiers (e.g., "30", "3rd", "2XLarge")
    if (/^[0-9]+$/.test(token)) return true;
    if (/^[0-9]+[A-Za-z][A-Za-z0-9]*$/.test(token)) return true;

    // Snake/Kebab/BEM-style tokens (lowercase with -/_)
    if (/^[a-z][a-z0-9_-]*$/.test(token)) return true;

    // Title/Pascal/Acronym tokens (uppercase-leading, alphanumeric)
    if (/^[A-Z][A-Za-z0-9]*$/.test(token)) return true;

    // camelCase tokens
    if (/^[a-z][A-Za-z0-9]*$/.test(token)) return true;

    return false;
  });
}
