# Webflow App Review MCP

Remote MCP server for Webflow App Review workflows and the Airtable-backed Webflow Governance & Transparency database.

## Scope

- Base: `appMoIgXMTTTNIc3p`
- Tables:
  - `👛Assets` (`tblRwzpWoLgE9MrUm`)
  - `🖌️Asset Versions` (`tblHxZ2hgSFLZxsZu`)
  - `App Review Governance Findings` (`AIRTABLE_GOVERNANCE_FINDINGS_TABLE_ID` when provisioned)
- Data policy:
  - apps-only filtering (`Capabilities`, `Client ID`, `APP ID`, `Visibility`)
  - read/write for approved fields
  - computed/lookup fields are read-only
  - governance findings are the structured backlog for cross-app policy/docs/platform gaps; they do not mutate official app review decisions

## Auth

The Worker has two deliberately separate authentication surfaces:

- `/mcp` and `/sse` retain the shared bearer boundary for existing Hub and
  Dify integrations. `MCP_API_KEY` remains required for these paths.
- `/access/mcp` and `/access/sse` are reserved for the Webflow-owned Cloud
  adapter. Cloudflare Access Managed OAuth sends users through Webflow Okta,
  then adds a signed `Cf-Access-Jwt-Assertion` for the origin request.

The Access assertion is verified against the exact
`https://webflow.cloudflareaccess.com` issuer, the dedicated App Review Access
application audience, RS256, expiry, and the `type=app` claim. The Worker then
applies the App Review email allowlist and maps a known email to the canonical
account in `REVIEWER_DIRECTORY_JSON`. It does not trust an opaque Managed OAuth
bearer or an unsigned forwarded-email header.

The dedicated audience is intentionally empty until the Webflow Cloud hostname
and Okta-backed Access application are provisioned. Until then,
`/access/mcp` fails closed with `503 MISCONFIGURED`; the existing `/mcp` route
continues to provide the rollback path.

## Access profiles

The Cloudflare Access paths choose which tools a caller gets.

| Path | Profile | Tools |
| --- | --- | --- |
| `/access/mcp`, `/access/sse` | `reviewer` | all |
| `/access/bot-read/mcp` | `bot-read` | read |
| `/access/bot-draft/mcp` | `bot-draft` | read, the verify console script, draft feedback |
| `/access/bot-decide/mcp` | `bot-decide` | as `bot-draft`, plus propose, run, read proposals |

**The stdio entry (`src/index.ts`) runs with the `reviewer` profile: all tools and no mask. It is for a person's local use. Never start it for a bot.**

**The legacy `/mcp` and `/sse` paths with the shared token give the full `reviewer` profile: every tool, no mask and no bot mark in the call record. A bot must never hold that token.** A tool with no class in `src/profiles.ts` is refused for every bot profile. Access props that hold no profile run as `bot-read`, never as `reviewer`.

**Before a bot can connect, a person must set up:**

1. A Cloudflare Access policy with Service Auth for the app, so a service token can pass.
2. One service token for each bot, never shared between bots.
3. `BOT_SERVICE_TOKENS`: a map from each token's client id to the bot name, the highest profile it may use, and the reviewer account it acts for.
4. The entry of that reviewer in `REVIEWER_DIRECTORY_JSON` (the `onBehalfOf` account), because the bot's decisions run under that reviewer's name.
5. The `TELEMETRY_DB` binding. Without it every bot path answers 503 `AUDIT_UNAVAILABLE`: a bot never runs without a call record. The Worker creates the D1 tables `app_review_bot_audit` and `app_review_bot_drafts` on first use.

A session keeps the profile, identity, account, bot name and `onBehalfOf` account it started with. A request that resolves to another one answers 403 `SESSION_PROFILE_MISMATCH`. The check fails closed: a request that names an existing session whose stored props cannot be read (nothing stored, a read that fails, or no profile in them) gets the same 403. A request with no session id starts a new session and is not affected. The session id is read from the `Mcp-Session-Id` header and from the `sessionId` query parameter, for every Access path form, with the transport taken from the path (`sse` or `mcp` segment); every id the request carries is checked, and a request that names a session id on a path with no transport is refused.

**Call record.** Under a bot profile every tool call that runs writes a row to `app_review_bot_audit` (id, time, actor, profile, tool, tool class, every version, asset and proposal id in the arguments, a SHA-256 of the arguments, outcome, error code) and waits for the write BEFORE the tool runs. If the write fails the tool does not run and the answer is `AUDIT_WRITE_FAILED`. The arguments themselves are never stored. The outcome (`started`, then `ok`, `error` or `refused`) is updated after the tool; a failed update is logged and does not hide the result. Each line that `app_review_execute_proposal` runs writes its own row first (action, version id, approver, proposal id); a failed write stops that line and every later one (`skipped_audit_failed`). The `app_review_session` tool is recorded like every other tool: for a bot it does not run without its row, and it counts toward the rate limit. A resource read by a bot (`resource:<uri or name>`, class `read`) is recorded the same way, before the read, and refused when the row cannot be written. Each id string in a row is cut at 64 characters and the list at 50 ids. One bot account may make 120 tool calls in any 60 seconds (counted from the rows, over every profile of that bot); the next call answers `RATE_LIMITED` and runs nothing. A count that cannot be read answers `AUDIT_WRITE_FAILED`. A bot call that never reaches a tool also writes a row, outcome `refused`: a tool the profile does not register (`TOOL_NOT_IN_PROFILE`) and arguments that fail the schema (`INVALID_ARGUMENTS`), with the tool name cut at 64 characters; these rows count toward the rate limit. The record of a refused call is best effort: when its insert fails, the error is logged and that refused call has no row (the call did not run). The hook wraps the SDK `tools/call` handler and reads the SDK's error text, so a change of that text in an SDK update stops these rows (a test fails then). A request that fails the SDK's own request check (no tool name) is not recorded. Under a bot profile `app_review_search_tickets` searches the review tickets only; `scope: "all"` is ignored and the answer says so (`scope_note`).

**Legacy paths.** Set `LEGACY_TOKEN_PATHS=off` to make the Worker answer 404 on `/mcp` and `/sse` (the shared-token paths). Unset keeps today's behavior.

**Mask.** Answers to a bot profile (and to the reviewer when `MASK_CREDENTIALS_FOR_REVIEWERS=1`) never hold the credentials field. Free-text values are also scanned for `label: value` and `label=value` forms (`password`, `pin`, `api key`, `token`, `secret`, `otp`, and similar) and the value is replaced by `[masked]`. The mask also covers keys such as `credential`, `testCredentials` and `credentialsNote`, strings that are JSON, `structuredContent`, resource text, and free text that is not JSON. **This is a pattern mask and it cannot find every credential in free text.** It covers labels with markup around them (`**Password:** X`, `<b>password:</b> X`), table rows (a label cell and its value, and a header cell with the value in the same column of the next row), a label alone on a line with the value on the next, `pass is X`, `pw X`, `password for the test account: X`, camel-case and compound labels (`adminPassword: X`, `test_password=X`, `userPass: X`, `apiToken: X`), a label with words in parentheses, a dash or an arrow (`Password (admin): X`, `Password - X`, `password -> X`, `password was X`; a plain word after `is` or `was` such as `stored`, `saved`, `kept`, `shown`, `visible`, `hidden`, `shared`, `used`, `checked`, `logged`, `exposed`, `sent`, `known`, `given` or `entered` is not a value: `no password is stored` stays), `password | X` at the end of a line, a password label and a token of 6 or more characters with a digit or a symbol and no separator (`password X`, `Passcode 482913`), `passphrase`, `pass phrase`, `pass code`, `passkey`, `security answer`, `access code`, `recovery code`, `backup code(s)` and `p/w` (read as password labels), a tab between a password label and the value (`Password<TAB>X`), `client secret X` (no separator, 8 or more characters with a digit), `token X`, `secret X` and `api key X` (no separator, 16 or more characters with a digit), the value of `<input type="password" value="X">` in either order of the attributes, `AccountKey=X` in a connection string, the same word in French, Spanish (also `clave`), German, Portuguese, Dutch, Swedish, Norwegian, Italian, Polish, Turkish, Russian, Japanese, Chinese and Korean, with up to three more words before the separator (`contraseña de prueba: X`, `mot de passe de test: X`), query strings (`?auth=`, `&token=`, `&key=`, `&secret=`, `&password=`, `&access_token=`, `&api_key=` with 8 or more characters; `sig`, `signature`, `X-Amz-Signature` and `X-Goog-Signature` with 16 or more), environment-style names (`STRIPE_SECRET_KEY=X`), URL user information (also with an empty user, `redis://:X@host`), `curl -u user:X` and `--user user:X`, `Cookie:` and `Set-Cookie:` header values, `Authorization` and `Bearer` values, JSON Web Tokens, tokens with a known prefix (`sk-`, `sk_live_`, `ghp_`, `xoxb-`, `whsec_`, `shpat_`, `AKIA...`, AWS temporary `ASIA` and 16 upper-case letters or digits, PyPI `pypi-` with 50 or more characters, Docker `dckr_pat_` with 20 or more, `ya29.`, `SG.`, `npm_`, `glpat-`, `hf_`, `dop_v1_`, Figma `figd_` with 40 or more characters, Atlassian `ATATT` with 50 or more base64url characters, GitLab runner `glrt-` with 20 or more, and others; also Airtable `pat<14>.<64 hex>`, Notion `secret_` and `ntn_` with 40 or more characters, Linear `lin_api_`, Twilio `SK<32 hex>`, Mailgun `key-<32 hex>` and a Discord bot token of three dot-separated parts of 24, 6 and 27 or more characters), the labels `PIN code`, `TOTP secret`, `TOTP seed`, `2FA secret`, `2FA seed`, `2FA code`, `OTP`, `MFA code` and `backup code` with a separator and a value of 4 or more characters, the secret after a comma in `Credentials: user@host, X`, Slack webhook addresses, private key blocks, a `user / X` line after a line that says login, credentials, account or test user, and a pair `(user@host / X)` or `user@host | X` after a line or a label that says credentials, demo, login, account or test. JSON keys are masked by substring: a key that holds `password`, `passwd`, `passphrase`, `secret`, `token`, `apikey`, `privatekey` or `credential` (separators ignored), except keys that end in a descriptor such as `type`, `endpoint`, `url`, `expiry`, `count`, `policy` or `required` (`tokenType`, `passwordPolicy`). The keys `authorization`, `cookie`, `set-cookie` and `_authToken` are masked too, and so is a string under `pass` unless it reads as a flag or a result (`yes`, `no`, `failed`). A password label hides the rest of the line when the rest is 60 characters or less, so a password of several words goes whole. **Known misses:** a credential with no label and no known shape; a password longer than one word on a line whose rest is over 60 characters (only the first word goes); a label in a language not listed above, or one this list lacks; a password label and a token of letters only with no separator (`password hunter`); `token`, `secret` or `api key` and a token with no separator that is under 16 characters or holds no digit; a tab after a label that is not a password label; a password `<input>` tag over 1000 characters, or one written with HTML entities; a comma pair whose user has no at sign (`credentials: admin, X`); a Discord token whose parts have other lengths; a code or seed label with a value under 4 characters or no `:` or `=` (`the OTP is 123456`); a pair with no at sign in the user, or with no intro word on its line or the line before; a `password | X` line with a table rule under it (read as a table header); a secret split over lines other than the label-then-value forms above; an HTML table (only Markdown tables are read); a table header that is not on the line before the value row; a value in prose (`the code is hunter2`); a label written with letters swapped for look-alike characters; a query key not in the list; a signed-URL value under 16 characters; a token that begins with `figd_`, `ATATT` or `glrt-` and is shorter than the lengths above; a `pass phrase` or `security answer` with no separator (`the security answer is X` is read, `security answer X` is not). A thrown handler error under a bot profile passes the same mask (message, stack and details) and keeps its type and code. A bot profile gets no prompts.

**Bot identity.** A bot signs in with an Access service token. Set `BOT_SERVICE_TOKENS` to JSON of the form `{ "<token client id>": { "bot": "name", "profile": "bot-read|bot-draft|bot-decide", "onBehalfOf": "<reviewer account id>" } }`. The bot name has no `#`, `:` or white space and is at most 40 characters; an entry with another name is dropped. The token may use its own bot path or a lower one, never the reviewer path. A service token that is not in the map is refused; unset means no bot identity exists. `app_review_session` shows `identity`, `botName` and `onBehalfOf` (an account id that holds an email is shown as `acct_` and 12 hex); it never shows a bot the email or name of the reviewer it acts for. The call record names the actor `bot:<name>#<profile>`.

**Proposals.** Under `bot-decide` a bot cannot call a decision tool. It calls `app_review_propose_decisions` with lines of approve, request-changes or reject (each with the exact tool arguments and the review status it saw). The server stores a line only for a version that is waiting for review or in review, with the status it reads itself, and refuses a note or argument that holds a credential. A bot sees and runs only the proposals its own account made. A person on the `reviewer` profile reads the proposal with `app_review_get_proposal` (every line in full, with `items_hash`) and calls `app_review_approve_proposal` with that hash, `lines` (required, every line by number; there is no "all lines" default) and `confirm_line_count` (must equal the number of entries in `lines`, else `APPROVAL_COUNT_MISMATCH`), within 72 hours; a bot identity is refused. The record keeps `self_approved` when the approver's account made the proposal, and `approver_is_on_behalf_of` when the approver's account is the `onBehalfOf` account of the bot that made it. A bot that reads a proposal gets the approver's account id, never the approver's email (an account id that holds an `@`, such as the fallback `oauth:<email>`, is shown to a bot as `acct_` plus the first 12 hex characters of its SHA-256; the stored value is unchanged), and `app_review_list_proposals` picks a bot's own proposals in the query, before the limit.

**The listing step in a line.** A line can also hold `app_review_set_listing_private_approved` (the one listing change a proposal can carry). When the line is stored the server reads the live listing and runs every check of that tool except the write, so a line exists only for a start state the server read and the step allows; with no `MARKETPLACE_ADMIN_API_KEY` no such line is stored. The server stores the listing it read in the line (profile id, status, visibility, resource type, the app id the listing is for, name, slug) with the asset id and the app name on the Airtable asset, and sets `mrp_id` and `expected_listing` in the arguments from that read: the `items_hash` covers it, `app_review_get_proposal` shows it with the state the run sets, and the run writes to no other listing. The name, the slug and the app name are text of the developer: they are cut to 120 characters (`text_cut` names the ones that were cut) and shown under `untrusted_text`, the app name on the asset next to the name of the listing, so a person can see when the two are not the same app. `listing.names_match` says if the two names are the same text after Unicode folding, case and outer spaces; `false` means: look before you approve; `null` means that one of the two names is missing or blank, so there is nothing to compare: look then too. For a bot the server stores no line when that text looks like a credential (`PROPOSAL_HOLDS_CREDENTIAL`). The run calls the tool under the approver's name, and the tool reads the listing again: a listing that moved since the approval, that no longer belongs to the asset, or whose name, slug or app (or the asset of the version, or the app name on that asset) is no longer what the line stored, is not written (`LIVE_LISTING_CONFLICT`, `LIVE_LISTING_STATE_NOT_ALLOWED` or `LIVE_LISTING_ASSET_MISMATCH` in the line result). A line of the listing step runs only when its call record can be written, for a reviewer session too: the row holds the account that ran the line and the account that approved it, because the write leaves no other trace in the review records. In a reviewer session a record that cannot be written stops the listing lines only; decision lines run as before. A direct call of the tool by a reviewer, outside a proposal, leaves no row, like every reviewer tool. When the write was sent and the route did not confirm it (a 5xx answer, a network error, an answer that is not the listing), the line result is `write_unconfirmed` and not `error`: the tool reads the listing once more, and the message says if the listing is changed, was not changed at the time of that read, or could not be read (`LIVE_LISTING_WRITE_UNCONFIRMED`, with `listing_changed` = `yes`, `not_at_read` or `unknown`). It never says that the listing is unchanged: a write that the route still holds can land after the read. An answer of 401, 403, 404 or 429 stays a plain error, on the assumption that the route gives those before it changes anything. Such a line sends no text, so it holds no drafts and no review feedback, and it does not hold the bot's draft (`PROPOSAL_PENDING`). A proposal holds at most 5 of these lines (the listing route allows 30 calls a minute; a line costs one call when it is stored and two when it runs, three when the write is not confirmed). One version has one line in a proposal, so the listing step and a decision for the same version go in two proposals. The route has no compare-and-set: between the read and the write of one run there is a short window in which another change to the listing is overwritten, as with `app_review_set_live_listing`.

**Feedback drafts in a line.** When a line is stored the server reads the draft comments of the version and stores their ids, edit times and text in the line, so the `items_hash` covers them and `app_review_get_proposal` shows them as `untrusted_text`. A bot does not need to pass `expected_drafts`; if it does and it differs from what the server read, the proposal is refused (`PROPOSAL_DRAFTS_MISMATCH`). When the line runs, the drafts are read again; a draft added, edited or removed since makes the line `skipped_drafts_changed` and nothing is released.

**Review feedback field in a line.** The server also reads the review feedback field of the version and stores its text and hash in the line (the `items_hash` covers it; `app_review_get_proposal` shows it as `untrusted_text.current_review_feedback`; for a bot, text that looks like a credential refuses the proposal with `PROPOSAL_HOLDS_CREDENTIAL`). When the line runs, the field is read again; other text makes the line `skipped_feedback_changed` (`REVIEW_FEEDBACK_CHANGED`) and nothing is written. The run of a line then waits on other stores (the drafts, the call record), and a reviewer can decide or edit in that time. So the decision tool reads the version once more right before it writes, inside a proposal line only: a review status or a feedback text that is no longer what the line was approved for makes the line `skipped_stale` (`REVIEW_STATUS_CHANGED`) or `skipped_feedback_changed`, and nothing is written. The record store has no conditional write, so the time between that read and the write stays open. A decision tool that a reviewer calls directly is unchanged. While a proposal that is `proposed` or `approved` (not expired), or that is running (status `executed` and its results not stored yet), holds a line for a version, `app_review_save_draft_feedback` under a bot profile answers `PROPOSAL_PENDING`. The lock on a run with no stored results ends by itself 30 minutes after the run started (`RUNNING_LOCK_MS`, from `executed_at`); `proposed` and `approved` have no such limit. If the results of a run cannot be stored, the error is logged with the proposal id only and the execute answer carries `results_not_stored: true` next to the `results`; the bot can save a draft again once the 30 minutes pass. A person can always save.

**What the approval gate proves.** The server cannot tell a person from an AI session that runs under that person's sign-in. The gate proves which account approved and which text the hash covered. It does not prove that a person read the text. The tool description tells the model to call it only on an explicit instruction from the person in the session, but that is an instruction, not a control. The bot then calls `app_review_execute_proposal` (within 24 hours of the approval). The server runs only the approved lines, in order, under the approver's name, and skips a line whose version changed status. A proposal runs once. Proposals need the `TELEMETRY_DB` binding; without it the tools answer `PROPOSALS_UNAVAILABLE`.

**Drafts.** Under a bot profile `app_review_save_draft_feedback` writes only while the version waits for review or is in review, never over text a reviewer wrote or edited (`DRAFT_WOULD_OVERWRITE`; the bot's draft is replaced only while its text still has the hash of the bot's last save, kept in the table `app_review_bot_drafts`), and always starts the text with `Draft by the review bot. Not read by a person yet. Not sent.` A draft that the credentials mask would change is refused with `DRAFT_HOLDS_CREDENTIAL` and nothing is stored. The hash of the bot's last save is stored for each version, not for each bot, so one bot can replace another bot's draft (never a person's text). Right before the write the server reads the version once more, and it stops when the status or the feedback text changed while the save ran (`VERSION_NOT_IN_REVIEW`, `DRAFT_WOULD_OVERWRITE`). The record store has no conditional write, so the time between that read and the write stays open: a save by a reviewer in that time is replaced.

**Console scripts.** A bot profile gets only `app_review_prepare_admin_listing_verify` (class `script`). The scripts that change a listing (`_fill`, `_update_execute`) are class `listing-script`, which no bot profile has. Script answers pass the mask under a bot profile. If the mask would change the script text, no script is returned: `SCRIPT_HOLDS_CREDENTIAL`.

**What only configuration or policy can close.**

- Set `LEGACY_TOKEN_PATHS=off`, so the shared token cannot give the full `reviewer` profile.
- Set `OAUTH_ALLOWED_EMAILS` to the people who review, so only reviewers can sign in and approve.
- The approval gate proves the account and the text, not that a person read it. An approval step outside the AI session is a later option.
- The owner of a bot (`onBehalfOf`) can approve the bot's proposal; the record flags it (`approver_is_on_behalf_of`).
- A developer controls the content at the hosted extension address. A bot must fetch it as text and never open it in a signed-in browser.

**Go-live.** In this order:

1. Bind the D1 database as `TELEMETRY_DB` (the call record and the proposals need it).
2. Set `OAUTH_ALLOWED_EMAILS` to the people who review, so only reviewers can sign in and approve.
3. Set `LEGACY_TOKEN_PATHS=off` before the first bot token is issued. The session binding check does not run on the legacy paths.
4. Set up the Cloudflare Access service auth policy and one service token for each bot.
5. Set `BOT_SERVICE_TOKENS` (and the `onBehalfOf` reviewer in `REVIEWER_DIRECTORY_JSON`).
6. On a staging Worker, check the session binding once.
7. On a staging Worker, before the profile `bot-decide` is given to any bot, check that (a) a decision made through a proposal carries the approver's name, not the bot's, and (b) two `app_review_execute_proposal` calls at the same time run exactly one.

**Not tested in a real runtime.** The tests run in Node with fakes. These parts were not run in a real Worker:

- Props persistence and the Durable Object names of the `agents` package, for both transports. The session binding check depends on them: if the names differ, the check refuses the session.
- `AsyncLocalStorage` for "run as the approver" inside a Durable Object.
- D1 compare-and-set under real concurrency (the tests use `node:sqlite`).
- The claims of a real Access service token.
- The Worker routing in `worker/index.ts`.
- The SDK error text that the refused-call hook reads.

**Hosted extension.** `app_review_get_version` also returns `extension_version_id`, `webflow_app_id` and `hosted_extension_url` (`https://<webflow_app_id>.webflow-ext.com/<extension_version_id>/`), the last only when both ids are 24 lower-case hex characters, else `null`. Both fields are read-only.

## Secrets / Vars

Required:

- `AIRTABLE_API_KEY` (Airtable PAT)
- `MCP_API_KEY` (worker boundary bearer token)

Optional:

- `AIRTABLE_BASE_ID` (defaults to `appMoIgXMTTTNIc3p`)
- `AIRTABLE_GOVERNANCE_API_KEY` (optional PAT for a separate tracker base; falls back to `AIRTABLE_API_KEY`)
- `AIRTABLE_GOVERNANCE_BASE_ID` (optional separate tracker base; discovered tracker base: `app1Q0o9xw2Zny7gw`)
- `AIRTABLE_GOVERNANCE_FINDINGS_TABLE_ID` (defaults to table name `App Review Governance Findings`)
- `OAUTH_ALLOWED_EMAIL_DOMAIN` (defaults to `webflow.com`)
- `OAUTH_ALLOWED_EMAILS` (explicit App Review sign-in allowlist)
- `REVIEWER_DIRECTORY_JSON` (optional canonical account mapping for Access telemetry)
- `REVIEWER_AUTH_EMAIL_ALIASES_JSON` (optional canonical-account email aliases)
- `CF_ACCESS_TEAM_DOMAIN` (exact Cloudflare Access issuer)
- `CF_ACCESS_AUD` (exact App Review Access application audience; no default)

## Tools

- `app_review_health`
- `app_review_list_queue`
- `app_review_get_asset`
- `app_review_list_versions`
- `app_review_get_version`
- `app_review_get_review_context`
- `app_review_save_draft_feedback`
- `app_review_set_review_status`
- `app_review_get_field_map`
- `governance_database_health`
- `governance_database_list_findings`
- `governance_database_get_finding`
- `governance_database_create_finding`
- `governance_database_update_finding`
- `app_review_list_governance_findings`
- `app_review_get_governance_finding`
- `app_review_create_governance_finding`
- `app_review_update_governance_finding`
- `app_review_request_changes`
- `app_review_get_ticket_thread`
- `app_review_search_tickets`
- `app_review_update_ticket_status`
- `app_review_send_ticket_followup` (developer-facing when public; requires `confirm_public_reply: true`)
- `app_review_create_ticket` (opens a NEW outbound ticket to an app developer and emails them; `confirm_send: true`)
- `app_review_link_version_ticket` (make a ticket the version's 🧘ZD ID; verified against Zendesk; `confirm_replace: true`)
- `app_review_approve_version`
- `app_review_reject_version`
- `app_review_update_version_review`
- `app_review_list_exceptions`
- `app_review_list_exception_queue`
- `app_review_list_asset_exceptions`
- `app_review_list_exception_items`
- `app_review_create_exception_item`
- `app_review_update_exception_item`
- `app_review_update_asset_metadata`
- `app_review_set_marketplace_status`
- `app_review_get_live_listing`
- `app_review_set_live_listing`
- `app_review_set_listing_private_approved`
- `app_review_prepare_admin_listing_verify`
- `app_review_prepare_admin_listing_update_execute`
- `app_review_prepare_admin_listing_fill`
- `app_review_search_developer_docs`

Developer docs search:

- `app_review_search_developer_docs` is read-only. Mode `passages` (the default) returns exact
  text from developers.webflow.com with the section URL, from the docs index Worker
  (`packages/webflow-docs-index`, service binding `DOCS_INDEX`). Mode `answer` returns the
  summary that the docs site search generates (`https://developers.webflow.com/_mcp/server`).
  With no mode, the tool falls back to the answer when the index is not bound or fails, and
  says so in `fallback_reason`. Deploy the index Worker before this one: the binding in
  `worker/wrangler.toml` makes the deploy fail when that service does not exist.

Admin listing scripts (the Admin step of a Meta Update):

- `app_review_prepare_admin_listing_verify`, `app_review_prepare_admin_listing_update_execute` and
  `app_review_prepare_admin_listing_fill` make a console script for the Admin app edit page
  (`https://webflow.com/apps/detail/<slug>/edit`). The values come from the Airtable asset. The
  MCP makes no Webflow write: the reviewer runs the script in their own Admin session.
- The verify script reads the listing and prints a comparison. The fill script puts values in the
  form inputs and sends nothing; the reviewer clicks Save. The update script writes after the
  reviewer accepts each field and the final confirmation.
- The update script reads the listing first and sends both legal URLs, the full
  `integrationMetadata` and the full `support` pair on each write. The Admin route sets the legal
  URLs from every body and replaces the other two as whole objects, so a partial body clears data.
- The update script reads the listing again before it sends, and stops when the listing changed
  while the dialogs were open. It also stops when the listing holds a promo video URL that the
  route refuses, because the route then refuses each `integrationMetadata` write.
- No script clears a field or changes an image, the name, the slug, the status or the visibility.
  Alt text is written onto the images the listing has now. Pass `fields` to limit the fields.
- The tools read the listing through the key route to get the slug and to prove that the listing
  belongs to the asset, so they are off until `MARKETPLACE_ADMIN_API_KEY` is set.

Write posture:

- `app_review_get_live_listing` and `app_review_set_live_listing` read and write the live
  Webflow listing profile (MRP), not Airtable. Both are off until the worker secret
  `MARKETPLACE_ADMIN_API_KEY` is set. The write sets only `status` and `visibility`. It needs a
  signed-in reviewer (`/access/mcp`), `confirm_live_listing_write: true`, the expected current
  values from a fresh read, and an app listing that matches the asset's Airtable `App ID`.
  That field holds the listing profile ID when the daily listing sync has linked a listing, and the
  Webflow app ID when it has not. The tools accept a listing whose profile ID or app ID equals it, so
  `mrp_id` is optional: pass it when the asset has more than one ID, or when the listing exists but
  the sync has not linked it yet (the tools then return `LIVE_LISTING_NOT_FOUND`).
  `APPROVED` + `PUBLIC` shows the app in the Marketplace. The write does not update Airtable.
- `app_review_set_listing_private_approved` is the narrow form of that write, for one version in
  review: it sets the listing of the asset of the version to `APPROVED` + `PRIVATE` and nothing
  else. It takes `version_id`, the expected current values, `confirm_live_listing_write: true` and
  an optional `mrp_id`. It refuses a version that is not waiting for review or in review
  (`VERSION_NOT_IN_REVIEW`), a listing that is not `DRAFT` or `UNDER_REVIEW`
  (`LIVE_LISTING_STATE_NOT_ALLOWED`), and a listing that differs from the expected values
  (`LIVE_LISTING_CONFLICT`). With the optional `expected_listing` it also refuses a listing whose
  name, slug or app, or the asset of the version or its app name, is not the one given. When the route does not
  confirm the write it answers `LIVE_LISTING_WRITE_UNCONFIRMED` and says what a read after the
  write shows. `app_review_set_live_listing` does not do that read: a failed write there stays a
  plain error. It never sets `PUBLIC`. No bot profile has either listing write.
- no reviewer session or assigned-reviewer context is required
- queue filters can inspect assigned, unassigned, or all records without binding to a reviewer
- reviewer assignment is read-only, including through `app_review_update_version_review`;
  supplying `reviewer` (even null or the existing owner) fails the entire request
  with `REVIEWER_ASSIGNMENT_READ_ONLY`. Assign or reassign in Airtable.
- “start / kick off a new MCP review cycle” means read `app_review_get_review_context`,
  preserve owner/status, and wait for the bundle if needed. It does not authorize
  setting In Review. Never infer ownership from shared credentials or remembered IDs.
- `app_review_get_review_context` returns `context.assetExceptions`: the app's
  ⚖️Exceptions rows from every version with their decision notes. An approved row
  can set conditions for every later version, so check a new version against them.
  The rationale is left out; `app_review_list_asset_exceptions` returns it. When the
  notes together pass 8,000 characters, the rows come without notes and
  `context.assetExceptionNotesOmitted` is true: call that tool for the full text.
- Any authenticated reviewer can edit an exception row with
  `app_review_update_exception_item`. `decision_notes` replaces the whole field.
  `append_decision_note` adds a dated line and keeps the earlier notes: use it to
  record a check against a condition, a build hash, or a follow-up.
- `app_review_set_review_status`, `app_review_update_version_review.review_status`,
  and `app_review_update_asset_metadata.latest_review_status` require
  `status_change: { confirmed: true, expected_status: "<current reviewStatus>" }`.
  Use null only for an unset current status. Supply confirmation only after an
  explicit operator request to change Airtable status. Missing confirmation fails
  with `REVIEW_STATUS_CONFIRMATION_REQUIRED`; a changed starting status fails with
  `REVIEW_STATUS_CONFLICT`. This is a fresh-read precondition, not an atomic Airtable
  compare-and-swap or independent proof of human consent.
- Narrow approve/reject/request-changes verbs retain their explicit decision
  contracts. Approval exception gates also apply to routed asset status changes.
- draft feedback and controlled status changes write explicit Airtable fields only
- narrow decision verbs are available for request-changes, approve, and reject
- broad metadata and marketplace-status updates should stay operator-gated
- `app_review_list_exceptions` reads every row in the complete Exceptions table
  across all apps, versions, and statuses. Its `reference_view_id`
  (`viwGawHG68xIIIDaQ`) identifies the operator's grid; the query itself is
  deliberately scoped to the entire table and follows every Airtable page.
- `app_review_get_ticket_thread` is the read side of the same link: it returns
  the linked ticket's subject, status, requester/assignee, and the conversation
  (oldest → newest) so a reviewer can see what the developer said and what the
  team sent before drafting anything. Public comments only by default;
  `include_internal_notes: true` adds private agent notes. Same fail-closed
  rules as the follow-up tool (version-scoped ticket, requires the Zendesk
  secrets). Arbitrary ticket search stays in the separate Zendesk MCP.
- `app_review_search_tickets` is read-only cross-ticket search. It is scoped by
  default to the Marketplace Review Team group (`MARKETPLACE_ZENDESK_GROUP_ID`,
  1500002744702); `scope: "all"` widens to the whole account only on explicit
  request. Free text plus status/tags/requester/assignee/created filters.
- `app_review_update_ticket_status` changes status (new/open/pending/hold/solved)
  and tags, optionally with a private internal note. It refuses tickets outside
  the Marketplace Review group (`ZENDESK_TICKET_OUT_OF_SCOPE`), requires
  `status_change: { confirmed: true, expected_status }` from a fresh read, and
  fails with `ZENDESK_STATUS_CONFLICT` if the ticket moved. It never posts a
  public comment. Setting `solved` fires Zendesk's solved-notification email to
  the developer, so use it only on explicit reviewer request. Writes are
  attributed to `ZENDESK_API_EMAIL` (the support-admin integration user, shared
  with the Zendesk MCP, since 2026-09-17).
- `app_review_send_ticket_followup` posts directly on the creator's Zendesk
  ticket (resolved from the version record, never an arbitrary ticket ID),
  rendering Markdown with HTML escaping so literal tags can't truncate the
  email. It bypasses the Airtable composer wrapper, so messages carry their
  own greeting/sign-off. Requires `ZENDESK_API_TOKEN` (secret) +
  `ZENDESK_API_EMAIL`; the tool fails closed when unconfigured. Use only on
  explicit reviewer request. A public reply (the default visibility) is refused
  with `PUBLIC_REPLY_CONFIRMATION_REQUIRED` unless `confirm_public_reply` is
  true; an internal note needs no flag.
- `app_review_create_ticket` opens a NEW ticket to the app's creator email
  (`👀🎨📧 Creator Email (Override)`, else the `🎨📧 Creator Email` rollup;
  `requester_email` may override). It follows the sequence Zendesk needs before
  a Marketplace-brand requester is emailed: create with a private,
  agent-authored provenance note, pin the group back to Marketplace Review,
  post the public message as an agent update, then read the audit trail and
  report `requester_notified`. Idempotent via `external_id`
  (`app-review-mcp:<asset>:<hash>`); a repeat fails with
  `ZENDESK_OUTBOUND_TICKET_EXISTS`. A post-create failure carries the ticket id
  (`ZENDESK_OUTBOUND_TICKET_INCOMPLETE`). Requires `confirm_send: true`.
- `app_review_link_version_ticket` makes a ticket the version's `🧘ZD ID`
  (where decision emails go). It reads the ticket first and refuses unless it
  is in the Marketplace Review group and either carries this asset's outbound
  key or has the asset's creator as requester; fresh-read precondition via
  `expected_current_ticket_id`; requires `confirm_replace: true`.
- The Zendesk client (`src/zendesk.ts`) is a byte-identical twin of the
  Template Review MCP's below its header (CRE-2176 tracks consolidation). It
  now escapes quotes in link targets, sends `safe_update` on status writes,
  hides the raw comment count from public-only reads, and pages past internal
  notes until `limit` visible comments are collected.

Exception read paths:

- `app_review_list_exception_queue` is the no-input starting point for “what
  exceptions are currently in queue?” It returns only app versions whose
  version-level exception status is `🆕Requested` or `👀Under Review`, grouped
  with every linked per-item row and a copy-ready summary.
- `app_review_list_exception_items` reads rows linked to one known Asset
  Version.
- `app_review_list_asset_exceptions` reads exception history across all known
  versions of one app. Supply `status: "✅Approved"` for previously approved
  exemptions.
- These reads do not decide, recommend, or update an exception. Decision
  authority remains on the dedicated Exception Decisions MCP.

## Resources

- `app-review://field-map`
- `app-review://status-options`
- `app-review://governance-finding-schema`
- `app-review://governance-findings-snapshot`
- `governance://finding-schema`
- `governance://findings-snapshot`
- `app-review://queue-snapshot`
- `app-review://database-workflow`

## Prompts

- `app_review_decision_support`
- `app_review_feedback_refiner`
- `app_review_governance_finding_capture`
- `governance_database_finding_capture`

## Dify Governance Database Access

For Dify cards whose job is direct access to the governance database, register this MCP server once:

- Server ID: `webflow-app-review`
- URL: `https://webflow-app-review-mcp.createsomething.workers.dev/mcp`
- Auth: bearer token from Infisical `prod:/webflow-app-review-mcp:MCP_BEARER_TOKEN`

Enable the neutral `governance_database_*` tools for the governance database workflow. Do not register Airtable API URLs, base IDs, or table IDs as MCP servers in Dify. The table `tblIH1LQ8H3b2piNi` is accessed through this MCP, not as a standalone MCP endpoint.

The older `app_review_*_governance_finding` tools remain for backward compatibility with app-review hubs, but the neutral tools are preferred when the caller is not acting as a specific reviewer.

## Governance Findings Table

Create a table named `App Review Governance Findings` in the app review Airtable base or a dedicated tracker base. If using the dedicated tracker base, set `AIRTABLE_GOVERNANCE_BASE_ID` separately from `AIRTABLE_BASE_ID`, then set `AIRTABLE_GOVERNANCE_FINDINGS_TABLE_ID` to the table ID in deployed environments.

Live tracker base:

- Base: `App Review · Governance & Transparency Tracker` (`app1Q0o9xw2Zny7gw`)
- Findings table: `App Review Governance Findings` (`tblIH1LQ8H3b2piNi`)

Optional synced-table layer:

- Synced Apps table: `🔄🖥️Apps (Synced)` (`tblIdQTFyMa38pcjb`)
- Synced Asset Versions table: `All Apps Sync` (`tbl2fob2i4ommzc15`)
- Sync the Marketplace Assets `👛Assets` / `🖥️Apps` shared view into the tracker base after enabling syncing on the source view.
- Sync the relevant `🖌️Asset Versions` review view into the tracker base when version-level lookup is needed.
- Keep `Asset ID` and `Asset Version ID` as text trace fields for MCP writes; Airtable views/automations can add local linked-record fields to the synced tables once the sync exists.

Recommended fields:

| Field | Type | Notes |
|---|---|---|
| `Title` | Single line text | Required by `app_review_create_governance_finding` |
| `Status` | Single select | `New`, `Triage`, `In Progress`, `Needs Decision`, `Waiting on Owner`, `Done`, `Parking Lot` |
| `Priority` | Single select | `P0`, `P1`, `P2`, `P3` |
| `Category` | Single select | Runtime integrity, private/beta governance, inspectability, Forms API/credentials, docs/tracking hub, tooling/security scanning, ecosystem watch, parking lot |
| `Summary` | Long text | Required |
| `Evidence` | Long text | Concrete thread/ticket/docs evidence |
| `Recommendation` | Long text | Proposed policy, docs, platform, or tooling action |
| `Decision Needed` | Checkbox | True when product/legal/platform decision is needed |
| `Next Action` | Long text | Operational next step |
| `Owner` | Single line text | Human or team owner |
| `App Name` | Single line text | Optional app label |
| `App ID` | Single line text | Optional Webflow app ID |
| `Asset ID` | Single line text | Optional app-review asset record ID |
| `Asset Version ID` | Single line text | Optional app-review version record ID |
| `Source URL` | URL | Primary Slack/Zendesk/docs/Airtable source |
| `Linked URLs` | Long text | One URL per line |
| `Reporter` | Single line text | Defaults to `Dify Governance Database` when omitted |
| `Created By Agent` | Single line text | Defaults to `webflow-app-review-mcp` |

## Canonical Mappings

- `Icon image` -> `🖼️Thumbnail Image`
- `Payment times` -> `ℹ️💲Payment Types`
- `relationships status` -> `👤Relationship Owner`

## Development

```bash
pnpm --filter=@create-something/webflow-app-review-mcp build
pnpm --filter=@create-something/webflow-app-review-mcp test
node packages/webflow-app-review-mcp/dist/index.js
```

## Worker

```bash
cd packages/webflow-app-review-mcp/worker
pnpm install
pnpm dev
pnpm deploy
```

## Token Rotation

Rotate shared bearer token:

```bash
cd packages/webflow-app-review-mcp/worker
pnpm exec wrangler secret put MCP_API_KEY
```

Distribute the new token to the app review team and invalidate prior copies operationally.

### Reading rejection findings

Version reads, version history, and review context expose `reviewFeedback` (📝Review Feedback) and `rejectionFeedback` (🚩Rejection Feedback) separately. An empty `reviewFeedback` does not mean no findings exist: rejected versions may store their findings only in `rejectionFeedback`. The field map advertises `rejection_feedback` as read-only for general updates; draft and changes-requested feedback writes continue to target 📝Review Feedback. The one exception is `app_review_reject_version`: it writes its feedback to 🚩Rejection Feedback, because the developer-facing rejection email reads that field.


### Claude read-only acceptance prompt

```text
Use the App Review MCP for a read-only acceptance test. Do not change any records.

Inspect app_review_get_field_map and confirm rejection_feedback is read-only.
Inspect the app_review_get_review_context tool description: it should explain
that reviewFeedback and rejectionFeedback are separate and that reviewFeedback
may be absent or empty while rejectionFeedback contains findings.

Read CMS Smart Sync v11 (recXSCBkWEJpHDRyM), v8 (recZ7pVe7IqORZ0WB), and
v2 (rec6e6obcWflILmlW) using app_review_get_version and
app_review_get_review_context. Compare their rejectionFeedback against
app_review_list_versions for asset recHMcKKoYD6VUSi2. Display v11 rejection
feedback in full, preserving Markdown and whitespace.

Expected baseline from September 14, 2026: v11 has 10 bullets, v8 has 9, and v2
has 7. For these records, accept reviewFeedback being absent or an empty string;
do not require reviewFeedback === "". Report any changed live data rather than
forcing the baseline. Do not substitute rejectionReason for rejectionFeedback.

Return a pass/fail table with tools and observed values. Distinguish a visual
comparison from a programmatic exact-string comparison; do not claim byte-level
proof unless you performed that comparison. Report tool failures explicitly.
```
