import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildNearNameCandidateFormula,
  checkTemplateNameRules,
  editDistanceUpToOne,
  findCategoryWords,
  findNearNames,
  isNearNameCandidate,
  nameParts,
  soundKey
} from './template-name-rules.ts';

// Marketplace category and tag names (public on the Marketplace).
const LABELS = [
  'Agency',
  'Clinic & Pharmacy',
  'Law Firm & Attorney',
  'Interior Design',
  'Finance & Accounting',
  'Real Estate',
  'One Page',
  'Church',
  'Resume & CV',
  'Other'
];

const kinds = (name: string) => findCategoryWords(name, LABELS).map((f) => `${f.kind}:${f.part}>${f.word}`);

test('a full label is found as a whole word or phrase, not inside another word', () => {
  assert.deepEqual(kinds('Horizon Agency'), ['label:agency>Agency']);
  assert.deepEqual(kinds('Best Real Estate Theme'), ['label:real estate>Real Estate']);
  assert.deepEqual(kinds('Otherset').filter((k) => k.startsWith('label')), []);
});

test('one word of a multi-word label is found as a whole word', () => {
  assert.deepEqual(kinds('Linden Clinic'), ['word:clinic>clinic']);
  assert.deepEqual(kinds('Harbor Law').filter((k) => k.startsWith('word')), ['word:law>law']);
});

test('a general word of a label does not count alone', () => {
  assert.deepEqual(kinds('Solo One'), []);
  assert.deepEqual(kinds('OneLife'), []);
  assert.deepEqual(kinds('Real'), []);
});

test('a label word is found as a part of a joined name', () => {
  assert.deepEqual(kinds('NorthChurch'), ['joined-word:church>church']);
  assert.deepEqual(
    kinds('ResumeQ').filter((k) => k.startsWith('joined')),
    ['joined-word:resume>resume']
  );
  assert.deepEqual(nameParts('PharmaGo'), ['pharma', 'go']);
});

test('a label word cut short is "truncated": PharmaGo', () => {
  assert.deepEqual(kinds('PharmaGo'), ['truncated:pharma>pharmacy']);
});

test('a coined name with a theme root is "prefix" only: Lawency', () => {
  assert.deepEqual(kinds('Lawency'), ['prefix:lawency>law']);
  assert.deepEqual(kinds('Finvelle'), []);
});

test('one edit from a label word is "misspelled": Agencey, Interion', () => {
  assert.deepEqual(kinds('Agencey'), ['misspelled:agencey>agency']);
  assert.deepEqual(kinds('Interion'), ['misspelled:interion>interior']);
});

test('a different real word is not a misspelled label word; a singular of the label word is', () => {
  const labels = ['Charity & Fundraising', 'Health & Nutrition', 'Classes & Courses'];
  const misspelled = (name: string) =>
    findCategoryWords(name, labels)
      .filter((f) => f.kind === 'misspelled')
      .map((f) => `${f.part}>${f.word}`);
  assert.deepEqual(misspelled('Clarity'), []);
  assert.deepEqual(misspelled('Hearth'), []);
  assert.deepEqual(misspelled('Charitty'), ['charitty>charity']);
  assert.deepEqual(misspelled('Good Course'), ['course>courses']);
});

test('no labels, no findings', () => {
  assert.deepEqual(findCategoryWords('Horizon Agency', []), []);
});

test('edit distance: one replaced, added, removed or exchanged letter is 1', () => {
  assert.equal(editDistanceUpToOne('kryon', 'kyron'), 1);
  assert.equal(editDistanceUpToOne('hirova', 'mirova'), 1);
  assert.equal(editDistanceUpToOne('bentro', 'bento'), 1);
  assert.equal(editDistanceUpToOne('bento', 'bentro'), 1);
  assert.equal(editDistanceUpToOne('kryon', 'kryon'), 0);
  assert.equal(editDistanceUpToOne('kryon', 'kyrno'), 2);
  assert.equal(editDistanceUpToOne('abcd', 'badc'), 2);
});

test('near names carry the kind of the edit', () => {
  const live = ['Kyron', 'Kreon', 'Mirova', 'Ripple', 'Arqline', 'Bento', 'Unrelated'];
  assert.deepEqual(findNearNames('Kryon', live), [
    { rule: 'near-name', kind: 'swap', name: 'Kyron' },
    { rule: 'near-name', kind: 'substitution', name: 'Kreon' }
  ]);
  assert.deepEqual(findNearNames('Hirova', live).map((f) => f.kind), ['substitution']);
  assert.deepEqual(findNearNames('Ripplee', live).map((f) => f.kind), ['same-sound']);
  assert.deepEqual(findNearNames('Arcline', live).map((f) => f.kind), ['same-sound']);
  assert.deepEqual(findNearNames('Bentro', live).map((f) => f.kind), ['insertion']);
});

test('the same name in another case or spacing is not a near name', () => {
  assert.deepEqual(findNearNames('Forma Arc', ['FormaArc', 'forma-arc']), []);
});

test('a live template is not a near name of itself, and the formula leaves its own name out', () => {
  assert.deepEqual(findNearNames('Kyron', ['Kyron', 'KYRON', 'Ky-ron']), []);
  assert.match(buildNearNameCandidateFormula('Kyron') ?? '', / != 'kyron'/);
});

test('sound key: spellings that read the same are equal', () => {
  assert.equal(soundKey('Arcline'), soundKey('Arqline'));
  assert.equal(soundKey('Moddo'), soundKey('Modo'));
  assert.notEqual(soundKey('Kyron'), soundKey('Kryon'));
});

test('every one-edit name is a candidate, and the formula asks for the same thing', () => {
  const pairs = [
    ['Kryon', 'Kyron'],
    ['Hirova', 'Mirova'],
    ['Bentro', 'Bento'],
    ['Bento', 'Bentro'],
    ['Xeon', 'Xeo'],
    ['Nova', 'Nora'],
    ['Ab', 'Abc']
  ];
  for (const [name, other] of pairs) {
    assert.equal(isNearNameCandidate(name, other), true, `${name} / ${other}`);
  }
  assert.equal(isNearNameCandidate('Kryon', 'Kryon'), false);
  assert.equal(isNearNameCandidate('Kryon', 'Mxyzo'), false);

  const formula = buildNearNameCandidateFormula("Kry on's") ?? '';
  assert.match(formula, /FIND\('Published', \{🚀Marketplace Status\}\) > 0/);
  assert.match(formula, /LEN\(.+\) >= 6, LEN\(.+\) <= 8/);
  assert.match(formula, /LEFT\(.+, 3\) = 'kry'/);
  assert.match(formula, /RIGHT\(.+, 3\) = 'n\\'s'/);
  assert.equal(buildNearNameCandidateFormula('  '), null);
});

test('both tests in one call', () => {
  const findings = checkTemplateNameRules('Kryon Agency', { labels: LABELS, liveNames: ['Kyron Agency'] });
  assert.deepEqual(
    findings.map((f) => `${f.rule}:${f.kind}`),
    ['category-word:label', 'near-name:swap']
  );
});
