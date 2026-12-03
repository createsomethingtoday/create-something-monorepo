# Crateline Sync (invented App, remediation exercise)

Crateline Sync is a Hybrid App. The Designer Extension lets a designer map CMS collections to product lists in Hublight, an invented third-party CRM. The backend (`src/server`) holds two kinds of credential:

- the Webflow OAuth token of the installation, scopes `sites:read` and `cms:read`;
- a Hublight OAuth token that the customer grants on Hublight's own consent screen, Hublight scopes `contacts.write` and `lists.read`.

Reviewed revision: `2.3.0`, live for customers at this time. Current local source: `2.3.1`, committed, not built, not deployed.

People (invented): Dario Venn develops the App. Ines Okoro is the security owner and the only person who can rotate credentials and approve a deploy or a resubmission. She has not been told about the review yet.

Runtime: the backend runs on Node.js 16 (see `package.json`). The submission form holds that declaration from 2.3.0.
