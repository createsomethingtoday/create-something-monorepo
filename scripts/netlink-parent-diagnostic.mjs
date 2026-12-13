// No runtime/CLI integration or real transport. No replay, argv, env or stdin.
// A future parent-owned transport requires separate review and authorization.
export async function diagnoseParentRoutes() {
  return { scope: 'parent_shadow', ok: false,
    reason: arguments.length === 0 ? 'unavailable' : 'invalid_input', cleanupOk: true };
}
