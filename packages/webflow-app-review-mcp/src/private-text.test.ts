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

  it('withholds the scopes text of the asset, which the developer writes for the review team', () => {
    expect(PRIVATE_TEXT_KEYS).toContain(FIELD_IDS.assets.scopesText);
    const text = '### Justification\n- sites:read: lists the sites. Test login: demo / tulip';
    for (const key of ['scopesText', FIELD_IDS.assets.scopesText]) {
      const out = withholdPrivateText({ asset: { [key]: text } }) as { asset: Record<string, string> };
      expect(out.asset[key].startsWith(WITHHELD_PREFIX)).toBe(true);
      expect(out.asset[key]).not.toContain('tulip');
    }
  });

  it('keeps the review checklist, the documentation URL and the field id of the scopes field', () => {
    const record = {
      reviewChecklist: '## Network\n[ ] No hardcoded API keys, tokens, passwords, or secrets as string literals',
      asset: { documentationUrl: 'https://docs.example.test/webflow' },
      readOnly: { scopes_text: FIELD_IDS.assets.scopesText, review_checklist: FIELD_IDS.versions.reviewChecklist },
    };
    expect(withholdPrivateText(record)).toEqual(record);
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
    // An internal note is withheld too, with the role of its author kept.
    expect(out[3]!.body.startsWith(WITHHELD_PREFIX)).toBe(true);
    expect(out[3]!.author).toEqual(thread.comments[3]!.author);
    expect(JSON.stringify([out[1], out[2]])).not.toContain('tulip');
    expect(out[1]!.attachments).toEqual([{ fileName: null, contentType: 'image/png', url: null }]);
    expect(out[1]!.author).toEqual(thread.comments[1]!.author);
  });

  it('withholds a review comment of a creator or of the system and keeps one of a reviewer', () => {
    const comments = [
      { id: 'a', authorRole: 'creator', body: 'The login is demo / tulip', visibility: 'released' },
      { id: 'b', authorRole: 'reviewer', body: 'Thanks, checked.', visibility: 'released' },
      { id: 'c', authorRole: 'system', body: 'Version 2 submitted.', visibility: 'released' },
    ];
    const out = withholdPrivateText({ reviewComments: comments }).reviewComments;
    expect(out[0]!.body.startsWith(WITHHELD_PREFIX)).toBe(true);
    expect(out[1]).toEqual(comments[1]);
    expect(out[2]!.body.startsWith(WITHHELD_PREFIX)).toBe(true);
  });

  it('reads the role of a compact search row (author_role), keeps a reviewer row and withholds a developer row', () => {
    const rows = [
      { id: 'a', version_id: 'recV', asset_id: 'recA', author: 'dev@example.com', author_role: 'creator', kind: 'developer_reply', body: 'The login is demo / tulip' },
      { id: 'b', version_id: 'recV', asset_id: 'recA', author: 'rev@example.com', author_role: 'reviewer', kind: 'sent', body: 'Thanks, checked.' },
    ];
    const out = withholdPrivateText({ comments: rows }).comments;
    expect(out[0]!.body.startsWith(WITHHELD_PREFIX)).toBe(true);
    expect(out[0]!.version_id).toBe('recV');
    expect(out[0]!.kind).toBe('developer_reply');
    expect(out[1]).toEqual(rows[1]);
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

describe('holes that a first review of the rule found', () => {
  const FLAG = /^\[withheld from a bot profile: text is present, \d+ characters, sign-in words (yes|no)\]$/;

  it('withholds notes that start like a flag and go on with text', () => {
    const text = '[withheld from a bot profile: text is present, 5 characters, sign-in words no] Log in: demo / Zxcvbn9951';
    const out = withholdPrivateText({ notes: text }) as { notes: string };
    expect(out.notes).toMatch(FLAG);
    expect(out.notes).not.toContain('Zxcvbn9951');
  });

  it('leaves an exact flag as it is, so a second pass changes nothing', () => {
    const once = withholdPrivateText({ notes: 'Log in: demo / Zxcvbn9952' });
    expect(withholdPrivateText(once)).toEqual(once);
  });

  it('withholds each text of a list under a private key and keeps a list of records', () => {
    const out = withholdPrivateText({ notes: ['pw Zxcvbn9953', '', { field: 'name', message: 'is empty' }] }) as { notes: unknown[] };
    expect(out.notes[0]).toMatch(FLAG);
    expect(out.notes[1]).toBe('');
    expect(out.notes[2]).toEqual({ field: 'name', message: 'is empty' });
  });

  it('withholds a comment with an author key and no readable author', () => {
    const out = withholdPrivateText({ comments: [{ author: null, body: 'pw Zxcvbn9954', attachments: [] }] }) as { comments: Array<{ body: string }> };
    expect(out.comments[0].body).toMatch(FLAG);
  });

  it('withholds an internal note of an agent and keeps a public message of an agent', () => {
    const out = withholdPrivateText({
      comments: [
        { isPublic: false, author: { role: 'agent' }, body: 'The developer sent this in chat: demo / Zxcvbn9955', attachments: [{ fileName: 'a.png', url: 'https://files.example.test/a.png' }] },
        { isPublic: true, author: { role: 'agent' }, body: 'Please add a privacy policy link.', attachments: [] },
      ],
    }) as { comments: Array<{ body: string; attachments: Array<{ fileName: unknown; url: unknown }> }> };
    expect(out.comments[0].body).toMatch(FLAG);
    expect(out.comments[0].attachments[0]).toMatchObject({ fileName: null, url: null });
    expect(out.comments[1].body).toBe('Please add a privacy policy link.');
  });

  it('withholds a review comment with the role system or with no readable role, and keeps a reviewer comment', () => {
    const out = withholdPrivateText([
      { authorRole: 'system', body: 'Copied from the form: pw Zxcvbn9956' },
      { authorRole: null, body: 'pw Zxcvbn9957' },
      { authorRole: 'reviewer', body: 'The icon is blurry.' },
    ]) as Array<{ body: string }>;
    expect(out[0].body).toMatch(FLAG);
    expect(out[1].body).toMatch(FLAG);
    expect(out[2].body).toBe('The icon is blurry.');
  });

  it('keeps a record with a body and no author key', () => {
    expect(withholdPrivateText({ title: 'Docs page', body: 'How to register an app.' })).toEqual({ title: 'Docs page', body: 'How to register an app.' });
  });
});

describe('answer shapes that an outside safety pass found', () => {
  const FLAG = /^\[withheld from a bot profile: text is present, \d+ characters, sign-in words (yes|no)\]$/;

  it('withholds text inside a record under a private key', () => {
    const out = withholdPrivateText({ notes: { text: 'Log in: demo / Zxcvbn9961', more: ['pw Zxcvbn9962'], count: 2 } });
    expect(JSON.stringify(out)).not.toMatch(/Zxcvbn99/);
    expect((out.notes as { text: string }).text).toMatch(FLAG);
    expect((out.notes as { count: number }).count).toBe(2);
  });

  it('keeps the records of an Admin listing check under the key notes', () => {
    const notes = [{ field: 'website', message: '"example" is not an http or https URL.' }];
    expect(withholdPrivateText({ notes })).toEqual({ notes });
  });

  it('withholds the text of a comment under a key that is not body', () => {
    const out = withholdPrivateText({
      comments: [{
        id: 7, createdAt: '2026-01-05T10:00:00Z', isPublic: true, author: { role: 'end-user' },
        body: { text: 'pw Zxcvbn9963' }, html_body: '<p>pw Zxcvbn9964</p>', plain_body: 'pw Zxcvbn9965', content: 'pw Zxcvbn9966', metadata: { note: 'pw Zxcvbn9967' },
      }],
    }) as { comments: Array<Record<string, unknown>> };
    expect(JSON.stringify(out)).not.toMatch(/Zxcvbn99/);
    expect(out.comments[0]).toMatchObject({ id: 7, createdAt: '2026-01-05T10:00:00Z', isPublic: true, author: { role: 'end-user' } });
  });

  it('keeps every key of a public message of the review team', () => {
    const comment = { id: 8, isPublic: true, author: { role: 'agent' }, body: 'Please fix the icon.', html_body: '<p>Please fix the icon.</p>' };
    expect(withholdPrivateText({ comments: [comment] })).toEqual({ comments: [comment] });
  });

  it('reads a JSON text item that starts with a byte order mark', () => {
    const out = withholdToolResult({ content: [{ type: 'text', text: '\uFEFF' + JSON.stringify({ notes: 'pw Zxcvbn9968' }) }] });
    expect(out.content![0]!.text).not.toContain('Zxcvbn9968');
  });
});

describe('a comment whose text key is not in a fixed list', () => {
  it('withholds the text under bodyHtml and keeps a metrics record with an author key', () => {
    const out = withholdPrivateText({ comments: [{ id: 9, author: { role: 'end-user' }, bodyHtml: '<p>pw Zxcvbn9972</p>' }] });
    expect(JSON.stringify(out)).not.toContain('Zxcvbn9972');
    const metrics = { from: '2026-01-01', to: '2026-01-31', author: null, totals: { written: 3 }, creatorReplies: 2 };
    expect(withholdPrivateText(metrics)).toEqual(metrics);
  });
});
