# Local checks (invented)

Revision 2.3.1, source only. Run by Dario, 2026-12-01.

- `export.test.ts`: one test. A session for site A requests the export of site A and gets 200. Passed.
- No test requests the export of a different site.
- No build of 2.3.1 exists. No bundle, checksum, install or runtime observation exists for 2.3.1.
- 2.3.0 build facts: `react` resolves to `react.production.min.js`. `process.env.NODE_ENV` is replaced with `"production"`. The only `http://localhost` string is `new URL(path, 'http://localhost')` inside the router's URL parser.
