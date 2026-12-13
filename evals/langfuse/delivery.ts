import { randomBytes, randomUUID } from 'node:crypto';
import { verifyLangfuseBinding, langfuseAuthorization, type LangfuseBinding } from '../../packages/mcp-core/src/langfuse-binding.js';
export type Receipt = { id: string; started: number; scores: Array<{ name: string; value: number; boolean?: boolean }> };
export function startCase(): Receipt { return { id: randomBytes(16).toString('hex'), started: Date.now(), scores: [] }; }
// No task inputs, outputs, arbitrary metadata or exception text cross this boundary.
export function createDelivery(binding: LangfuseBinding) {
  async function request(path: string, body?: unknown) {
    try {
      const response = await fetch(new URL('/api/public/' + path, binding.host), {
        headers: { authorization: langfuseAuthorization(binding), 'x-langfuse-ingestion-version': '4', 'content-type': 'application/json' },
        method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(5000),
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) throw new Error();
      return await response.json();
    } catch { throw new Error('Langfuse delivery request failed'); }
  }
  return async (name: string, run: string, receipt: Receipt) => {
    await verifyLangfuseBinding(binding);
    if (!receipt.scores.length || new Set(receipt.scores.map(row => row.name)).size !== receipt.scores.length
      || receipt.scores.some(row => !Number.isFinite(row.value))) return null;
    const traceId = receipt.id;
    const id = randomBytes(8).toString('hex');
    const span = { traceId, spanId: id, name, kind: 1,
      startTimeUnixNano: receipt.started + '000000',
      endTimeUnixNano: Math.max(receipt.started + 1, Date.now()) + '000000',
      attributes: [
        { key: 'session.id', value: { stringValue: run } },
        { key: 'langfuse.trace.name', value: { stringValue: name } },
        { key: 'langfuse.environment', value: { stringValue: 'evaluation' } },
      ],
    };
    const result = await request('otel/v1/traces', { resourceSpans: [{
      resource: { attributes: [{ key: 'service.name', value: { stringValue: 'cs-mcp-evals' } }] },
      scopeSpans: [{ scope: { name: 'cs-mcp-evals' }, spans: [span] }],
    }] });
    if (result.partialSuccess?.rejectedSpans > 0) throw new Error('Langfuse rejected evaluation span');
    const expected = [];
    for (const score of receipt.scores) {
      const row = { id: randomUUID(), traceId, name: score.name, value: score.value, dataType: score.boolean ? 'BOOLEAN' : 'NUMERIC' };
      await request('scores', row);
      expected.push(row);
    }
    for (const delay of [0, 100, 300, 600]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      try {
        const trace = await request('traces/' + traceId);
        if (trace.id !== traceId || trace.projectId !== binding.projectId || trace.name !== name || trace.sessionId !== run) continue;
        const observations = await request('v2/observations?fields=core,basic&traceId=' + traceId);
        if (!observations.data?.some((row: any) => row.traceId === traceId && row.id === id && row.name === name
          && (row.projectId === undefined || row.projectId === binding.projectId))) continue;
        const scores = await request('v3/scores?fields=core,subject&traceId=' + traceId + '&limit=100');
        if (Array.isArray(scores.data) && scores.data.length === expected.length
          && new Set(scores.data.map((row: any) => row.id)).size === expected.length
          && expected.every(score => scores.data.some((row: any) => (row.projectId === undefined || row.projectId === binding.projectId) && row.subject?.kind === 'trace'
          && row.subject.id === traceId && row.id === score.id && row.name === score.name && row.dataType === score.dataType
          && (typeof row.value === 'boolean' ? Number(row.value) : row.value) === score.value))) {
          return { host: binding.host, projectId: binding.projectId, projectName: binding.projectName,
            traceId, observationId: id, name, sessionId: run, scores: expected };
        }
      } catch { /* Eventual consistency and transport errors share the finite retry budget. */ }
    }
    return null;
  };
}
