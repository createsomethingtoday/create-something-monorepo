# Webflow Way Validator - Release Notes

## Version 1.3.16 - Webflow address for Validator requests

- The App sends its requests to a Webflow address, `webflow-asset-dashboard.webflow.io/tools/validator`. This is the Marketplace Validator Gateway on Webflow Cloud. It passes each request to the same Worker.
- No change to checks, findings, the score or the data sent to the Worker.
- The Validator script (the bridge snippet) keeps its address.
- Worker pairing: release this version only when both of these are true.
  - The Worker and the gateway have the shared gateway key. Without the key, all creators share one limit of 10 run starts each minute.
  - The gateway forwards the two routes that start a run, `/app-validator/review/start` and `/validate`. Since 2026-12-16 the gateway answers 404 for them. While that is so, this version cannot start a run.

---

## Version 1.3.15 - Custom code findings in the submitted run

- The report and the submitted run now hold the "Custom Code & Site Settings" category from the Worker. Before this version the App dropped it, so a custom-code error (font loading, schema markup, HTML Embed, external script, external stylesheet) showed in the Worker result and the CLI, and not in the run that the App submitted.
- No other change to checks or the score. No Worker change: every Worker that answers /api/validate with a custom code result works with this version.

---

## Version 1.3.14 - Panel design and usability

- One result block at the top of the report: the outcome, the error, warning and note counts, the score, and the next action. It replaces the report header, the outcome card, the four number tiles and the blocker card, which said the same thing three times.
- Categories with work to do come first and are open. Categories with no work are one closed line. A category with more than 10 findings shows the first 8, errors first, and a "Show more" button.
- Findings are rows, not cards. A location on the checked site shows as its page path.
- A run now shows its progress. Earlier builds showed the progress bar only while the Validator script was missing; a normal run showed a spinner.
- New empty state before the first run on a site, with the three steps to a result.
- The main button follows the state. With a report on screen, "Open Fix List" is the blue button and the run button reads "Run again". During script setup, "Copy Validator script" is the blue button.
- Finding badges use one word set in both tabs: Error, Warning, Note.
- "Validation scope" is one closed line; open it for the published URL, publish time and checks.
- Categories with no findings fold into one line ("11 categories with no findings").
- "Flag as incorrect" shows on the row in use (hover or keyboard focus).
- The status line says "Running the Validator..." during a run and goes back to the script state after it.
- The Options menu has two columns and fits the panel. "Current page only" was cut off before.
- Script setup: the four steps are one line, the snippet wraps, and "Rotate script token" is a quiet link.
- Disclosure arrows are drawn in CSS and the page declares UTF-8, so the arrows cannot show as broken characters.
- Small text is 11px (was 10px) and muted text meets WCAG AA contrast (4.5:1 or more; was 3.2:1 on the panel background).
- Fix List checkboxes work with the keyboard.
- No change to checks, findings, the score or the data sent to the Worker.

---

## Version 1.3.13 - Unused styles from a preview link

- Options has a new field, "Preview link (optional)". With the site's preview link, the unused styles check reads the same site data as "Clean up" in the Style selectors panel and reports the same list.
- Without the link, the check is the same as before: it compares the published pages and can find fewer styles.
- The link is sent with the run only. The extension does not save it.
- More than 10 unused styles is an error. 10 or fewer is a warning.

---

## Version 1.3.12 - Faster runs on large sites

- The Validator reads variables, components, styles and pages from the Designer eight at a time. Earlier builds read one item at a time, so a site with many components or styles spent most of the run on this step.
- The progress bar now moves during the read and says what is being read, for example "Reading components (120 of 377)...". Earlier builds stayed at 2% ("Preparing validation run...") until the read finished.
- The collected data and its order are unchanged, so checks and findings are the same.

---

## Version 1.3.11 - Run time in the report

- The Validator now measures how long each part of a run takes in the Designer (reading variables, components, styles and pages, the canvas checks, and the wait for the Worker) and how many items each step read.
- "Copy report" adds one "Run time" line with the total and each step, slowest first, so a slow run says where the time went.
- The same numbers go to the Worker with the submitted result (Worker 2.13.2 stores them). They are diagnostic only and do not affect the result.
- No change to checks or findings.

---

## Version 1.3.10 - Page names on every blocking finding

- Findings such as "Links promote the creator or other templates on 1 page(s)" now list the page and what was found on it (for example the link text and its destination) under "View affected page". Earlier builds dropped that detail for these checks, so the finding did not say where to look.
- The copied report lists the same pages.
- Pairs with Worker 2.13.1, which counts title and meta description lengths after decoding HTML entities (`&amp;`, `&#x27;`), so a 60-character title with an ampersand is no longer reported as 64.

---

## Version 1.3.9 - Shared client-side checks

- No change to checks, results, or the panel.
- Style System, canvas checks (heading order and image alt text on the current page), Page Structure, and Variable Modes now come from `shared/designer-enhancements.ts`, the same module the `wf-template-validate` CLI uses. The canvas rules moved into `evaluateCanvasAccessibility`; the extension still reads the canvas through the Designer API. A comparison of the old and new canvas logic on 20,000 generated pages found no differences.

---

## Version 1.3.8 - Per-site last run

- Restores the last report only for the site that produced it. The panel iframe shares one browser origin across every site a creator opens, so earlier builds could show the previous site's report (and its URL) when the Validator opened on a different site.
- Keeps the Fix List per site for the same reason, and clears the pre-1.3.8 global entries on first load.
- Says why a Worker request failed ("server responded 500", "request timed out", "network request blocked or offline") in the Validator script setup and Designer validation messages instead of a generic retry hint.

---

## Version 1.3.7 - Mixed variable-mode evidence

- Stats panel renders `responsiveModeSource: 'mixed'` results with both the breakpoint-bound and name-matched mode lists, instead of falling back to a name-based "Responsive names" boolean.

---

## Version 1.3.6 - Designer API 2.2 metadata

- Reads each class's real type (global, combo, tag, element, descendant) and origin (site or library) from the Designer instead of guessing from names; older Designer runtimes keep the previous behavior.
- Reads width, min-width, and max-width at every bounded breakpoint for responsive layout checks.
- Reports which variable modes are bound to a breakpoint instead of guessing from mode names.
- Reports library, code, and read-only components; skips nesting analysis for read-only components instead of failing on them.
- Surfaces breakpoint-collection failures as collection warnings instead of silently omitting the data.
- Pairs with the Worker update that excludes library-imported classes and components from naming checks, adds the `styles.element-scoped` and `styles.fixed-width-overflow` warnings, adds info notes for code and library components, and identifies responsive variable modes from breakpoint bindings. No new check blocks submission.

---

## Version 1.3.5 - Complete page diagnostics

- Includes issue IDs, fixes, locations, affected pages, and duplicate groups in submitted validation artifacts.
- Keeps unknown diagnostic fields out of submissions.
- Correctly normalizes schemeless validation domains that include an explicit port.
- Pairs with the Worker correction that ignores the non-routable Ecommerce SKU template during SEO checks.

---

## Version 1.3.4 - Page-specific validation details

- Shows the exact affected page names for missing, long, and duplicate SEO metadata findings.
- Includes affected pages and duplicate groups in copied support reports.
- Preserves the approved 1.3.3 Worker-only validation route and URL normalization behavior.
- Pairs with the Worker update that ignores the non-routable Ecommerce SKU template during SEO checks and retains bounded page diagnostics without persisting unknown detail fields.

---

## Version 1.2.1 - Contrast Check Removal

- Removed the unreliable automated color-contrast check.
- Ignore legacy color-contrast findings returned by an older worker while preserving all other accessibility issues.

---

## Version 1.0.0 - Initial Release

---

## New Features
*Provide a detailed summary of the new features for our review team to evaluate*

### 🎯 Error Checklist Tab with Progress Tracking
- **Interactive task management interface** for systematic error resolution
- **Persistent checkbox state** that saves progress between sessions using localStorage
- **Smart error synchronization** that automatically unchecks items when errors persist after refresh
- **Real-time progress tracking** with visual progress bar and completion percentage
- **Tabbed interface** with intelligent tab memory and navigation behavior

### 📊 Comprehensive Validation Engine
- **Multi-category validation** across Page Structure, SEO, Accessibility, Performance, and Design System
- **Designer-only validation** that works entirely within the Webflow Designer environment
- **Enhanced SEO validation** for all pages including title tags, meta descriptions, and Open Graph data
- **Detailed issue reporting** with severity levels (Error, Warning, Info)
- **Collapsible detail sections** for each validation issue with specific fix instructions

### 🎨 Material Design 3 Inspired UI System
- **Webflow-aligned design tokens** matching the platform's visual language
- **Responsive layout** that adapts to different Designer panel sizes
- **Smooth animations and transitions** for enhanced user experience
- **Dark theme optimized** for extended use in the Designer environment

---

## Changes/Fixes
*List the specific changes and fixes being implemented in this version*

### Core Functionality
- ✅ Fixed Variable Modes false warnings by collecting modes with `collection.getAllVariableModes()`
- ✅ Treats unavailable mode data as an informational state instead of reporting zero modes
- ✅ Converted from URL-based to Designer-only validation approach
- ✅ Implemented proper TypeScript structure following Webflow extension guidelines
- ✅ Added comprehensive error handling and loading states
- ✅ Fixed checkbox synchronization to properly uncheck items when errors persist
- ✅ Corrected tab navigation behavior (Overview on new validation, preserve tab on refresh)
- ✅ Resolved explicit refresh flag timing issues for accurate error state management

### UI/UX Improvements
- ✅ Aligned checklist item spacing with Figma to Webflow app patterns
- ✅ Fixed error message and fix instruction alignment using controlled widths
- ✅ Removed unnecessary padding from category containers
- ✅ Implemented consistent 8px margins for checklist items
- ✅ Refined checkbox styling to match Webflow's 12x12px design standard

---

## Improvements
*Outline the new functionalities and enhancements introduced with this version*

### Performance Enhancements
- **Efficient data collection** using Webflow's native Designer APIs
- **Optimized rendering** with minimal DOM manipulation
- **Smart caching** of validation results during session
- **Debounced validation triggers** to prevent excessive API calls

### User Experience Enhancements
- **Intelligent tab behavior**: New validations open to Overview, refreshes preserve current tab
- **Immediate visual feedback** when checking/unchecking items
- **Comprehensive fix instructions** with step-by-step guidance
- **Progress persistence** across Designer sessions
- **Collapsible sections** for better information density management

### Developer Experience
- **Clean TypeScript architecture** with proper type definitions
- **Modular CSS structure** with consistent naming conventions
- **Comprehensive error logging** for debugging (removable in production)
- **Well-documented code** with clear function purposes and logic flow

---

## Resolution Notes
*Answer any review notes the review team previously brought up*

### Security Considerations
- ✅ **localStorage usage is limited to non-sensitive data** - Only stores error checkbox states and tab preferences
- ✅ **No JWT tokens or authentication data stored** - Following security best practices per user feedback
- ✅ **All API communications use HTTPS** - Ensuring secure data transmission

### Design Alignment
- ✅ **Matches Figma to Webflow app patterns** - Studied and implemented exact spacing, sizing, and interaction patterns from the reference bundle
- ✅ **Consistent with Webflow design system** - Uses platform-standard colors, typography, and component styles
- ✅ **Responsive design implemented** - Works seamlessly across different Designer panel configurations

### Validation Accuracy
- ✅ **Comprehensive SEO checks** for all pages, not just the current page
- ✅ **Smart error detection** that identifies actual issues vs. false positives
- ✅ **Template-specific validation** for required pages like Style Guide and License
- ✅ **Homepage verification** included in page structure validation

### Future Considerations
- Extension is architected to easily add new validation categories
- Code structure supports internationalization if needed
- API endpoint can be updated for different environments
- Validation rules can be customized per project type

---

## Technical Specifications

### Stack
- **Language**: TypeScript
- **Framework**: Vanilla JS (Webflow Designer Extension SDK)
- **Styling**: CSS with Webflow Design Tokens
- **Build**: TypeScript Compiler + Webflow Extension Bundler

### Browser Compatibility
- Chrome (primary)
- Edge (Chromium-based)
- Safari (with Webflow Designer support)
- Firefox (with Webflow Designer support)

### Dependencies
- TypeScript (development only)
- No runtime dependencies

### File Structure
```
extension/
├── public/
│   ├── index.html      # Extension UI structure
│   ├── index.js        # Compiled JavaScript
│   └── styles.css      # Component styling
├── src/
│   └── index.ts        # Main TypeScript source
├── package.json        # Project configuration
├── tsconfig.json       # TypeScript configuration
└── webflow.json        # Extension manifest
```

---

## Testing Checklist

### Functionality Testing
- [x] Validate This Project button triggers validation
- [x] Refresh Validation preserves current tab
- [x] Checkboxes persist between sessions
- [x] Errors uncheck when persisting after refresh
- [x] All validation categories report correctly
- [x] Collapsible sections expand/collapse properly

### UI/UX Testing
- [x] Tab switching works smoothly
- [x] Progress bar updates accurately
- [x] Responsive design on different screen sizes
- [x] Dark theme displays correctly
- [x] Hover states and transitions work
- [x] Loading states display properly

### Edge Cases
- [x] Empty project validation
- [x] Large projects with many pages
- [x] Projects with no errors
- [x] Network error handling
- [x] localStorage quota exceeded handling
- [x] Rapid clicking prevention

---

## Known Issues
- Console logging present for debugging (can be removed for production)
- Some browser extensions may interfere with localStorage
- Very large projects (100+ pages) may experience slight delay

---

## Support & Documentation
- User Guide: `USER_GUIDE.md`
- Technical Documentation: Inline code comments
- Issue Reporting: Via development team

---

*Release Date: September 2024*
*Version: 1.0.0*
*Status: Ready for Review*
