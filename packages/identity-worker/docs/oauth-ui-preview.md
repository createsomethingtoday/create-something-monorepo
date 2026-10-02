# Identity authorization UI preview

The authorization page uses Agency's simple editorial hierarchy: Canon paper/ink, a system font stack, one column, clear rules, native fields and one primary action. It removes the decorative grid, framed card and external font request. The actual form remains a native POST to `/oauth/authorize`; hidden OAuth parameters, credential names and password-manager autocomplete remain intact.

Resource and requested permissions appear above sign-in and consent in every branch. Only the exact approved PCN preview client/resource requesting `offline_access` receives the fixed 24-hour renewal disclosure. Access tokens last one hour; renewal does not move that fixed deadline. Other application offline grants retain their application-policy renewal explanation. Managed grants retain their existing entitlement-governed explanation.

Run from the repository root:

```sh
node --import tsx packages/identity-worker/scripts/preview-oauth-ui.ts --serve
```

Open `http://127.0.0.1:4178`. Routes `/signin`, `/consent`, `/error` and `/loading` use the actual renderer with synthetic values. `/mobile/signin` and the equivalent state routes show a 390px iframe. Generated HTML is in `/tmp/pcn-identity-ui-preview`; set `IDENTITY_UI_PREVIEW_DIR` to choose another directory. The fixture-only notice visibly identifies this as a local design preview. Submissions are prevented in the browser and rejected by the fixture server. No authentication, credential creation, provider call or live course material occurs.

Browser evidence: desktop 1360px and mobile 390px with no horizontal overflow; error focus lands on the alert; email/password retain username/current-password autocomplete; loading marks the form busy and disables repeated submit. Production restores the normal form after browser history navigation. Screenshots use synthetic fixtures and do not prove live authorization or ChatGPT acceptance.

Validation:

```sh
node --import tsx --test packages/identity-worker/test/*.test.ts
pnpm exec tsc --noEmit -p packages/identity-worker/tsconfig.json
```

The UI tests cover exact-pair disclosure, online-only/other-client/other-resource exclusions, generic application renewal, managed resource/permissions, escaping, labels, alert focus markup and native form submission contract. Existing OAuth metadata tests continue to verify actual request validation and resource/scope disclosure.

## Approved production promotion

Micah approved the reviewed styling after receiving the local preview and
its separate deployment gate. Identity version
`0b956e92-9e92-4429-a803-c9635587e659` is deployed with `--keep-vars`; prior
security-repair version `27aa769f-6295-4c94-8039-a5ee416afac5` is the styling
rollback target. No database/client registration change accompanied styling.

Before promotion, 22 affected UI/metadata/refresh tests and TypeScript validation
passed; the complete reviewed suite has 100 tests passing and the build dry run
passed. Live GET-only consent verification used synthetic state/PKCE values on
the already approved client, without credentials or consent submission. Live
desktop and 390px emulated mobile retained resource, scopes, one-hour/fixed24-hour
disclosure, labels and username/current-password autocomplete. Both widths had
no horizontal overflow. Local synthetic error/loading and keyboard checks remain
fixture evidence, not real failed sign-in or physical mobile acceptance.

The existing actual ChatGPT PCN connection survived a full reload after styling
deployment and still denied absent membership. Its grant was not revoked or
replaced. The synthetic local preview remains running at port4178 for review.

Native Library screenshot creates succeeded:

- Desktop: `libfile_4d691ed171b08191a4b00dc3932e3a4c`
- Mobile: `libfile_54603cbe842881918b8a2d78514a636b`

The prepared-upload helper was unavailable in this local runtime before upload
started; the supported direct-create fallback returned both successful results.
Local Library identity metadata was applied. The files contain only synthetic
preview pixels, with no credentials or private lesson material.
