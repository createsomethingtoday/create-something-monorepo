import { describe, expect, it } from 'vitest';

import { maskToolResult } from './credentials-mask.js';
import { PRIVATE_TEXT_KEYS, WITHHELD_PREFIX, withheldFlag, withholdPrivateText, withholdToolResult } from './private-text.js';
import { FIELD_IDS } from './schema.js';

// Made-up values. Each one has a shape that a pattern mask can miss: the point of this module is that no pattern is needed.
const SHAPES = [
  'Pass - Zxcvbn9913',
  'PIN 482913 for the demo',
  'password (Zxcvbn9942)',
  'u/p: demo/Zxcvbn9941',
  'Log in: demo / tulip',
  'Login demo then password tulip',
  'Demo account: demo / tulip',
  'Kennwort Zxcvbn9927',
  'email demo@example.test password tulip',
  'use demo and tulip on the first screen',
  'tulip',
];

describe('withholdPrivateText', () => {
  it.each(SHAPES)('gives a flag and no part of the notes text for %j', (text) => {
    const out = withholdPrivateText({ asset: { assetId: 'recTESTASSET000001', name: 'Sample App', notes: text } });
    expect(out.asset.notes.startsWith(WITHHELD_PREFIX)).toBe(true);
    for (const word of text.split(/[^A-Za-z0-9@.]+/).filter((part) => part.length >= 5 && !/^(?:characters|present|withheld|profile|words)$/i.test(part))) {
      expect(out.asset.notes).not.toContain(word);
    }
    expect(out.asset.name).toBe('Sample App');
  });

  it('says how long the text is and whether it holds a sign-in word', () => {
    expect(withheldFlag('Use the demo site.')).toBe(`${WITHHELD_PREFIX} text is present, 18 characters, sign-in words no]`);
    expect(withheldFlag('Login: demo / tulip')).toBe(`${WITHHELD_PREFIX} text is present, 19 characters, sign-in words yes]`);
  });

  it('keeps an empty or absent notes field as it is', () => {
    expect(withholdPrivateText({ notes: '' })).toEqual({ notes: '' });
    expect(withholdPrivateText({ notes: null })).toEqual({ notes: null });
    expect(withholdPrivateText({ notes: '   ' })).toEqual({ notes: '   ' });
    expect(withholdPrivateText({ name: 'x' })).toEqual({ name: 'x' });
  });

  it('reads the key by its mapped name, its field id and its field name', () => {
    expect(PRIVATE_TEXT_KEYS).toContain(FIELD_IDS.assets.notes);
    for (const key of ['notes', 'Notes', FIELD_IDS.assets.notes, 'creatorNotes', 'creator_notes', 'notesToReviewer', 'Notes for the review team', '\u{1F4DD}Notes']) {
      const out = withholdPrivateText({ [key]: 'Login: demo / tulip' }) as Record<string, string>;
      expect(out[key]).not.toContain('tulip');
    }
  });

  it('keeps text that the review team writes and published listing text', () => {
    const record = {
      hold_notes: 'Waits for Legal.',
      exception_decision_notes: 'Approved for one release.',
      note: 'A note of the bot on its own proposal.',
      descriptionShort: 'Sync your CMS.',
      descriptionLongHtml: '<p>Sign in with your account to start.</p>',
      reviewFeedback: 'Please add a privacy policy.',
      notes: [{ field: 'website', message: 'not a URL' }],
    };
    expect(withholdPrivateText(record)).toEqual(record);
  });

  it('withholds a ticket comment that the review team did not write, with the names and addresses of its files', () => {
    const thread = {
      comments: [
        { id: 1, isPublic: true, author: { id: 5, name: 'Reviewer', role: 'agent', email: null }, body: 'Please send test steps.', attachments: [] },
        { id: 2, isPublic: true, author: { id: 9, name: 'Dev', role: 'end-user', email: null }, body: 'Sure: demo / tulip', attachments: [{ fileName: 'tulip.png', contentType: 'image/png', url: 'https://files.example.test/tulip' }] },
        { id: 3, isPublic: true, author: { id: null, name: null, role: null, email: null }, body: 'tulip again', attachments: [] },
        { id: 4, isPublic: false, author: { id: 6, name: 'Lead', role: 'admin', email: null }, body: 'Internal: looks fine.', attachments: [] },
      ],
    };
    const out = withholdPrivateText({ thread }).thread.comments;
    expect(out[0]).toEqual(thread.comments[0]);
    expect(out[3]).toEqual(thread.comments[3]);
    expect(JSON.stringify([out[1], out[2]])).not.toContain('tulip');
    expect(out[1]!.attachments).toEqual([{ fileName: null, contentType: 'image/png', url: null }]);
    expect(out[1]!.author).toEqual(thread.comments[1]!.author);
  });

  it('withholds a review comment of a creator and keeps one of a reviewer', () => {
    const comments = [
      { id: 'a', authorRole: 'creator', body: 'The login is demo / tulip', visibility: 'released' },
      { id: 'b', authorRole: 'reviewer', body: 'Thanks, checked.', visibility: 'released' },
      { id: 'c', authorRole: 'system', body: 'Version 2 submitted.', visibility: 'released' },
    ];
    const out = withholdPrivateText({ reviewComments: comments }).reviewComments;
    expect(out[0]!.body.startsWith(WITHHELD_PREFIX)).toBe(true);
    expect(out[1]).toEqual(comments[1]);
    expect(out[2]).toEqual(comments[2]);
  });

  it('reads a record inside a JSON string, and leaves a flag as it is on a second pass', () => {
    const inner = JSON.stringify({ notes: 'Login: demo / tulip' });
    const once = withholdPrivateText({ raw: inner });
    expect(once.raw).not.toContain('tulip');
    expect(withholdPrivateText(once)).toEqual(once);
  });
});

describe('withholdToolResult', () => {
  it('changes the JSON text of a tool answer and keeps its spacing', () => {
    const data = { ok: true, data: { asset: { name: 'Sample App', notes: 'Pass - Zxcvbn9913', credentials: 'demo / tulip' } } };
    for (const text of [JSON.stringify(data), JSON.stringify(data, null, 2)]) {
      const out = maskToolResult(withholdToolResult({ content: [{ type: 'text', text }] }));
      const payload = JSON.parse(out.content![0]!.text!) as typeof data;
      expect(payload.data.asset.notes.startsWith(WITHHELD_PREFIX)).toBe(true);
      expect(payload.data.asset.credentials).toMatch(/^\[masked/);
      expect(out.content![0]!.text).not.toContain('tulip');
      expect(out.content![0]!.text).not.toContain('Zxcvbn9913');
      expect(out.content![0]!.text!.includes('\n')).toBe(text.includes('\n'));
    }
  });

  it('gives back the same text when nothing is private', () => {
    const text = JSON.stringify({ ok: true, data: { name: 'Sample App' } });
    expect(withholdToolResult({ content: [{ type: 'text', text }] }).content![0]!.text).toBe(text);
    expect(withholdToolResult({ content: [{ type: 'text', text: 'plain words' }] }).content![0]!.text).toBe('plain words');
  });

  it('reads structuredContent and an embedded resource', () => {
    const out = withholdToolResult({
      content: [{ type: 'resource', resource: { uri: 'x://y', text: JSON.stringify({ notes: 'Kennwort Zxcvbn9927' }) } }],
      structuredContent: { notes: 'Kennwort Zxcvbn9927' },
    });
    expect(JSON.stringify(out)).not.toContain('Zxcvbn9927');
  });
});
