// Run with node scripts/smoke-shivworks.mjs on a WebGPU-capable Chrome host.
// Intercept all requests so the production origin never receives test traffic.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = 'https://createsomething.agency/shivworks/';
const root = new URL('../static/shivworks/', import.meta.url);
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  const failures = [];
  const loaded = new Set();
  page.on('pageerror', error => failures.push(error.message));
  page.on('console', message => {
    if (message.text().includes('[bones gpu]')) failures.push(message.text());
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(base)) return route.abort();
    const name = url.pathname.slice(new URL(base).pathname.length) || 'index.html';
    const file = new URL(name, root);
    if (!file.href.startsWith(root.href)) return route.abort();
    try {
      const path = fileURLToPath(file);
      const bytes = await readFile(path);
      if (/\.(scene|mat|txt|glb|bgi)$/.test(name) || name === 'game.wasm') {
        const version = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
        if (url.searchParams.get('v') !== version) failures.push('Wrong asset version for ' + name);
      }
      loaded.add(name);
      await route.fulfill({ path, headers: {
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Opener-Policy': 'same-origin'
      } });
    } catch (error) {
      // Bones probes for an optional offline scene cache before parsing the scene.
      if (name !== 'urban.scene.baked' || error.code !== 'ENOENT') failures.push(error.message);
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__swLoad?.done && window.bones?.stands(), null, { timeout: 90000 });
  await page.keyboard.press('Enter', { delay: 180 });
  await page.waitForFunction(() => window.bones.frames >= 40, null, { timeout: 60000 });
  const state = await page.evaluate(() => ({ frames: window.bones.frames, errors: window.bones.errors() }));
  assert.deepEqual(failures, []);
  assert.equal(state.errors, 0);
  for (const name of ['urban.scene', 'game.wasm', 'characters/player_fp_arms_hd.glb']) assert.ok(loaded.has(name), name);
  console.log({ ...state, files: loaded.size });
} finally {
  await browser.close();
}
