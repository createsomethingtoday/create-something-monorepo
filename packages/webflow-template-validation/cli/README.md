# wf-template-validate

Creator CLI for the Webflow Way template validator. It signs in to Webflow's remote MCP server, reads a template site's Designer data without the Designer open, runs the same validation worker the Template Validator app uses, and can record the result for the Marketplace submission form.

Status: not published to npm. Creators install the package that the validation worker serves.

## Install

Node 20 or later.

```sh
npm install -g https://validation-worker.createsomething.workers.dev/cli/wf-template-validate.tgz
wf-template-validate --version
```

Run the same command again to update. To remove the CLI: `npm uninstall -g @create-something/webflow-template-validation-cli`.

`scripts/pack.mjs` builds that package (`dist/cli.js` and a `package.json` with no scripts and no dependencies) into `../worker/public/cli/`, which the worker serves as a static asset. Wrangler runs the script before `dev` and `deploy` (`build.command` in `worker/wrangler.jsonc`), so each worker deploy ships the CLI built from the same commit. The Asset Dashboard Validation page, the template submission form, and the submission guidelines show this install command.

## Run from the monorepo

```sh
pnpm --filter @create-something/webflow-template-validation-cli build
node packages/webflow-template-validation/cli/dist/cli.js --help
```

`build` bundles `src/cli.ts` and its relative imports (including `spike/headless-collector/` and the shared worker and extension modules it uses) into one ESM file, `dist/cli.js`, with no runtime dependencies. To put `wf-template-validate` on your PATH:

```sh
cd packages/webflow-template-validation/cli
pnpm link --global
wf-template-validate --help
```

`pnpm --filter @create-something/webflow-template-validation-cli check` runs `tsc --noEmit`.

## Commands

### `login`

Runs OAuth 2.1 authorization code + PKCE (S256) against `https://mcp.webflow.com/mcp`. The first run registers a public client through dynamic client registration and caches the client id. The CLI prints a consent URL and listens on `http://localhost:8976/callback`.

On the consent page, Webflow shows a workspace and site picker. Choose the workspace that owns the template and select only the template site you will submit. The CLI can read only what you select there. To change the selection, run `logout`, then `login` again.

The token is stored with mode 0600 at `~/.config/webflow-template-cli/mcp-token.json`. Access tokens last about 1 hour; the CLI refreshes them with the stored refresh token. Tokens and client ids are never printed.

Environment overrides: `WEBFLOW_MCP_URL`, `WEBFLOW_MCP_CALLBACK_PORT`, `WEBFLOW_MCP_CLIENT_ID` (use a Webflow-issued client id instead of registering one), `WEBFLOW_MCP_SCOPE`.

### `logout`

Deletes the token file only. The cached client registration (`~/.config/webflow-template-cli/mcp-client.json`) stays, so the next `login` does not register a new client.

### `sites [--json]`

Lists the sites the stored token can read, with id and name. Use the id as `--site` for `validate`.

### `validate <https://<site>.webflow.io> [options]`

| Option | Meaning |
| --- | --- |
| `--site <siteId>` | Read Designer data for this site through MCP. With a stored token this turns on `--designer-source mcp`. Without a token the CLI stops and tells you to run `login`. |
| `--page <pageId>` | Page for the canvas checks (heading order, image alt text), the headless stand-in for the page open in the Validator app. Default: the home page. |
| `--designer-source mcp` | Explicit form of the default above. Needs `--site`. |
| `--no-record` | Run everything, but do not record the result with the worker. |
| `--checks <list>` | Published-site checks: any of `assets,content,accessibility`. Default: all. |
| `--worker <base-url>` | Validation worker. Default `https://validation-worker.createsomething.workers.dev`. |
| `--timeout <seconds>` | Worker job timeout. Default 480. |
| `--json` | Machine-readable output. |

Exit codes: `0` no blockers, `1` one or more blockers, `2` network, worker, login, or argument failure. A blocker is any `error` issue or any issue with `details.policy` (for example `ix2-rejected`), the same rule as the extension. A category that the worker marks as failed without an error (the canvas checks fail on warnings) also gives exit 1, because the submission form needs every category to pass. Exit 2 also covers a worker result with no categories, and a record that the worker did not confirm (stored, site access verified, and read back). Exit 2 also covers an incomplete run: the GSAP crawl came back unavailable or the recording step failed, so a clean worker result is not reported as a pass.

What runs:

- Without `--site`: the worker's published-site checks (assets, content, accessibility, interactions and IX2 policy, custom code) on the homepage plus up to 50 discovered pages, and the GSAP crawl worker. Nothing is recorded.
- With `--site`: the published-site checks run on the home page and every published page in the Designer page list (no drafts, no CMS template pages), the same list the Validator app sends. Page discovery is not used, because it finds only pages that the home page links to. The worker also reads a sample of CMS item pages (up to 3 for each collection, 15 in one run) that the checked pages link to, and gives them the same checks: only an item page shows the images, the SEO fields and the Open Graph image of a CMS template page. The output line `Pages:` gives the number, and `CMS item pages read:` names them. The sample is the same on each run while the site's links do not change. A finding on an item page usually comes from the CMS template page, so correct every item of that collection. A defect in one item's own content can be outside the sample. The run also includes the worker's Designer checks (variables, modes, components, styles, required pages, page structure, SEO metadata) on data collected through MCP, and the Validator app's canvas checks on one page (`--page`, default the home page). The canvas checks read that page's element tree with `data_element_tool` (saved Designer state, including unpublished changes; no Designer needed) and apply the app's rules: the first heading is H1, no heading level is skipped, every image has alt text. Like the app, they do not look inside component instances. If the tree cannot be read in full, the run is incomplete (exit 2) and is not recorded. After a completed async run, the CLI posts the result to `POST /app-validator/submit` with `oauth_site_access` evidence (the access token) unless `--no-record` is set. The worker verifies the token can read `--site` and stores a SHA-256 of the token, not the token.

### Thumbnails after `validate` (on by default from 0.3.7)

`validate` makes the thumbnail options when the run ends with exit code 0. It is the `thumbnails` command below: a Chrome on this computer, files in a local folder, nothing uploaded, and no run on the thumbnail service (it takes no run from the limit of the form and the dashboard). `--no-thumbnails` turns it off for one run. `WF_TEMPLATE_VALIDATE_THUMBNAILS=off` turns it off for each run on this computer. `--thumbnails` and `WF_TEMPLATE_VALIDATE_THUMBNAILS=on` turn it on when the setting or the default is off. The thumbnails never change the exit code of `validate`. With `--json`, the result is the `thumbnails` key of the one JSON document.

The default with no flag and no setting is `THUMBNAILS_AFTER_VALIDATE_DEFAULT` in `src/thumbnails/after-validate.ts`. It is `true`.

### `thumbnails <https://<site>.webflow.io> [--out <folder>] [--chrome <path>] [--json]`

Makes thumbnail options for your listing from your published template site and writes them to a folder on your computer.

```bash
wf-template-validate thumbnails https://your-template.webflow.io
```

- You get up to 8 files: a main image and a hover image in up to 4 styles. Full bleed: the screenshot fills the image. Framed: the screenshot is a card on a tone of your page background, on your accent colour (only if your site has one), or on a gradient of your colours.
- Each file is WebP, exactly 750 x 995 and at most 300 KB. These are the limits of the submission form.
- Nothing is added to the screenshot: no name, label, badge, logo or text. The hover image shows a later section of the same page.
- The folder also has an `index.html` page. Open it in a browser to see the options next to each other.
- The command uploads nothing and changes nothing on your listing. These files are a preview. To use these options, choose them in the submission form or in the Asset Dashboard: you cannot upload a file of your own there.
- The command needs Google Chrome, Microsoft Edge, Chromium or Brave on your computer. It does not download a browser. If it cannot find one, give the program with `--chrome <path>` or the `CHROME_PATH` variable.
- A warning on a file means that your page holds an element in place while the page scrolls (for example a sticky image), and the element can show twice in that file. Look at each file with a warning before you use it.
- The files are suggestions. A reviewer still checks the thumbnail of your listing.

| Option | Meaning |
| --- | --- |
| `--out <folder>` | Folder for the files. Default: `./thumbnails-<site>`. Files with the same name are replaced. |
| `--chrome <path>` | The browser program to use. Default: found by its install path, or the `CHROME_PATH` variable. |
| `--json` | Machine-readable summary. |

Exit codes: `0` the files are written and each file passes the checks, `1` a file fails a check, `2` the run did not finish (no browser found, an address that is not `https://<site>.webflow.io`, a redirect to another address, or the time limit of 110 seconds).

The address must be the published `webflow.io` site. The command does not open a custom domain or a preview link, and it does not follow a redirect to another address. It needs no login.

## What `validate` proves, and what it does not

It proves:

- The published site and the Designer data the token can read pass or fail the same worker rules the Template Validator app runs.
- When a record succeeds with `evidence verified`, the holder of a Webflow OAuth token could read that site id at that time.

It does not prove:

- That a reviewer will approve the template. A pass covers the automated checks only. A reviewer also checks design quality, originality, the copy, the license of each asset, and that the pages agree with each other (for example the Licenses, Changelog and Instructions pages). The font check finds an uploaded font that the Licenses page does not name; it cannot read a license.
- That the submission gate is satisfied. The Marketplace submission form decides whether a recorded result counts, including whether it accepts CLI records with `oauth_site_access` evidence.
- That the creator owns the template. Site access is not ownership: anyone the site is shared with can read it.
- That the published URL belongs to `--site`. The CLI does not cross-check the `*.webflow.io` host against the site's short name; the worker records the published host it validated.
- Full Designer parity. MCP data differs from the Designer API in places (for example, breakpoint overrides and component flags). See `spike/headless-collector/README.md`.
- Anything when the async job falls back to `POST /validate`. That path does not run the Designer checks, so the CLI does not record it.
- Evidence on production until the worker's `oauth_site_access` support is deployed. Until then a record line reads `evidence NOT recorded`.

## Open policy items

- **Self-registered OAuth client.** `login` uses dynamic client registration on Webflow's production auth server, under the name "Webflow Template Validate CLI". There is no documented way to delete a registered client and no documented DCR policy. Before creators use this, the MCP owners should decide between a Webflow-issued client id (`WEBFLOW_MCP_CLIENT_ID`) and per-install registration.
- **Shared production workers.** `validate` calls the production validation worker and the GSAP crawl worker with no authentication. The validation worker limits one network address to 10 validation starts per minute (a strict count in a Durable Object). The GSAP crawl worker has the same limit in its code, behind the variable `GSAP_START_LIMIT_MODE` (`off`, `shadow`, `on`). The committed value is `on`: the worker refuses a start over the limit with HTTP 429 and `Retry-After: 60` (`shadow` counts and logs such a start, and refuses none). A server caller that sends the caller key is not counted, because many people reach the worker through one server address. A server caller with no key shares one count with each other such caller.
- **Token as evidence.** The record step sends the creator's access token to the validation worker so it can verify site access. That needs Security review before external use.
- **Consent scope.** The consent screen is the "Webflow MCP Bridge App" with a fixed scope list that includes write scopes. The CLI only reads, but the token can write.

## Layout

- `src/cli.ts`: command dispatch, report formatting, record step.
- `src/decisions.ts`: issue buckets, `--checks` parsing, when a result may be recorded, and exit codes.
- `src/worker-client.ts`, `src/gsap-client.ts`: validation worker and GSAP crawl worker clients.
- `src/thumbnails/command.ts`: the `thumbnails` command (folder, local page, printed summary). `src/thumbnails/chrome.ts`: finds an installed Chromium browser and talks to it over the DevTools pipe; the CLI has no browser library and downloads no browser. The capture, layout, checks and warnings are the core of the reviewer tool, imported by relative path from `packages/webflow-template-review-mcp/src/thumbnail-options.ts` and `thumbnail-options-capture.ts` (one implementation for both). A change to those two files changes this command; this package's CI does not run for a change there.
- `test/`: offline Vitest suites (`pnpm --filter @create-something/webflow-template-validation-cli test`). No network calls; the login tests use a temporary home directory. CI runs them, with the extension's tests, in `.github/workflows/webflow-template-validation.yml`.
- `src/mcp/login.ts`: PKCE login, token storage, refresh, logout.
- `src/mcp/client.ts`: minimal MCP Streamable HTTP client. `spike/mcp-client/client.ts` re-exports it for the headless collector.
- `src/mcp/call.ts`, `src/mcp/discover.ts`: diagnostic scripts from the spike. Not part of the bundle.
- Designer data comes from `spike/headless-collector/collect.ts` (canvas element tree: `canvas.ts`), and the extension's client-side enhancements (Style System, canvas checks, Page Structure, Variable Modes, summary totals) from `spike/headless-collector/enhance.ts`. Both are imported by relative path until they move into this package.


## What the worker records

The record request names the validation run (`jobId`). The worker does not store the result in the request. It takes the result of its own run, applies the same Designer enhancements the clients apply (Style System, canvas checks, Page Structure, Variable Modes, totals), and stores that. It refuses the record (HTTP 409) when the run is unknown, not complete, older than 30 minutes, not full in scope (every check, no limiting option, canvas data present), or for a host that is not a published address of the site the token can read. It also reads the site's page list from Webflow itself, with the same token, and refuses a run that did not check every published page. A page counts as checked only when the crawl loaded and analyzed it at the site's own address, and the run must start at the home page. The style guide and Webflow's utility pages without content (password, search, and the ecommerce flow pages) must be named but need not load. It also refuses a CLI below its minimum version (HTTP 426).

What stays under the client's control is the Designer data (styles, variables, components, page settings) and the canvas data that the CLI sends at the start of the run. The published-site checks, the browser check, and the list of pages to cover are the worker's own observations.

## Custom workers and the access token

Recording a result sends the stored Webflow access token to the validation worker as `oauth_site_access` evidence. The CLI only does this for the default production worker. With `--worker <base-url>` it validates but skips recording unless you also pass `--trust-worker`.
