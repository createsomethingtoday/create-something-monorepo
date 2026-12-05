/**
 * Read-only pre-check of feedback text for the Review Feedback rich text field. It makes no call to Airtable or
 * any other system. It reports the characters that the field is known to change when it saves the text, so the
 * reviewer can reword before a write (see enforceFeedbackStoredAsSent in airtable.ts for what a changed save does).
 *
 * Only three behaviours are covered, the ones seen on the live field:
 * - a list marker "1)" is stored as "1." (the same list; the compare treats them as equal);
 * - a backslash before punctuation is dropped ("\@" is stored as "@"), and Airtable adds backslash escapes of its own;
 * - an underscore that can start or end emphasis is stored with an added escape ("\_").
 * A text that passes this check can still be changed in a way that is not known here; the write tools still compare.
 */

export type FeedbackPrecheckKind = 'list_marker_paren' | 'backslash' | 'underscore_emphasis';

export interface FeedbackPrecheckFinding {
  kind: FeedbackPrecheckKind;
  /** 1-based line number. */
  line: number;
  /** The text around the character. */
  snippet: string;
  what_happens: string;
  suggestion: string;
}

export interface FeedbackPrecheckResult {
  ok: boolean;
  checked_chars: number;
  findings: FeedbackPrecheckFinding[];
  counts: Record<FeedbackPrecheckKind, number>;
  /** The text with the safe rewrites applied (list markers only). Backslashes and underscores need the reviewer's choice. */
  suggested_text: string;
  note: string;
}

const SNIPPET_RADIUS = 12;

function snippet(line: string, index: number, length = 1): string {
  return line.slice(Math.max(0, index - SNIPPET_RADIUS), index + length + SNIPPET_RADIUS);
}

const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

export function precheckFeedbackText(text: string): FeedbackPrecheckResult {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const findings: FeedbackPrecheckFinding[] = [];
  const counts: Record<FeedbackPrecheckKind, number> = { list_marker_paren: 0, backslash: 0, underscore_emphasis: 0 };
  const add = (finding: FeedbackPrecheckFinding) => {
    findings.push(finding);
    counts[finding.kind] += 1;
  };

  const suggestedLines = lines.map((line, lineIndex) => {
    const lineNumber = lineIndex + 1;
    const marker = /^(\s*)(\d+)\)(\s)/.exec(line);
    if (marker) {
      add({
        kind: 'list_marker_paren',
        line: lineNumber,
        snippet: snippet(line, marker[1].length, marker[2].length + 1),
        what_happens: `The marker "${marker[2]})" is stored as "${marker[2]}.". Both are the same list, so the creator sees the same list.`,
        suggestion: `Write "${marker[2]}." to keep the text as sent.`,
      });
    }
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (char === '\\') {
        const next = line[i + 1];
        if (next !== undefined && /[!-/:-@[-`{-~]/.test(next)) {
          add({
            kind: 'backslash',
            line: lineNumber,
            snippet: snippet(line, i, 2),
            what_happens: `A backslash before "${next}" is dropped when the text is saved, so the creator gets "${next}" without the backslash. The write refuses (FEEDBACK_TEXT_CHANGED).`,
            suggestion: 'Reword without a backslash, or put the text in a form that does not need one.',
          });
          i += 1;
        } else {
          add({
            kind: 'backslash',
            line: lineNumber,
            snippet: snippet(line, i),
            what_happens: 'A lone backslash can be changed when the text is saved.',
            suggestion: 'Reword without a backslash.',
          });
        }
      } else if (char === '_') {
        const before = line[i - 1];
        const after = line[i + 1];
        // An underscore between two word characters does not start emphasis. At the edge of a word, or after
        // punctuation such as a dot, it can; Airtable then stores it with an added escape.
        if (!(isWord(before) && isWord(after)) && after !== '_' && before !== '_') {
          add({
            kind: 'underscore_emphasis',
            line: lineNumber,
            snippet: snippet(line, i),
            what_happens: 'An underscore at the edge of a word, or after punctuation, can start emphasis. Airtable stores it with an added escape ("\\_"); the creator sees the same text, but the stored text differs (post_write_state shows field_differs_only_by_markdown_escapes).',
            suggestion: 'Put the name in backticks or reword so the underscore sits inside a word.',
          });
        }
      }
    }
    return marker ? line.replace(/^(\s*)(\d+)\)/, '$1$2.') : line;
  });

  return {
    ok: findings.length === 0,
    checked_chars: text.length,
    findings,
    counts,
    suggested_text: suggestedLines.join('\n'),
    note: 'Read-only check. It calls no system and writes nothing. It covers three known behaviours of the Review Feedback field (list marker "1)", backslash, underscore that can start emphasis). A text without findings can still be changed in a way that is not known here; the write tools compare the stored text with the text sent and refuse on a change.',
  };
}
