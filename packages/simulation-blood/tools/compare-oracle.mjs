#!/usr/bin/env node
/**
 * Differential oracle parity test for packages/simulation-blood.
 *
 * Compiles a thin Rust harness directly against the unmodified Rust sources in
 * packages/simulation/src/{rng.rs, scenario.rs, dental.rs}, builds the Blood
 * CLI and wasm32 cdylib into a temporary directory, and verifies 100%
 * field-for-field parity across Rust, Blood native CLI, and Blood Wasm.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const rustSimSrc = resolve(pkgRoot, '..', 'simulation', 'src');

function resolveBloodBin() {
  if (process.env.BLOOD_BIN && existsSync(process.env.BLOOD_BIN)) return process.env.BLOOD_BIN;
  const pinned = join(homedir(), '.blood', 'toolchains', 'v0.0.25', 'blood');
  if (existsSync(pinned)) return pinned;
  const def = join(homedir(), '.blood', 'bin', 'blood');
  if (existsSync(def)) return def;
  return 'blood';
}

const BLOOD = resolveBloodBin();

function findRustc() {
  if (process.env.RUSTC && existsSync(process.env.RUSTC)) return process.env.RUSTC;
  const cargoRustc = join(homedir(), '.cargo', 'bin', 'rustc');
  if (existsSync(cargoRustc)) return cargoRustc;
  return 'rustc';
}

function writeRustOracleSource(outPath) {
  const rngPath = JSON.stringify(join(rustSimSrc, 'rng.rs'));
  const scenarioPath = JSON.stringify(join(rustSimSrc, 'scenario.rs'));
  const dentalPath = JSON.stringify(join(rustSimSrc, 'dental.rs'));

  const src = `
#![allow(dead_code)]

#[path = ${rngPath}]
pub mod rng;

#[path = ${scenarioPath}]
pub mod scenario;

#[path = ${dentalPath}]
pub mod dental;

pub use rng::Rng;
pub use scenario::{Scenario, TimeOfDay};
pub use dental::DentalScenario;

#[derive(Debug, Clone)]
pub struct SimItem {
    pub id: String,
    pub title: String,
    pub body: String,
    pub source_type: String,
    pub category: String,
    pub score: f64,
    pub status: String,
    pub minutes_ago: i64,
    pub metadata: Option<()>,
}

#[derive(Debug, Clone)]
pub struct SimLogEntry {
    pub minutes_ago: i64,
    pub text: String,
    pub entry_type: String,
}

#[derive(Debug, Clone)]
pub struct SimMetrics {
    pub waiting_room: u32,
    pub avg_wait_minutes: u32,
    pub on_time_rate: u32,
    pub no_show_rate: u32,
    pub appointments_total: u32,
    pub appointments_completed: u32,
    pub automations_today: u32,
    pub calls_processed: u32,
    pub confirmations_sent: u32,
    pub eligibility_checked: u32,
    pub recalls_contacted: u32,
    pub agents_completed: u32,
    pub agents_awaiting: u32,
    pub human_decisions: u32,
}

#[derive(Debug, Clone)]
pub struct SimState {
    pub items: Vec<SimItem>,
    pub activity_log: Vec<SimLogEntry>,
    pub metrics: SimMetrics,
    pub time_of_day: String,
    pub simulation_time: i64,
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\\\\""),
            '\\\\' => out.push_str("\\\\\\\\"),
            '\\n' => out.push_str("\\\\n"),
            '\\r' => out.push_str("\\\\r"),
            '\\t' => out.push_str("\\\\t"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn format_metrics(m: &SimMetrics) -> String {
    format!(
        "{{\\"waitingRoom\\":{},\\"avgWaitMinutes\\":{},\\"onTimeRate\\":{},\\"noShowRate\\":{},\\"appointmentsTotal\\":{},\\"appointmentsCompleted\\":{},\\"automationsToday\\":{},\\"callsProcessed\\":{},\\"confirmationsSent\\":{},\\"eligibilityChecked\\":{},\\"recallsContacted\\":{},\\"agentsCompleted\\":{},\\"agentsAwaiting\\":{},\\"humanDecisions\\":{}}}",
        m.waiting_room,
        m.avg_wait_minutes,
        m.on_time_rate,
        m.no_show_rate,
        m.appointments_total,
        m.appointments_completed,
        m.automations_today,
        m.calls_processed,
        m.confirmations_sent,
        m.eligibility_checked,
        m.recalls_contacted,
        m.agents_completed,
        m.agents_awaiting,
        m.human_decisions
    )
}

fn format_item(it: &SimItem) -> String {
    format!(
        "{{\\"id\\":{},\\"title\\":{},\\"body\\":{},\\"sourceType\\":{},\\"category\\":{},\\"score\\":{:.17},\\"status\\":{},\\"minutesAgo\\":{}}}",
        json_escape(&it.id),
        json_escape(&it.title),
        json_escape(&it.body),
        json_escape(&it.source_type),
        json_escape(&it.category),
        it.score,
        json_escape(&it.status),
        it.minutes_ago
    )
}

fn format_log_entry(e: &SimLogEntry) -> String {
    format!(
        "{{\\"minutesAgo\\":{},\\"text\\":{},\\"entryType\\":{}}}",
        e.minutes_ago,
        json_escape(&e.text),
        json_escape(&e.entry_type)
    )
}

fn format_state(s: &SimState) -> String {
    let items: Vec<String> = s.items.iter().map(format_item).collect();
    let log: Vec<String> = s.activity_log.iter().map(format_log_entry).collect();
    format!(
        "{{\\"items\\":[{}],\\"activityLog\\":[{}],\\"metrics\\":{},\\"timeOfDay\\":{},\\"simulationTime\\":{}}}",
        items.join(","),
        log.join(","),
        format_metrics(&s.metrics),
        json_escape(&s.time_of_day),
        s.simulation_time
    )
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 4 {
        eprintln!("usage: oracle <state|from-timestamp> <a:u64|i64> <b:i64>");
        std::process::exit(2);
    }
    let state = match args[1].as_str() {
        "state" => {
            let seed: u64 = args[2].parse().expect("seed");
            let ts: i64 = args[3].parse().expect("ts");
            DentalScenario::generate(seed, ts)
        }
        "from-timestamp" => {
            let ts_secs: i64 = args[2].parse().expect("ts_secs");
            let at_ms: i64 = args[3].parse().expect("at_ms");
            let day_seed = (ts_secs / 86400) as u64;
            DentalScenario::generate(day_seed, at_ms)
        }
        other => panic!("unknown cmd: {}", other),
    };
    println!("{}", format_state(&state));
}
`;
  writeFileSync(outPath, src, 'utf8');
}

function diffStates(label, expected, actual) {
  const diffs = [];

  if (expected.timeOfDay !== actual.timeOfDay) {
    diffs.push(`timeOfDay: expected=${expected.timeOfDay} actual=${actual.timeOfDay}`);
  }
  if (expected.simulationTime !== actual.simulationTime) {
    diffs.push(`simulationTime: expected=${expected.simulationTime} actual=${actual.simulationTime}`);
  }

  // Metrics
  const metricKeys = Object.keys(expected.metrics);
  for (const k of metricKeys) {
    if (expected.metrics[k] !== actual.metrics[k]) {
      diffs.push(`metrics.${k}: expected=${expected.metrics[k]} actual=${actual.metrics[k]}`);
    }
  }
  if (Object.keys(actual.metrics).length !== metricKeys.length) {
    diffs.push(`metrics key count mismatch: expected=${metricKeys.length} actual=${Object.keys(actual.metrics).length}`);
  }

  // Items
  if (expected.items.length !== actual.items.length) {
    diffs.push(`items.length: expected=${expected.items.length} actual=${actual.items.length}`);
  } else {
    for (let i = 0; i < expected.items.length; i++) {
      const a = expected.items[i];
      const b = actual.items[i];
      for (const k of ['id', 'title', 'body', 'sourceType', 'category', 'status', 'minutesAgo']) {
        if (a[k] !== b[k]) {
          diffs.push(`items[${i}].${k}: expected=${JSON.stringify(a[k])} actual=${JSON.stringify(b[k])}`);
        }
      }
      const scoreDiff = Math.abs(a.score - b.score);
      if (Number.isNaN(scoreDiff) || scoreDiff > 1e-12) {
        diffs.push(`items[${i}].score: expected=${a.score} actual=${b.score} (diff=${scoreDiff})`);
      }
      if ('metadata' in b) {
        diffs.push(`items[${i}] unexpectedly contains metadata key`);
      }
    }
  }

  // Activity log
  if (expected.activityLog.length !== actual.activityLog.length) {
    diffs.push(`activityLog.length: expected=${expected.activityLog.length} actual=${actual.activityLog.length}`);
  } else {
    for (let i = 0; i < expected.activityLog.length; i++) {
      const a = expected.activityLog[i];
      const b = actual.activityLog[i];
      for (const k of ['minutesAgo', 'text', 'entryType']) {
        if (a[k] !== b[k]) {
          diffs.push(`activityLog[${i}].${k}: expected=${JSON.stringify(a[k])} actual=${JSON.stringify(b[k])}`);
        }
      }
    }
  }

  if (diffs.length > 0) {
    const preview = diffs.slice(0, 10).join('\n  ');
    throw new Error(`[${label}] ${diffs.length} difference(s):\n  ${preview}`);
  }
}

async function runWasmOracle(wasmPath, cases, fromTsCase) {
  const wasmBytes = readFileSync(wasmPath);
  if (!WebAssembly.validate(wasmBytes)) {
    throw new Error('WebAssembly.validate() returned false for simulation_wasm');
  }
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const exports = instance.exports;
  if (typeof exports.__wasm_call_ctors === 'function') {
    exports.__wasm_call_ctors();
  }

  const decoder = new TextDecoder('utf-8');

  function readJson(fnName, a, b, lenHint) {
    const len = lenHint ?? (exports[fnName](a, b, 0, 0) >>> 0);
    const ptr = exports.blood_alloc(len, 16) >>> 0;
    if (ptr === 0) throw new Error(`blood_alloc(${len}) returned 0`);
    try {
      const written = exports[fnName](a, b, ptr, len) >>> 0;
      if (written !== len) {
        throw new Error(`${fnName}: expected len ${len}, got ${written}`);
      }
      const view = new Uint8Array(exports.memory.buffer, ptr, len);
      return JSON.parse(decoder.decode(view));
    } finally {
      exports.blood_free(ptr, len);
    }
  }

  const results = new Map();
  for (const tc of cases) {
    const seed = BigInt(tc.seed);
    const ts = BigInt(tc.ts);
    const expectedLen = exports.sim_state_json_len(seed, ts) >>> 0;
    const state = readJson('sim_state_json', seed, ts, expectedLen);
    const metrics = readJson('sim_metrics_json', seed, ts);
    results.set(tc.name, { state, metrics });
  }

  const fromTsState = readJson(
    'sim_from_timestamp_json',
    BigInt(fromTsCase.tsSecs),
    BigInt(fromTsCase.atMs)
  );

  return { results, fromTsState };
}

async function main() {
  const workDir = mkdtempSync(join(tmpdir(), 'sim-blood-oracle-'));
  try {
    const rustSrcPath = join(workDir, 'oracle.rs');
    const rustBinPath = join(workDir, 'rust-oracle');
    const bloodCliPath = join(workDir, 'simulation-cli');
    const bloodWasmPath = join(workDir, 'simulation.wasm');

    // 1. Compile Rust oracle from unmodified packages/simulation/src/*.rs
    writeRustOracleSource(rustSrcPath);
    const rustc = findRustc();
    execFileSync(rustc, ['-O', rustSrcPath, '-o', rustBinPath], { stdio: 'inherit' });

    // 2. Build Blood CLI (release) & Wasm cdylib (release)
    execFileSync(
      BLOOD,
      ['build', 'simulation_cli.main', '--release', '-o', bloodCliPath],
      { cwd: pkgRoot, stdio: 'inherit' }
    );
    execFileSync(
      BLOOD,
      ['build', 'simulation_wasm', '--release', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', bloodWasmPath],
      { cwd: pkgRoot, stdio: 'inherit' }
    );

    const cases = [
      { name: 'early_morning_monday', seed: '12345', ts: '1705928400000' },
      { name: 'morning_tuesday', seed: '12345', ts: '1706027400000' },
      { name: 'midday_wednesday', seed: '987654321', ts: '1706121900000' },
      { name: 'afternoon_thursday', seed: '42', ts: '1706217300000' },
      { name: 'late_afternoon_friday', seed: '777777', ts: '1706311800000' },
      { name: 'evening_friday', seed: '12345', ts: '1706328000000' },
      { name: 'weekend_sunday', seed: '2026', ts: '1706461200000' },
      { name: 'seed_zero_fallback', seed: '0', ts: '1705849200000' },
      { name: 'negative_timestamp', seed: '42', ts: '-86400000' },
    ];

    const fromTsCase = { tsSecs: '1706027400', atMs: '1706027400000' };

    // 3. Instantiate and invoke Blood Wasm in Node
    const wasmData = await runWasmOracle(bloodWasmPath, cases, fromTsCase);

    // 4. Compare Rust vs Blood CLI vs Blood Wasm across all cases
    for (const tc of cases) {
      const rustJson = execFileSync(rustBinPath, ['state', tc.seed, tc.ts], { encoding: 'utf8' });
      const rustState = JSON.parse(rustJson);

      const bloodJson = execFileSync(bloodCliPath, ['state', '--seed', tc.seed, '--ts', tc.ts], { encoding: 'utf8' });
      const bloodState = JSON.parse(bloodJson);

      diffStates(`CLI:${tc.name}`, rustState, bloodState);

      // Subcommands parity: items, metrics, log --count 10
      const bloodItems = JSON.parse(execFileSync(bloodCliPath, ['items', '--seed', tc.seed, '--ts', tc.ts], { encoding: 'utf8' }));
      if (bloodItems.length !== rustState.items.length) {
        throw new Error(`[CLI items:${tc.name}] length mismatch`);
      }
      const bloodMetrics = JSON.parse(execFileSync(bloodCliPath, ['metrics', '--seed', tc.seed, '--ts', tc.ts], { encoding: 'utf8' }));
      if (JSON.stringify(bloodMetrics) !== JSON.stringify(bloodState.metrics)) {
        throw new Error(`[CLI metrics:${tc.name}] mismatch`);
      }
      const bloodLog10 = JSON.parse(execFileSync(bloodCliPath, ['log', '--seed', tc.seed, '--ts', tc.ts, '--count', '10'], { encoding: 'utf8' }));
      const expectedLog10 = rustState.activityLog.slice(0, 10);
      if (JSON.stringify(bloodLog10) !== JSON.stringify(expectedLog10)) {
        throw new Error(`[CLI log --count 10:${tc.name}] mismatch`);
      }

      // Wasm parity
      const wasmEntry = wasmData.results.get(tc.name);
      diffStates(`WASM:${tc.name}`, rustState, wasmEntry.state);
      if (JSON.stringify(wasmEntry.metrics) !== JSON.stringify(bloodState.metrics)) {
        throw new Error(`[WASM metrics:${tc.name}] mismatch`);
      }

      console.log(
        `PASS ${tc.name}: timeOfDay=${bloodState.timeOfDay} items=${bloodState.items.length} log=${bloodState.activityLog.length} (CLI + Wasm == Rust, 0 diffs)`
      );
    }

    // 5. from-timestamp parity (Rust vs CLI vs Wasm)
    const rustFromTs = JSON.parse(
      execFileSync(rustBinPath, ['from-timestamp', fromTsCase.tsSecs, fromTsCase.atMs], { encoding: 'utf8' })
    );
    const bloodFromTs = JSON.parse(
      execFileSync(bloodCliPath, ['from-timestamp', '--ts', fromTsCase.tsSecs, '--at', fromTsCase.atMs], { encoding: 'utf8' })
    );
    diffStates('CLI:from-timestamp', rustFromTs, bloodFromTs);
    diffStates('WASM:from-timestamp', rustFromTs, wasmData.fromTsState);
    console.log(
      `PASS from-timestamp: timeOfDay=${bloodFromTs.timeOfDay} items=${bloodFromTs.items.length} log=${bloodFromTs.activityLog.length} (CLI + Wasm == Rust, 0 diffs)`
    );

    console.log(`\nALL ${cases.length + 1} SIMULATION ORACLE CASES PASSED WITH 0 DIFFERENCES (Rust == Blood CLI == Blood Wasm).`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('ORACLE FAILED:', err);
  process.exit(1);
});
