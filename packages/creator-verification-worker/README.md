# Creator Verification Worker

Cloudflare Worker + D1. Stripe Identity check for template creators at submission. Contract v1.3. Only our servers call it; the browser never does.

Target account: Webflow Hosting (`creator-verification.webflow-inc.workers.dev`). Not deployed by this repository. See `RUNBOOK.md` for operation.

## Routes

All routes except the webhook need `Authorization: Bearer <CREATOR_VERIFICATION_KEY>` (constant-time compare, else 401). Every request with an email is a `POST` with a JSON body. The email is trimmed and lowercased.

| Route | Purpose |
|---|---|
| `POST /v1/status` `{ email, legal_name? }` | Status, `pass`, name rule, `consumed`, `consumed_at`, `reason`, attempts, `mode`, `enforced` |
| `POST /v1/sessions` `{ email, return_url }` | New Stripe Identity session (document + matching selfie). 429 after 3 a UTC day. 409 `not_enforced` |
| `POST /v1/consume` `{ email, legal_name, profile_ref }` | One pass, one profile. `profile_ref` is an audit value; the key of a pass is the email |
| `POST /v1/stripe/webhook` | `Stripe-Signature` (300 s tolerance). Event ids are stored; a repeat is a no-op. The status comes from a new read of the session from Stripe, not the event body |
| `GET /health` | Liveness |

Manual approval has no route: the owner writes a row with `wrangler d1 execute` (see `RUNBOOK.md`).

## Name rule

The typed legal name must contain the first word of the ID first name and every word of the ID last name. Case, accents, punctuation, word order and middle names do not matter. One of first or last missing: `mismatch`. Neither: `unavailable` (scripts Stripe cannot read: manual path). Names are read from Stripe at the time of the check and are never stored or logged.

## Reason (contract v1.3)

`/v1/status` has `reason`: a plain code, or `null`. It is set only when `status` is `requires_input` or `canceled`. The service reads `last_error.code` from Stripe in the re-read it already makes, maps it to a plain code, and stores only that code, never Stripe's text. Callers treat a missing `reason` as `null`. The map is in `src/reason.ts`; the Stripe codes are those of `last_error.code` in Stripe's OpenAPI spec.

| Plain code | Stripe `last_error.code` |
|---|---|
| `document_expired` | `document_expired` |
| `document_type_not_supported` | `document_type_not_supported` |
| `document_unreadable` | `document_unverified_other` |
| `selfie_mismatch` | `selfie_face_mismatch`, `selfie_document_missing_photo` |
| `under_supported_age` | `under_supported_age` |
| `country_not_supported` | `country_not_supported` |
| `consent_declined` | `consent_declined` |
| `other` | every other code (`abandoned`, `device_not_supported`, `email_*`, `id_number_*`, `phone_*`, `selfie_manipulated`, `selfie_unverified_other`), a code Stripe adds later, or no code |

## Settings

Vars: `MODE` (`off` | `test` | `live`; anything else is `off`), `TEST_ALLOWLIST`, `RETURN_URL_HOSTS`.
Secrets (set by a person from 1Password, never in code, PR, log or chat): `STRIPE_SECRET_KEY` (restricted: Identity read and write, verified outputs read), `STRIPE_WEBHOOK_SECRET`, `CREATOR_VERIFICATION_KEY`.

## Tests

`pnpm --filter @create-something/creator-verification-worker test`. Stripe is mocked; D1 is `node:sqlite` with the real migration (Node 22.5 or later). Signatures use test fixtures only.
