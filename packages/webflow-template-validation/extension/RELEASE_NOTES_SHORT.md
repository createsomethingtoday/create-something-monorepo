# Webflow Way Validator v1.3.16

## Changes/Fixes

- The App sends its requests to a Webflow address. No change to checks, findings or the score.

## Worker pairing

Release this version only when both of these are true:

- The Worker and the Marketplace Validator Gateway have the shared gateway key.
- The gateway forwards the two routes that start a run (`/app-validator/review/start` and `/validate`). Since 2026-12-16 it answers 404 for them. While that is so, this version cannot start a run.
