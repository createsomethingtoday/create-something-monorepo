/**
 * Measurement harness of the thumbnail image check.
 *
 *   run      one command: read every image of a set with each model through OpenRouter,
 *            judge each hit with a second, independent model, write the report.
 *            --second <dir> uses a second read that is on disk and makes no judge call.
 *            --base-url sets the API base (default: OpenRouter).
 *            The key comes from the environment variable OPENROUTER_API_KEY only.
 *            --provider openai calls the OpenAI API directly (measurement only); the key
 *            then comes from OPENAI_API_KEY, or from the variable named by --key-env.
 *            --max-usd N stops the run when the computed cost reaches N.
 *   prepare  stand-in path (no key): write batch files and reader instructions from the
 *            service prompt, for readers that write answers-*.jsonl.
 *   report   build the report from answers on disk (stand-in or OpenRouter).
 *
 * A set is a folder with manifest.json: [{ id, role, image, template_name, category, truth? }].
 * Sets hold internal data. Keep them and all output outside the repository.
 */
import { mkdir, readFile, readdir, writeFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { callModel } from '../src/openrouter';
import { callOpenAiDirect } from './openai-direct';
import { parseModelAnswer, type Finding } from '../src/parse';
import { DEFAULT_THRESHOLDS, isRuleForRole } from '../src/policy';
import {
  FINDING_KINDS,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildUserText,
  type FindingKind,
  type ThumbnailRole
} from '../src/prompt';

interface Row {
  id: string;
  role: ThumbnailRole;
  image: string;
  /** Optional copy in a format the stand-in reader can open. */
  read_image?: string;
  template_name?: string;
  category?: string;
  truth?: Partial<Record<FindingKind, boolean>>;
}

interface AnswerLine {
  id: string;
  /** The model's text, or the answer object of a stand-in reader. */
  raw?: string;
  answer?: unknown;
  ms?: number;
  cost_usd?: number | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  reasoning_tokens?: number | null;
  /** True when the organization's own provider key served the call (OpenRouter usage.is_byok). */
  byok?: boolean | null;
  /** The endpoint that served the call, as OpenRouter names it. */
  provider?: string | null;
  error?: string;
}

/**
 * The comparison list. First: the model of the service, gpt-5-mini with low
 * reasoning (owner decision of 2026-11-30). The two others were measured and gave
 * too many false notes; they stay as a reference. Ids checked against the
 * OpenRouter model list on 2026-11-30.
 */
export const DEFAULT_MODELS = ['openai/gpt-5-mini', 'openai/gpt-5-nano', 'openai/gpt-4o-mini'];
/** Sent to both providers for a model that reasons. Change it with --reasoning-effort. */
export const DEFAULT_REASONING_EFFORT = 'low';
export const DEFAULT_JUDGE_MODEL = 'openai/gpt-4.1';
/** The same list for --provider openai (the OpenAI API uses ids with no prefix). */
const DIRECT = (id: string) => id.replace(/^openai\//, '');

/** Spend guard of one run. OpenRouter: the cost of its usage data. OpenAI API: computed from token counts. */
const budget = { limit: Number.POSITIVE_INFINITY, spent: 0, stopped: false };
const runOptions: { reasoningEffort: string; maxTokens?: number; baseUrl?: string } = { reasoningEffort: DEFAULT_REASONING_EFFORT };
/** Other providers. Off: added to a run only with --other-providers true. */
export const OTHER_PROVIDER_MODELS = ['google/gemini-2.5-flash-lite', 'anthropic/claude-haiku-5.5'];

function args(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) {
      const next = argv[i + 1];
      out[argv[i].slice(2)] = next && !next.startsWith('--') ? argv[(i += 1)] : 'true';
    }
  }
  return out;
}

async function loadSet(dir: string): Promise<Row[]> {
  return JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as Row[];
}

function shuffle<T>(items: T[], seed: number): T[] {
  const a = [...items];
  let s = seed >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i -= 1) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function loadAnswers(dir: string): Promise<Map<string, AnswerLine>> {
  const map = new Map<string, AnswerLine>();
  if (!existsSync(dir)) return map;
  for (const file of (await readdir(dir)).filter((f) => /^answers.*\.jsonl$/.test(f)).sort()) {
    for (const line of (await readFile(path.join(dir, file), 'utf8')).split('\n')) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line) as AnswerLine;
        if (item && typeof item.id === 'string') map.set(item.id, item);
      } catch {
        // A broken line counts as a missing answer.
      }
    }
  }
  return map;
}

/** Every answer goes through the service parser, so the report measures prompt and parser together. */
function findingsOf(line: AnswerLine | undefined): Finding[] | null {
  if (!line || line.error) return null;
  const text = typeof line.raw === 'string' ? line.raw : line.answer ? JSON.stringify(line.answer) : '';
  const parsed = parseModelAnswer(text);
  return parsed.ok ? parsed.findings : null;
}

function has(findings: Finding[], kind: FindingKind, min: number): boolean {
  return findings.some((f) => f.kind === kind && f.confidence >= min);
}

// ---------------------------------------------------------------- prepare

async function prepare(a: Record<string, string>) {
  const setDir = path.resolve(a.set);
  const out = path.resolve(a.out);
  const size = Number(a.batch || 50);
  let rows = await loadSet(setDir);
  if (a.ids) {
    const ids = new Set(JSON.parse(await readFile(a.ids, 'utf8')) as string[]);
    rows = rows.filter((r) => ids.has(r.id));
  }
  if (a.seed) rows = shuffle(rows, Number(a.seed));
  await mkdir(out, { recursive: true });
  let n = 0;
  for (let i = 0; i < rows.length; i += size) {
    const batch = rows.slice(i, i + size).map((r) => ({
      id: r.id,
      image: path.join(setDir, r.read_image || r.image),
      message: buildUserText({ role: r.role, templateName: r.template_name, category: r.category })
    }));
    await writeFile(path.join(out, `batch-${String(n).padStart(2, '0')}.json`), JSON.stringify(batch, null, 1));
    n += 1;
  }
  const instructions = `# Stand-in reader instructions (prompt version ${PROMPT_VERSION})

You stand in for a vision model. Your batch file is a JSON list of rows: { id, image, message }.
For each row: open the image file with the Read tool, then answer the row's message under the
SERVICE INSTRUCTIONS below. Judge each image alone, as if it were the only one you see. Look at
every image yourself; never write a row without opening its image. If an image cannot be opened,
write {"id": "<id>", "error": "cannot open"} for that row.

Output: one line of JSON for each row, in batch order, to the output file you were given:
{"id": "<id>", "answer": <the JSON object that the service instructions ask for>}
Write the file once, at the end, with the Write tool. Work in groups of 5 to 8 Read calls.
Final reply: the number of rows written and the number of rows with any "present": true. Nothing else.

## SERVICE INSTRUCTIONS

${SYSTEM_PROMPT}
`;
  await writeFile(path.join(out, 'INSTRUCTIONS.md'), instructions);
  console.log(`${rows.length} rows in ${n} batch files -> ${out}`);
}

// ---------------------------------------------------------------- run (OpenRouter)

const MIME: Record<string, string> = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

async function readWithModel(setDir: string, rows: Row[], model: string, outDir: string, apiKey: string, concurrency: number, direct = false) {
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, 'answers.jsonl');
  const have = await loadAnswers(outDir);
  const todo = rows.filter((r) => !have.has(r.id));
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      if (budget.spent >= budget.limit) {
        budget.stopped = true;
        return;
      }
      const row = todo[(next += 1) - 1];
      const started = Date.now();
      let line: AnswerLine;
      try {
        const bytes = await readFile(path.join(setDir, row.image));
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 60000);
        try {
          const result = await (direct ? callOpenAiDirect : callModel)({
            apiKey,
            baseUrl: runOptions.baseUrl,
            model,
            imageBase64: bytes.toString('base64'),
            mimeType: MIME[path.extname(row.image).toLowerCase()] || 'image/webp',
            role: row.role,
            templateName: row.template_name,
            category: row.category,
            reasoningEffort: runOptions.reasoningEffort,
            maxTokens: runOptions.maxTokens,
            signal: controller.signal
          });
          line = { id: row.id, raw: result.text, ms: Date.now() - started, cost_usd: result.costUsd, prompt_tokens: result.promptTokens, completion_tokens: result.completionTokens, reasoning_tokens: result.reasoningTokens, byok: result.byok, provider: result.provider };
          budget.spent += result.costUsd ?? 0;
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        // The message of a model error has a reason and a status only, never the key.
        line = { id: row.id, error: error instanceof Error ? error.message : 'error', ms: Date.now() - started };
      }
      await appendFile(file, `${JSON.stringify(line)}\n`);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}

async function run(a: Record<string, string>) {
  const direct = a.provider === 'openai';
  // The value of --key-env is the NAME of an environment variable, never a key.
  const keyName = a['key-env'] || (direct ? 'OPENAI_API_KEY' : 'OPENROUTER_API_KEY');
  const apiKey = process.env[keyName];
  if (!apiKey) {
    console.error(`${keyName} is not set. Use the stand-in path (prepare, report) or set the key in the environment.`);
    process.exit(2);
  }
  if (a['max-usd']) budget.limit = Number(a['max-usd']);
  if (a['reasoning-effort']) runOptions.reasoningEffort = a['reasoning-effort'];
  if (a['max-tokens']) runOptions.maxTokens = Number(a['max-tokens']);
  if (a['base-url']) runOptions.baseUrl = a['base-url'];
  const setDir = path.resolve(a.set);
  const out = path.resolve(a.out);
  const models = (a.models || DEFAULT_MODELS.map((m) => (direct ? DIRECT(m) : m)).join(',')).split(',').map((m) => m.trim()).filter(Boolean);
  if (a['other-providers'] === 'true') models.push(...OTHER_PROVIDER_MODELS);
  const judge = a['judge-model'] || (direct ? DIRECT(DEFAULT_JUDGE_MODEL) : DEFAULT_JUDGE_MODEL);
  const concurrency = Number(a.concurrency || 4);
  let rows = await loadSet(setDir);
  if (a.limit) rows = rows.slice(0, Number(a.limit));

  const reads: [string, string][] = [];
  for (const model of models) {
    const dir = path.join(out, `read-${model.replace(/[^a-z0-9.-]+/gi, '_')}`);
    console.log(`read: ${model} (${rows.length} images)`);
    await readWithModel(setDir, rows, model, dir, apiKey, concurrency, direct);
    reads.push([model, dir]);
  }

  // --second <dir>: use a second read that is on disk (the same labels as an earlier run) and make no judge call.
  const judgeDir = a.second ? path.resolve(a.second) : path.join(out, 'second-read');
  if (!a.second) {
    // Second, independent read: every image that any model flagged, plus random images with no flag.
    const flagged = new Set<string>();
    for (const [, dir] of reads) {
      const answers = await loadAnswers(dir);
      for (const row of rows) {
        const f = findingsOf(answers.get(row.id));
        if (f && f.some((x) => x.confidence >= DEFAULT_THRESHOLDS.store && isRuleForRole(x.kind, row.role))) flagged.add(row.id);
      }
    }
    const clean = shuffle(rows.filter((r) => !flagged.has(r.id)), 7).slice(0, Number(a['judge-clean'] || 50));
    const judgeRows = shuffle([...rows.filter((r) => flagged.has(r.id)), ...clean], 11);
    console.log(`second read: ${judge} (${judgeRows.length} images)`);
    await readWithModel(setDir, judgeRows, judge, judgeDir, apiKey, concurrency, direct);
  }
  console.log(`computed cost of this run: $${budget.spent.toFixed(4)}${budget.stopped ? ' (STOPPED at the --max-usd limit; the reads are not complete)' : ''}`);

  await report({
    set: setDir,
    read: reads.map(([label, dir]) => `${label}=${dir}`).join(','),
    second: judgeDir,
    'second-label': a.second ? a['second-label'] || 'read on disk' : judge,
    out: path.join(out, 'REPORT.md')
  });
}

// ---------------------------------------------------------------- report

async function report(a: Record<string, string>) {
  const setDir = path.resolve(a.set);
  const rows = await loadSet(setDir);
  const second = a.second ? await loadAnswers(path.resolve(a.second)) : new Map<string, AnswerLine>();
  const standIn = a['stand-in'] === 'true';
  const lines: string[] = [];
  lines.push(`# Thumbnail check measurement: ${path.basename(setDir)}`);
  lines.push('');
  lines.push(`Prompt version ${PROMPT_VERSION}. Images in the set: ${rows.length}. Second read: ${a['second-label'] || 'none'} (${second.size} images).`);
  lines.push(`A hit = the kind is present with confidence >= ${DEFAULT_THRESHOLDS.store}. "Creator level" = confidence >= ${DEFAULT_THRESHOLDS.creator}. Multi-page on a hover image is not a rule and is not counted.`);
  if (standIn) {
    lines.push('');
    lines.push('**STAND-IN: these reads are from Claude subagents that open the image files, not from the production model through OpenRouter. Cost and time are of the agent loop, not of one API call.**');
  }
  const detail: Record<string, unknown>[] = [];

  for (const spec of (a.read || '').split(',').filter(Boolean)) {
    const [label, dir] = [spec.slice(0, spec.indexOf('=')), spec.slice(spec.indexOf('=') + 1)];
    const answers = await loadAnswers(path.resolve(dir));
    let read = 0;
    let failed = 0;
    let ms = 0;
    let msCount = 0;
    const times: number[] = [];
    const errors = new Map<string, number>();
    const providers = new Map<string, number>();
    let unparsed = 0;
    let byok = 0;
    let reasoningTokens = 0;
    let reasoningCount = 0;
    let cost = 0;
    let costCount = 0;
    let tokensIn = 0;
    let tokensOut = 0;
    let tokenCount = 0;
    const perKind = FINDING_KINDS.map((kind) => ({ kind, hits: 0, creator: 0, confirmed: 0, falseHits: 0, notJudged: 0, truthRows: 0, truthTrue: 0, misses: 0, falseVsTruth: 0, ids: [] as string[] }));
    for (const row of rows) {
      const line = answers.get(row.id);
      if (!line) continue;
      const findings = findingsOf(line);
      if (typeof line.ms === 'number') { ms += line.ms; msCount += 1; if (!line.error) times.push(line.ms); }
      if (line.error) errors.set(line.error, (errors.get(line.error) ?? 0) + 1);
      else if (!findings) unparsed += 1;
      if (line.byok) byok += 1;
      if (typeof line.reasoning_tokens === 'number') { reasoningTokens += line.reasoning_tokens; reasoningCount += 1; }
      if (line.provider) providers.set(line.provider, (providers.get(line.provider) ?? 0) + 1);
      if (typeof line.cost_usd === 'number') { cost += line.cost_usd; costCount += 1; }
      if (typeof line.prompt_tokens === 'number' && typeof line.completion_tokens === 'number') { tokensIn += line.prompt_tokens; tokensOut += line.completion_tokens; tokenCount += 1; }
      if (!findings) { failed += 1; continue; }
      read += 1;
      const secondFindings = findingsOf(second.get(row.id));
      for (const k of perKind) {
        if (!isRuleForRole(k.kind, row.role)) continue;
        const hit = has(findings, k.kind, DEFAULT_THRESHOLDS.store);
        if (hit) {
          k.hits += 1;
          k.ids.push(row.id);
          if (has(findings, k.kind, DEFAULT_THRESHOLDS.creator)) k.creator += 1;
          if (!secondFindings) k.notJudged += 1;
          else if (has(secondFindings, k.kind, DEFAULT_THRESHOLDS.store)) k.confirmed += 1;
          else k.falseHits += 1;
          detail.push({ read: label, id: row.id, kind: k.kind, ...findings.find((f) => f.kind === k.kind), second: secondFindings ? has(secondFindings, k.kind, DEFAULT_THRESHOLDS.store) : null, truth: row.truth?.[k.kind] ?? null });
        }
        const truth = row.truth?.[k.kind];
        if (typeof truth === 'boolean') {
          k.truthRows += 1;
          if (truth) k.truthTrue += 1;
          if (truth && !hit) { k.misses += 1; detail.push({ read: label, id: row.id, kind: k.kind, miss: true }); }
          if (!truth && hit) k.falseVsTruth += 1;
        }
      }
    }
    lines.push('');
    lines.push(`## ${label}`);
    lines.push('');
    lines.push(`Images read: ${read}. Answers that failed or could not be parsed: ${failed}. No answer: ${rows.length - read - failed}.`);
    lines.push(`Time for each image: ${msCount ? `${Math.round(ms / msCount)} ms (mean of ${msCount})` : a[`time-${label}`] || 'not recorded'}. Cost for each image: ${costCount ? `$${(cost / costCount).toFixed(6)} (mean of ${costCount}; total $${cost.toFixed(4)})` : a[`cost-${label}`] || 'not recorded'}.${tokenCount ? ` Tokens for each image: ${Math.round(tokensIn / tokenCount)} in, ${Math.round(tokensOut / tokenCount)} out.` : ''}`);
    if (times.length) {
      const sorted = [...times].sort((x, y) => x - y);
      const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
      const over = (limit: number) => sorted.filter((t) => t > limit).length;
      lines.push(`Time of the answered calls (${sorted.length}): median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms, 99th percentile ${at(0.99)} ms, slowest ${sorted[sorted.length - 1]} ms. Over 6 s: ${over(6000)}; over 8 s: ${over(8000)}; over 10 s: ${over(10000)}.`);
    }
    const count = (m: Map<string, number>) => [...m.entries()].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
    lines.push(`Errors: ${count(errors)}. Empty answers: ${errors.get('empty_answer') ?? 0}. Answers that could not be parsed: ${unparsed}.${providers.size ? ` Served by: ${count(providers)}.` : ''}${byok ? ` Calls served with the organization's own provider key: ${byok}.` : ''}${reasoningCount ? ` Reasoning tokens for each image: ${Math.round(reasoningTokens / reasoningCount)} (part of the output tokens).` : ''}`);
    lines.push('');
    lines.push('| Kind | Hits | At creator level | Confirmed by second read | False hits (second read) | Not judged | Truth rows (true) | Misses vs truth | False hits vs truth |');
    lines.push('|---|---|---|---|---|---|---|---|---|');
    for (const k of perKind) {
      lines.push(`| ${k.kind} | ${k.hits} | ${k.creator} | ${k.confirmed} | ${k.falseHits} | ${k.notJudged} | ${k.truthRows ? `${k.truthRows} (${k.truthTrue})` : 'no truth'} | ${k.truthRows ? k.misses : '-'} | ${k.truthRows ? k.falseVsTruth : '-'} |`);
    }

    // Images with no hit that the second read flagged: a sign of misses.
    const missed = FINDING_KINDS.map((kind) => {
      let judgedClean = 0;
      let secondOnly = 0;
      for (const row of rows) {
        if (!isRuleForRole(kind, row.role)) continue;
        const f = findingsOf(answers.get(row.id));
        const s = findingsOf(second.get(row.id));
        if (!f || !s || has(f, kind, DEFAULT_THRESHOLDS.store)) continue;
        judgedClean += 1;
        if (has(s, kind, DEFAULT_THRESHOLDS.store)) { secondOnly += 1; detail.push({ read: label, id: row.id, kind, second_only: true }); }
      }
      return `${kind} ${secondOnly} of ${judgedClean}`;
    });
    lines.push('');
    lines.push(`Second read found the kind where this read did not (of the images both read): ${missed.join('; ')}.`);
  }

  const outFile = path.resolve(a.out || 'REPORT.md');
  await writeFile(outFile, `${lines.join('\n')}\n`);
  await writeFile(outFile.replace(/\.md$/, '') + '.detail.json', JSON.stringify(detail, null, 1));
  console.log(lines.join('\n'));
}

const [command, ...rest] = process.argv.slice(2);
const a = args(rest);
if (command === 'prepare') await prepare(a);
else if (command === 'run') await run(a);
else if (command === 'report') await report(a);
else {
  console.error('Usage: measure.ts run|prepare|report --set <dir> --out <dir or file> [--provider openai] [--key-env NAME] [--max-usd N] [--reasoning-effort low] [--max-tokens N] [--models a,b] [--other-providers true] [--judge-model m] [--base-url https://...] [--read label=dir,...] [--second dir] [--second-label m]');
  process.exit(2);
}
