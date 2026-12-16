/**
 * Per-call context for the call log (`mcp_tool_invocations.metadata_json`, see `enableTelemetry` in
 * @create-something/mcp-core). Each row gets the Worker version that served the call. The owner route check
 * (template_review_mrp_route_check) also gets its step, the HTTP status of the route answer and the refusal code,
 * so a refused step can be told from a sent one from the log alone. Holds no argument value other than the step.
 */
const ROUTE_CHECK_TOOL = 'template_review_mrp_route_check';
const ROUTE_CHECK_STEPS = ['fingerprint', 'create', 'archive'];

function resultPayload(result: unknown): { data?: { http_status?: unknown }; error?: { code?: unknown } } | null {
  try {
    const text = (result as { content?: Array<{ text?: unknown }> } | null | undefined)?.content?.[0]?.text;
    return typeof text === 'string' ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

export function invocationMetadata(info: { toolName: string; args: unknown; result?: unknown }, workerVersion: string | null): Record<string, unknown> {
  const metadata: Record<string, unknown> = { worker_version: workerVersion };
  if (info.toolName === ROUTE_CHECK_TOOL) {
    const step = (info.args as { step?: unknown } | null | undefined)?.step;
    metadata.step = typeof step === 'string' && ROUTE_CHECK_STEPS.includes(step) ? step : null;
    const payload = resultPayload(info.result);
    const httpStatus = payload?.data?.http_status;
    metadata.http_status = typeof httpStatus === 'number' ? httpStatus : null;
    const code = payload?.error?.code;
    if (typeof code === 'string') metadata.error_code = code;
  }
  return metadata;
}
