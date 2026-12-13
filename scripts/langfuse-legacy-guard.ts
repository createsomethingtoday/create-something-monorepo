// Keep historical entrypoint paths for rollback investigation, but never run a
// trigger-only or payload-capturing smoke as verified project-delivery evidence.
console.error(JSON.stringify({ status: 'blocked', reason: 'legacy_smoke_requires_verified_cutover', replacement: 'langfuse:eval:mcp:local' }));
process.exit(1);
