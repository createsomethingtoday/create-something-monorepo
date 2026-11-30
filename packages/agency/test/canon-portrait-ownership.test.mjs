import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
test('current mobile artwork cannot replace the dated Canon portrait', async () => {
  const scenes = await readFile(new URL('src/lib/data/canonAgencyScenes.ts', root), 'utf8');
  const css = await readFile(new URL('src/lib/styles/openai-dots.css', root), 'utf8');
  const welcome = scenes.match(/export const agencyWelcomeScene = \{([\s\S]*?)\} as const/)[1];
  const current = welcome.match(/mobileSrc: base \+ '([^']+)'/)[1];
  assert.notEqual(current, 'hero-portrait-v1.webp', 'The standalone Agency owns this URL for dated history');
  assert.equal(digest(await readFile(new URL('static/images/canon-agency-v1/hero-portrait-v1.webp', root))),
    '5c757719910287ef3d2c9ecb7bdf73bd95804be2164fa1ecd52a497f913dcd88');
  assert.equal(digest(await readFile(new URL('static/images/canon-agency-v1/' + current, root))),
    'c6b16614fd293b8df5f016640cc33bf849c6df9a323141bc48c1295eb1da5787');
  assert(css.includes(`background:url('/images/canon-agency-v1/${current}')`));
  assert(!css.includes("background:url('/images/canon-agency-v1/hero-portrait-v1.webp')"));
});
