import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { modelProbeDeadlineMs } from '../operator-agent-mcp.mjs';

const repoRoot = new URL('../..', import.meta.url).pathname;
const mcpPath = new URL('../operator-agent-mcp.mjs', import.meta.url).pathname;

function startMcp() {
  const child = spawn(process.execPath, [mcpPath], {
    cwd: repoRoot,
    env: {
      ...process.env,
      NO_COLOR: '1',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  return child;
}

function createRpc(child) {
  let buffer = '';
  const pending = new Map();
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        const message = JSON.parse(line);
        if (message.id !== undefined && pending.has(message.id)) {
          pending.get(message.id)(message);
          pending.delete(message.id);
        }
      }
      newline = buffer.indexOf('\n');
    }
  });
  return (id, method, params = {}) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timed out waiting for ${method}`));
      }, 20_000);
      pending.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
}

test('operator-agent MCP model deadlines cover both reliability attempts', () => {
  assert.ok(modelProbeDeadlineMs(120_000) > 2 * 120_000);
  assert.ok(modelProbeDeadlineMs(300_000) > 2 * 300_000);
  assert.ok(modelProbeDeadlineMs(120_000, 3) > 3 * 2 * 120_000);
});

test('operator-agent MCP distinguishes receipt writes from read-only profile tools', async () => {
  const child = startMcp();
  const call = createRpc(child);

  try {
    const initialized = await call(1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'operator-agent-mcp-test', version: '0.0.0' },
    });
    assert.equal(initialized.error, undefined);

    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })}\n`);

    const listed = await call(2, 'tools/list');
    assert.equal(listed.error, undefined);
    const toolNames = listed.result.tools.map((tool) => tool.name);
    assert.ok(toolNames.includes('operator_agent_readiness'));
    assert.ok(toolNames.includes('operator_agent_doctor'));
    assert.ok(toolNames.includes('operator_agent_completion_audit'));
    assert.ok(toolNames.includes('operator_agent_capabilities'));
    assert.ok(toolNames.includes('operator_agent_model_probe'));
    assert.ok(toolNames.includes('operator_agent_model_benchmark'));
    assert.ok(toolNames.includes('operator_agent_memory_proposal'));
    assert.ok(toolNames.includes('operator_agent_schedule_once'));
    assert.ok(toolNames.includes('operator_agent_latest_receipt'));
    assert.equal(toolNames.includes('operator_agent_patch'), false);
    assert.equal(toolNames.includes('operator_agent_revise'), false);

    const writers = listed.result.tools.filter((tool) => !tool.annotations.readOnlyHint);
    assert.deepEqual(writers.map((tool) => tool.name).sort(), [
      'operator_agent_batch_eval',
      'operator_agent_memory_proposal',
      'operator_agent_model_benchmark',
      'operator_agent_model_probe',
      'operator_agent_pattern_review',
      'operator_agent_schedule_once',
    ]);
    for (const tool of writers) {
      assert.equal(tool.annotations.destructiveHint, false, tool.name);
      assert.equal(tool.annotations.idempotentHint, false, tool.name);
    }
    const doctorTool = listed.result.tools.find((tool) => tool.name === 'operator_agent_doctor');
    assert.equal(doctorTool.annotations.destructiveHint, false);
    const auditTool = listed.result.tools.find((tool) => tool.name === 'operator_agent_completion_audit');
    assert.equal(auditTool.annotations.readOnlyHint, true);
    assert.equal(auditTool.annotations.destructiveHint, false);
    const capabilitiesTool = listed.result.tools.find((tool) => tool.name === 'operator_agent_capabilities');
    assert.equal(capabilitiesTool.annotations.readOnlyHint, true);
    assert.equal(capabilitiesTool.annotations.destructiveHint, false);
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'config/operator-agent-capabilities.v1.json'), 'utf8'));
    for (const name of manifest.profiles.flatMap((profile) => profile.mcpTools)) {
      const declared = listed.result.tools.find((tool) => tool.name === name);
      assert.ok(declared, `${name} is declared by the capability manifest but not exposed`);
      assert.equal(declared.annotations.readOnlyHint, true);
      assert.equal(declared.annotations.destructiveHint, false);
    }
    const readiness = await call(3, 'tools/call', {
      name: 'operator_agent_readiness',
      arguments: {},
    });
    assert.equal(readiness.error, undefined);
    const payload = JSON.parse(readiness.result.content[0].text);
    assert.equal(payload.mode, 'readiness');
    assert.equal(payload.receiptPath, undefined);
    // A host can report low disk or a missing model. Check the actual verdict against its checks.
    assert.deepEqual(payload.checks.map((check) => check.id), ['policy-files', 'ollama-model', 'disk', 'git-visible']);
    for (const check of payload.checks) {
      assert.equal(typeof check.passed, 'boolean');
      if (['policy-files', 'git-visible'].includes(check.id)) assert.equal(check.passed, true, check.id);
    }
    assert.equal(payload.passed, payload.checks.every((check) => check.passed));

    const audit = await call(4, 'tools/call', {
      name: 'operator_agent_completion_audit',
      arguments: {},
    });
    assert.equal(audit.error, undefined);
    const auditPayload = JSON.parse(audit.result.content[0].text);
    assert.equal(auditPayload.mode, 'doctor');
    assert.ok(auditPayload.evidence.completionAudit);
    assert.ok(['blocked-external', 'incomplete', 'complete', 'local-deterministic-ready'].includes(auditPayload.summary.completionVerdict));

    const capabilities = await call(5, 'tools/call', {
      name: 'operator_agent_capabilities',
      arguments: {},
    });
    assert.equal(capabilities.error, undefined);
    const capabilitiesPayload = JSON.parse(capabilities.result.content[0].text);
    assert.equal(capabilitiesPayload.mode, 'capabilities');
    assert.equal(capabilitiesPayload.passed, true);
    assert.equal(capabilitiesPayload.receiptPath, undefined);
    assert.equal(capabilitiesPayload.profile.id, 'local-readonly');
    assert.equal(capabilitiesPayload.mutation.writesPerformed, 0);
  } finally {
    child.kill('SIGTERM');
  }
});

test('operator-agent MCP reads latest schedule receipt without running a new heartbeat', async () => {
  const receiptDir = path.join(repoRoot, '.cache/operator-agent-schedule');
  mkdirSync(receiptDir, { recursive: true });
  const receiptPath = path.join(receiptDir, '9999-01-01T00-00-00-000Z-test-schedule-once-local.json');
  writeFileSync(
    receiptPath,
    `${JSON.stringify(
      {
        generatedAt: '9999-01-01T00:00:00.000Z',
        mode: 'schedule-once',
        outcome: 'schedule-complete',
        passed: true,
        modelBacked: true,
        patternModelBacked: false,
        patternScope: 'all',
        evalSurface: 'docs/guides',
        evalLimit: 1,
        scorecard: {
          modelHealth: 'degraded',
          modelIssues: ['model scout failed or fell back during batch-eval'],
          batchEvalWritesPerformed: 0,
        },
        runs: [],
        nextDecision: 'compare repeated schedule receipts before widening local model authority',
        nextRecommendedRun: '9999-01-01T06:00:00.000Z',
      },
      null,
      2
    )}\n`
  );
  const child = startMcp();
  const call = createRpc(child);

  try {
    await call(1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'operator-agent-mcp-test', version: '0.0.0' },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })}\n`);
    const latest = await call(2, 'tools/call', {
      name: 'operator_agent_latest_receipt',
      arguments: { includeRuns: false },
    });
    assert.equal(latest.error, undefined);
    const payload = JSON.parse(latest.result.content[0].text);
    assert.equal(payload.mode, 'latest-receipt');
    assert.equal(payload.receiptPath, '.cache/operator-agent-schedule/9999-01-01T00-00-00-000Z-test-schedule-once-local.json');
    assert.equal(payload.scorecard.modelHealth, 'degraded');
    assert.equal(payload.scorecard.batchEvalWritesPerformed, 0);
    assert.equal(payload.runs, undefined);
  } finally {
    child.kill('SIGTERM');
    try {
      unlinkSync(receiptPath);
    } catch {}
  }
});
