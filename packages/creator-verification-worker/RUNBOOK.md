# Creator Verification: Runbook

Service: `creator-verification` (Cloudflare Worker + D1, Webflow Hosting account). Contract v1.3. Code: this package.

Who calls the service (all server to server):

| Caller | What it does | Switch |
|---|---|---|
| Template form server (Webflow Cloud) | Form step 1: makes a session, reads status, binds a pass to a profile. Always needs a pass | Service `MODE` |
| Eligibility worker (`check-asset-name`, `/api/checkTemplateuser`) | Second layer at submit | `VERIFICATION_SHADOW`, `VERIFICATION_START_DATE`, `VERIFICATION_OUTAGE_MODE` |
| Template Review MCP (approval layer) | Refuses an approval with no pass | The MCP gate setting |

Run every command below from `packages/creator-verification-worker`. Nobody should paste a key, secret or webhook secret into a ticket, a PR, a log or a chat. Keys live in 1Password.

## 1. The switch (service `MODE`)

| `MODE` | Effect |
|---|---|
| `off` | Nothing enforced. `/v1/sessions` answers 409 `not_enforced`. Every caller that reads `enforced: false` lets the creator through. |
| `test` | Enforced only for emails in `TEST_ALLOWLIST`. |
| `live` | Enforced for everyone. |

Any other value is `off`. To change it: edit `MODE` in `wrangler.toml` (or the variable in the dashboard) and deploy. A deploy is a person's action; this runbook does not do it for you.

## 2. A creator's check failed

Who does what (owner decision 2026-12-10, via Beacon): the owner is the role that runs the `/v1/status` read (step 2) and the session-row read (below), and gives Beacon the result. Beacon does not run them. The owner approved the Support macro creator reply (wording: section 8). Zendesk routing (owner decision 2026-12-10, via Beacon): identity-check cases route to the Zendesk Marketplace Creators view (webflow2579). The Support macro sets the group behind that view and leaves the assignee empty, and Support routes these cases there for Creator Desk. Open item: a Zendesk admin still needs to create the macro.

1. Beacon gets the creator's primary email (the one they typed on the form) and passes it to the owner.
2. The owner reads the status. The email goes in the body, never in a URL:

   ```sh
   curl -s -X POST "$CREATOR_VERIFICATION_URL/v1/status" \
     -H "Authorization: Bearer $CREATOR_VERIFICATION_KEY" \
     -H "Content-Type: application/json" \
     -d '{"email":"creator@example.com"}'
   ```

   The owner sets `CREATOR_VERIFICATION_URL` to the base URL and `CREATOR_VERIFICATION_KEY` from 1Password in their shell first. Add `"legal_name":"..."` to also read `name_match`.
3. The owner reads the answer and gives Beacon the result:

   | `status` / answer | Meaning | Action |
   |---|---|---|
   | `none` | No session for this email. The creator typed a different email, or never started | Check the email. Ask them to start the check |
   | `pending` | Session made, not finished at Stripe | Ask them to finish. They can start again if it has expired |
   | `processing` | Stripe is checking | Wait a few minutes |
   | `requires_input` | Stripe did not verify this attempt (unreadable photo, no face match, expired document) | They can try again while `attempts_left` is above 0 |
   | `canceled` | Session canceled | They can start again |
   | `verified` with `name_match: "mismatch"` | ID name is not in the typed legal name | See wording line 13. The legal name must be a person. If the typed name is wrong, they correct it. If the ID is right and the rule is too strict (see below), use manual approval |
   | `verified` with `name_match: "unavailable"` | Stripe could not read a name from this ID (scripts Stripe cannot read) | Manual approval (section 3) |
   | `attempts_left: 0` | 3 sessions used today (UTC) | Tell them to contact Support. It resets at the next UTC midnight (`retry_after`). The owner decides on manual approval |

   Name rule: the typed legal name must contain the first word of the ID first name and every word of the ID last name. Case, accents, punctuation, word order and middle names do not matter. Two-part last names (for example "de la Cruz") need all parts.
4. The owner reads the stored rows (no names are stored):

   ```sh
   npx wrangler d1 execute creator-verification --remote \
     --command "SELECT status, created_at, updated_at FROM sessions WHERE email = 'creator@example.com' ORDER BY created_at"
   ```

The service holds no ID data. Do not ask a creator to send a photo of an ID by email or ticket.

### The reason code (contract v1.3)

When `status` is `requires_input` or `canceled`, `/v1/status` has `reason`: one of `document_expired`, `document_type_not_supported`, `document_unreadable`, `selfie_mismatch`, `under_supported_age`, `country_not_supported`, `consent_declined`, `other`. The form shows the creator a short plain reason from this code (the exact creator texts are in section 8 and in the form). The service stores only the plain code, never Stripe's text; the full map is in the README. `other` means a Stripe code that is not mapped, or no code: Support then looks at the Stripe session (next subsection).

### Where the Stripe reason is read (owner decision 2026-12-10)

The service does not store the reason text, an ID or a name. It stores the Stripe session id for each attempt. The owner reads the reason for a failed check; nobody else in Support opens Stripe.

1. Beacon asks the owner (with the creator's primary email).
2. The owner finds the stored session id for the email. This command prints only the session id and the status:

   ```sh
   npx wrangler d1 execute creator-verification --remote \
     --command "SELECT session_id, status FROM sessions WHERE email = 'creator@example.com' ORDER BY created_at"
   ```

3. The owner opens that session (`vs_...`), read only, either in the Stripe dashboard (Identity, Verification sessions) in the Orca browser, or through the Runlayer Stripe connector. The session shows the outcome and the reason Stripe gives for a failure (for example an unreadable document or a selfie that did not match).
4. The owner gives Beacon the plain reason. Beacon prepares the approval, and the owner runs the version 1 command (section 3).

Do not copy the reason into a ticket reply that the creator sees; use the wording in section 8.

### No primary email on the creator record

The submit gate (eligibility worker) and the approval layer (Template Review MCP) read the creator record's `📧Email`. It is empty for two causes:

1. The creator record was made by hand with only a "WF Account" email.
2. The Primary `📧Emails` record is linked to more than one creator record (`🚩Errs?` shows "Multiple Creators").

An empty `📧Email` is treated as no pass, and a service outage does not change that: there is no email to ask about. The log line is `would refuse: link a Primary 📧Emails record that belongs to this creator only` (shadow) or `refused: ...` (enforce), with the reason `no-primary-email`. The same text is the `reason` field of the refusal. It applies when the creator record's `createdTime` is on or after `VERIFICATION_START_DATE`. A record made before that date is not gated.

Staff fix, for both causes: link a Primary `📧Emails` record that belongs to this creator only. For cause 2, also remove the duplicate creator link so the Primary record belongs to one creator. Then the person verifies, or the owner runs the manual approval (section 3) for that Primary email. Check with `/v1/status` for that email.

The two layers agree (owner ruling 2026-12-09): at approval, a linked creator with an empty `📧Email` follows the same rule as the submit gate (refuse if `createdTime` is on or after the start date in enforce, log in shadow, not gated if older). With no creator link at approval, the approval is allowed and logged.


## Known Phase 1 limit: the two-email gap

A pass is keyed by the primary email, and no person key is stored (the rule "stores no ID data" stands). So one person can verify under one email and a second email can get its own check. The owner accepted this gap for Phase 1 on 2026-12-10. The reason: a pass is keyed by email, and no person key (ID number, name or face) is stored. Closing the gap needs a stored person key, which is an owner decision for a later phase.

## 3. Manual approval (version 1)

### Who does what (owner decision 2026-12-10)

Beacon (Creator Desk) owns manual approvals. That means Beacon owns the case and the Support macro that Support uses to hand it over.

1. Support routes the case to Beacon. Cases: the attempt limit, scripts Stripe cannot read, a name that differs from the ID for a valid reason, country not supported.
2. Beacon checks the case and prepares the approval (the email, and the reason in a few plain words). For a failed check, Beacon asks the owner for the Stripe reason first.
3. The owner runs the one command below. Version 1 stays one command that the owner runs.

The owner reads the Stripe reason (see section 2, "Where the Stripe reason is read"), and gives Beacon the plain reason.


One command, run by the owner. It writes one row (email, approver, reason) to the service's database. The helper checks the values and quotes them, because `wrangler d1 execute` cannot bind parameters.

Dry run (prints the SQL, writes nothing):

```sh
node scripts/manual-approve.mjs --email creator@example.com --approver "Owner Name" --reason "Script Stripe cannot read"
```

Write it:

```sh
node scripts/manual-approve.mjs --email creator@example.com --approver "Owner Name" --reason "Script Stripe cannot read" --run
```

Check it:

```sh
curl -s -X POST "$CREATOR_VERIFICATION_URL/v1/status" -H "Authorization: Bearer $CREATOR_VERIFICATION_KEY" \
  -H "Content-Type: application/json" -d '{"email":"creator@example.com"}'
# expect: "status":"verified","method":"manual"
```

A manual approval skips the name rule and counts as a pass. The creator then continues on the form as normal (the form calls `/v1/consume`). To remove an approval, add `--revoke` (and `--run`) and leave out `--approver` and `--reason`. A revoke also removes a consumption that was made under the manual approval, so the pass ends and the creator needs a new check or a new approval. A consumption made with a Stripe pass stays. The profile that was already made is not changed by this command.

The email must be the primary email on the creator's form. Use lowercase. A new primary email has no record and needs a new check or a new approval.

## 4. Outage

The service is "down" for a caller when:

- a call times out (5 s on `/v1/status` and `/v1/consume`, 10 s on `/v1/sessions`). No retry: down at once. The eligibility worker uses one 5 s deadline for all its calls and retries in one submit check.
- it answers 5xx or the network fails. One retry for `/v1/status` only, then down.
- it answers any 4xx (for example 401: a wrong or missing key). No retry: down, and the eligibility worker logs it at error level. Check the key first.
- it answers a body that cannot be read.

Owner rule (2026-12-09):

| Layer | Service down |
|---|---|
| Form step 1 | Always needs a pass. Down or not, the creator cannot pass step 1 without one. The form shows the outage wording. Creators wait and try again |
| Eligibility worker | Allows the submit and logs it, also in enforce mode. `VERIFICATION_OUTAGE_MODE` stays the setting: `allow_and_log` (default) or `refuse` |

The eligibility worker asks about every email in the creator record's `📧Email` value (an array or comma-joined; lowercased, repeats removed, at most 5), one by one. A pass on any email passes. It is enforced if any answer says `enforced: true`. If any call is down and no answer has a pass, the outage mode applies. An empty email value is `no-primary-email` (section 2): shadow logs "would refuse", enforce refuses, and the outage mode does not apply. So a creator with several emails can use any one that has a pass; manual approval (section 3) must be for one of those emails.
| Template Review MCP approval layer | Refuses the approval. A reviewer waits for the service |

Steps:

1. Check `GET <base URL>/health` (no key needed). Then check the Cloudflare status page and the Stripe status page.
2. Look at the worker logs (Webflow Hosting account, `creator-verification`). Webhook 5xx from the service shows as retried events in the Stripe dashboard. Stripe retries them, and the worker deduplicates by event id.
3. Eligibility worker logs show `[verification-gate] service down` lines. They hold the creator record id and the reason, never an email. Creators who submitted during the outage without a pass are in these logs: list them, and check each one after the service is back (`/v1/status` for each email on the record).
4. If the outage is long and creators are blocked at form step 1, the owner decides between waiting and rollback (section 5). Do not set `MODE = "off"` just to unblock one creator: use manual approval.
5. After recovery, confirm a normal `/v1/status` answer, then confirm that old events caught up (Stripe dashboard: no failing events for the endpoint).

## 5. Rollback

Turn all three switches off together. One layer left on alone blocks creators or reviewers for a rule the others no longer apply.

| Order | Layer | Setting | Result |
|---|---|---|---|
| 1 | Template Review MCP | Gate off (the MCP's verification setting) | Reviewers can approve with no pass |
| 2 | Eligibility worker | `VERIFICATION_SHADOW = "true"` (gate off, log only). To stop the service call too: `VERIFICATION_START_DATE = ""` | Nothing is refused. Shadow keeps the "would refuse" log |
| 3 | Service | `MODE = "off"` | `enforced: false` for every caller. Form step 1 stops asking for a pass |

Each change is a deploy by a person. Existing passes and approvals stay in the database. Turning back on: reverse the order (service first, then eligibility in shadow, then MCP), and read the shadow log for a few days before eligibility enforces.

To remove the service completely, set all three off, then remove the Stripe webhook endpoint in the Stripe dashboard. Do not delete the D1 database until the owner decides how long the stored emails and dates are kept.

## 6. End-to-end test (Stripe test mode)

Use Stripe test mode keys and a test webhook endpoint. Use an email on `TEST_ALLOWLIST` and `MODE = "test"`. Nothing here touches live creators.

1. **First call from the form.** From the template form on Webflow Cloud, make the first call to the service: `POST /v1/status` with the allowlist email, using the service base URL setting of the form. Expect 200, `"mode":"test"`, `"enforced":true`, `"status":"none"`. This call is the final proof that the form reaches the service: a Webflow Cloud request to the Webflow Hosting worker, with the shared key. If it fails (401, timeout, DNS), stop here and fix the base URL setting or the key before any other step.
2. Make a session from the form (`/v1/sessions` with the return URL). Expect 201 and a `https://verify.stripe.com/...` URL. Expect `attempts_left: 2`.
3. Finish the session at Stripe with Stripe's test document and selfie. Expect the webhook to arrive (Stripe dashboard, test mode: event delivered 200). `/v1/status` now says `verified`, `method: "stripe"`.
4. Read the name: `/v1/status` with `legal_name`. Test mode returns the test name Stripe shows for the test document. Check `name_match` is `match` for that name and `mismatch` for a different one.
5. Form step 1 with the matching name: `/v1/consume` returns 200 with `consumed: true`. A second `/v1/consume` with another `profile_ref` returns 409 `already_consumed`.
6. Eligibility worker: with `VERIFICATION_START_DATE` before the test profile's creation and shadow `true`, call `/api/checkTemplateuser` for the test creator and for a creator with no pass. Expect no refusal and a `would refuse` log line for the one with no pass.
7. Enforce on the test profile only (allowlist): set `VERIFICATION_SHADOW = "false"` for the test, repeat step 6, expect `verificationRequired: true` for the one with no pass. Set it back to `"true"`.
8. Outage: point the eligibility worker's `VERIFICATION_SERVICE_URL` to an unused host. Expect the submit allowed and a `service down` log; with `VERIFICATION_OUTAGE_MODE = "refuse"` and shadow `false`, expect a refusal. Put both settings back.
9. Template Review MCP: an approval for a test creator with no pass is refused; with a pass it goes through.
10. Rollback drill: do section 5, and check that the form, the eligibility worker and the MCP all stop asking for a pass.

The base URL is a setting in every caller (form server, eligibility worker `VERIFICATION_SERVICE_URL`, MCP). Never hard-code it.

## 7. First deploy checklist (people only)

Nothing in this repository deploys the service. A person:

1. Creates the D1 database and puts its id in `wrangler.toml`; sets `account_id` for Webflow Hosting.
2. Applies migrations: `npx wrangler d1 migrations apply creator-verification --remote`.
3. Sets the three secrets from 1Password with `wrangler secret put` (`STRIPE_SECRET_KEY` restricted: Identity read and write, verified outputs read; `STRIPE_WEBHOOK_SECRET`; `CREATOR_VERIFICATION_KEY`). The same `CREATOR_VERIFICATION_KEY` goes to the form server, the eligibility worker and the MCP.
4. Sets `RETURN_URL_HOSTS` (the form host) and `TEST_ALLOWLIST`, with `MODE = "off"`.
5. Deploys. Adds the webhook endpoint `<base URL>/v1/stripe/webhook` in Stripe for the four `identity.verification_session.*` events (verified, requires_input, processing, canceled).
6. Runs the end-to-end test (section 6) with `MODE = "test"`.

## 8. Creator-facing wording (final, from Beacon)

The same texts are in the template form (PR #58). Rules: "identity check" is the one name. Every "contact Support" / "Contact Support" is a link to one Support form, taken from the setting `CREATOR_SUPPORT_URL` (default `https://support.webflow.com`; the setting can override it). Attempts left: "You have N attempts left today", and "You have 1 attempt left today". Never "tries". Placeholders in braces are filled by the form. There is no sentence about what we or Stripe keep, and no privacy-terms link for now.

1. Step title: Verify your identity
2. Intro and Verify help: To protect creators and customers, we check that each creator is a real person. Select Verify identity to go to Stripe, our identity partner. You need a government photo ID and a device with a camera for a selfie. It takes a few minutes. When you finish, you come back to this form.
3. Buttons: Verify identity | Try again | Check again
4. Legal name help: Enter your legal name as it is on your government ID, with your first and last name. If you work as a studio or agency, put the studio name in the Preferred name field. People see that name on your templates.
5. Preferred name help: The studio or display name that shows on your profile.
6. Pending: Waiting for you to finish the check in the other tab…
7. Poll timed out: We have not seen a result yet. Finish the check in the other tab, then select Check again.
8. Processing: Stripe is checking your ID. This can take a minute.
9. Verified: Identity verified. Continue to create your profile.
10. Not verified: Stripe could not verify your ID. Select Try again to start a new check. You have N attempts left today. (With 1 left: "You have 1 attempt left today." With no count available: leave out the last sentence.)
11. Canceled: The identity check was canceled. Select Try again to start a new one.
    Reason lines (contract v1.3). The form adds one of these after the "Not verified" text (line 10) when `reason` is set, or after the "Canceled" text (line 11) for `consent_declined`. Try again is hidden for `under_supported_age` and `country_not_supported`.
    - `document_expired`: Your ID has expired. Try again with a valid ID.
    - `document_type_not_supported`: This type of ID is not accepted. Try again with a different government photo ID.
    - `document_unreadable`: We could not read the photo of your ID. Take a new photo in good light, with the whole ID in the frame and no glare.
    - `selfie_mismatch`: Your selfie did not match the photo on your ID. Try again in good light, facing the camera, with nothing covering your face.
    - `under_supported_age`: You must meet the minimum age to verify your identity. Contact Support if you think this is wrong.
    - `country_not_supported`: IDs from this country cannot be checked with Stripe yet. Contact Support, and we will help you finish this step.
    - `consent_declined` (under the Canceled text): You need to give consent in Stripe to finish the check. Select Try again if you want to continue.
    - `other`: If this keeps happening, contact Support.
    Which ID types are accepted: #2531 does not set `allowed_types` when it makes a session (it asks for a document with a matching selfie). Stripe's default applies, so the line must not name three types as exactly accepted until a test-mode session shows what Stripe accepts. The line above names none.
12. Attempt limit: You have reached the limit of identity checks for today. You can try again after {time}, or contact Support and we will help you.
    {time} is the service `retry_after` (the next 00:00 UTC) shown in the creator's local time with the browser's formatter. If it cannot be shown in local time, write "00:00 UTC" for {time}: "You can try again after 00:00 UTC, or contact Support and we will help you." If there is no retry time at all, write "Contact Support and we will help you."
13. Name mismatch: The name you entered does not match the name on your ID. Check that you entered your first and last name as they appear on your ID. Middle names, capital letters, accents and punctuation do not matter. If your name is correct and you still see this message, contact Support.
14. Name needed: Enter your legal name to finish the identity check.
15. No name on the ID: We could not read the name on your ID automatically. This can happen with some alphabets and writing systems. Contact Support, and we will help you finish the check another way. You do not need to change your ID.
16. Pop-up blocked: Your browser blocked the new tab. Allow pop-ups for this page, then select Try again.
17. Service down, and session failed (one text for both): We cannot check your identity right now. Your information is saved. Please wait a few minutes and try again. If this continues, contact Support.
    Keep "Your information is saved." only if a test in the form proves that the typed names and the step state survive a reload. If not, drop that sentence.
18. Refusal with no pass, and "required": Verify your identity before we create your profile. Select Verify identity to start.
G. Submit refused by the second layer (eligibility worker, `/api/checkTemplateuser`): Your identity check is not complete. Finish it in the Become a Creator step, or contact Support.
    The eligibility worker sends this text for every refusal. The staff reason (for example "link a Primary 📧Emails record that belongs to this creator only") goes only to the log.

Name rule behind line 13 (proven by tests in this package): case, accents, punctuation, word order, and middle names (typed or on the ID) are ignored. The names that must be present are the first word of the ID first name and every word of the ID last name, so a two-part last name must be typed in full. Line 13 does not promise more than that.
