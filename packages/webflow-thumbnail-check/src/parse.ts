import { FINDING_KINDS, type FindingKind } from './prompt';

export interface Finding {
  kind: FindingKind;
  /** 0 to 1, as the model gave it. */
  confidence: number;
  /** One short sentence. */
  reason: string;
  /** What the model saw and where. Stored for the reviewer, never shown to a creator. */
  evidence: string;
}

export type ParseResult =
  | { ok: true; findings: Finding[] }
  | { ok: false; error: 'empty' | 'no_json' | 'bad_json' | 'bad_shape' };

const MAX_REASON = 160;
const MAX_EVIDENCE = 200;

function clip(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The first balanced {...} in the text, so a code fence or a sentence around it does no harm. */
function extractJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * Reads the model's answer. It returns every kind the model marked present,
 * with no threshold: the policy decides what a creator or a reviewer sees.
 * An answer that cannot be read gives ok=false, and the caller fails open.
 */
export function parseModelAnswer(text: string | null | undefined): ParseResult {
  if (!text || !text.trim()) return { ok: false, error: 'empty' };
  const json = extractJsonObject(text);
  if (!json) return { ok: false, error: 'no_json' };

  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, error: 'bad_json' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'bad_shape' };
  }

  const record = data as Record<string, unknown>;
  const findings: Finding[] = [];
  let known = 0;
  for (const kind of FINDING_KINDS) {
    const entry = record[kind];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.present !== 'boolean') continue;
    known += 1;
    if (!item.present) continue;
    const raw = typeof item.confidence === 'number' ? item.confidence : Number(item.confidence);
    // A "present" with no usable number is kept as an unsure finding.
    const confidence = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.5;
    findings.push({
      kind,
      confidence,
      reason: clip(item.reason, MAX_REASON),
      evidence: clip(item.evidence, MAX_EVIDENCE)
    });
  }
  // No key of the contract at all: the model answered something else.
  if (known === 0) return { ok: false, error: 'bad_shape' };
  return { ok: true, findings };
}
