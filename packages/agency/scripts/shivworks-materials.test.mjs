import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../static/shivworks/', import.meta.url);
test('ShivWorks loads character assignments without publishing source-map paths', () => {
  const host = readFileSync(new URL('host.js', root), 'utf8');
  const tables = host.split('// Character material tables\n')[1]?.split('// End material tables')[0];
  assert.ok(tables);
  const ready = new Map();
  new Function('ready', tables)(ready);
  const names = ['civ_blade', 'civ_flanker', 'civ_heavy', 'civ_hoodie', 'civ_leather',
    'civ_panhandler', 'player_defender', 'player_fp_arms', 'player_fp_arms_hd', 'rock_sparring'];
  assert.equal(ready.size, names.length);
  for (const name of names) {
    const arms = name.startsWith('player_fp_arms');
    const eyes = arms ? 'none' : name === 'rock_sparring' ? 'eye_ball' : 'eye_9';
    const hair = eyes === 'eye_9' ? 'hair_8, hair_12' : 'none';
    const key = 'characters/' + name + '.map';
    assert.deepEqual(ready.get(key), new TextEncoder().encode(
      'skin = none\neyes = ' + eyes + '\nhair = ' + hair + '\n'), key);
  }
  assert.deepEqual(readdirSync(root, { recursive: true }).filter(name => /\.map$/i.test(name)), []);
});
