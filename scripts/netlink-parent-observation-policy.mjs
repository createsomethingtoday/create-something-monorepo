import { LinuxIsolationFailure } from './langfuse-linux-isolation.mjs';
export const OBSERVER_REASONS = Object.freeze(['unavailable','identity','identity_changed','inherited_descriptor','descriptor','clock','budget','timeout','port','send_failed','incomplete','provenance','flags','truncated','framing','sequence','interrupted','filtered','kernel_error','overrun','route_present','unexpected','io_failed','open_failed','receive_failed','invalid_input','cleanup_failed','complete_empty_both']);
export const refusedObservation = reason => ({ scope: 'parent_shadow', ok: false, reason, cleanupOk: true });
export function sanitizeObservation(row) {
  try {
    if (!row || Object.getPrototypeOf(row) !== Object.prototype
      || Reflect.ownKeys(row).sort().join(',') !== 'cleanupOk,ok,reason,scope'
      || !Object.values(Object.getOwnPropertyDescriptors(row)).every(item => Object.hasOwn(item, 'value'))
      || row.scope !== 'parent_shadow' || typeof row.ok !== 'boolean' || typeof row.cleanupOk !== 'boolean'
      || !OBSERVER_REASONS.includes(row.reason)
      || (row.ok && (row.reason !== 'complete_empty_both' || !row.cleanupOk))
      || (!row.ok && row.reason === 'complete_empty_both')) return refusedObservation('invalid_input');
    return { scope: 'parent_shadow', ok: row.ok, reason: row.reason, cleanupOk: row.cleanupOk };
  } catch { return refusedObservation('invalid_input'); }
}
// Trusted synthetic parent only. Neither result nor invocation can bypass prove.
export function parentObservationProof(prove, observe, emit) {
  return async options => {
    let proof; let refusal;
    try { proof = await prove(options); }
    catch (error) {
      if (!(error instanceof LinuxIsolationFailure) || error.stage !== 'routes' || error.kind !== 'ipv4_empty') throw error;
      refusal = error;
    }
    let diagnostic;
    try { diagnostic = sanitizeObservation(await observe()); } catch { diagnostic = refusedObservation('io_failed'); }
    try { emit(diagnostic); } catch { diagnostic = refusedObservation('io_failed'); }
    if (refusal) throw refusal; // Original 102 remains authoritative, even after success.
    if (!diagnostic.ok) throw new LinuxIsolationFailure('unclassified_guard', 'unavailable');
    return proof;
  };
}
