import { describe, expect, it } from 'vitest';
import { matchLegalName } from './name-match.ts';

describe('name rule', () => {
  it('ignores case', () => expect(matchLegalName('JANE EXAMPLE', 'jane', 'Example')).toBe('match'));
  it('ignores accents', () => {
    expect(matchLegalName('Jose Garcia', 'José', 'García')).toBe('match');
    expect(matchLegalName('José García', 'Jose', 'Garcia')).toBe('match');
  });
  it('ignores punctuation', () => {
    expect(matchLegalName('Jane, Example.', 'Jane', 'Example')).toBe('match');
    expect(matchLegalName('Mary-Anne Smith-Jones', 'Mary Anne', 'Smith Jones')).toBe('match');
    expect(matchLegalName("Jane O'Neil, Jr.", 'Jane', "O'Neil")).toBe('match');
  });
  it('ignores word order', () => expect(matchLegalName('Example Jane', 'Jane', 'Example')).toBe('match'));
  it('ignores middle names, typed or on the ID', () => {
    expect(matchLegalName('Jane Q Example', 'Jane', 'Example')).toBe('match');
    expect(matchLegalName('Jane Example', 'Jane Quinn', 'Example')).toBe('match');
  });
  it('needs every word of the last name', () => {
    expect(matchLegalName('Ana de la Cruz', 'Ana', 'de la Cruz')).toBe('match');
    expect(matchLegalName('Ana Cruz', 'Ana', 'de la Cruz')).toBe('mismatch');
  });
  it('is a mismatch when the first or the last name is missing', () => {
    expect(matchLegalName('Jane', 'Jane', 'Example')).toBe('mismatch');
    expect(matchLegalName('Example', 'Jane', 'Example')).toBe('mismatch');
    expect(matchLegalName('Jane Example', 'Jane', null)).toBe('mismatch');
    expect(matchLegalName('Jane Example', '', 'Example')).toBe('mismatch');
    expect(matchLegalName('', 'Jane', 'Example')).toBe('mismatch');
  });
  it('is a mismatch for a different person', () => expect(matchLegalName('John Other', 'Jane', 'Example')).toBe('mismatch'));
  it('is unavailable when Stripe gave no name', () => {
    expect(matchLegalName('Jane Example', null, null)).toBe('unavailable');
    expect(matchLegalName('Jane Example', undefined, '')).toBe('unavailable');
  });
});
