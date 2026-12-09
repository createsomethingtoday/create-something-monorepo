import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script
import { buildSql } from './manual-approve.mjs';

describe('manual approval SQL', () => {
  it('builds an upsert with the email lowercased', () => {
    const sql = buildSql({ email: ' Creator@Example.COM ', approver: 'Owner Test', reason: 'Script Stripe cannot read' });
    expect(sql).toContain("VALUES ('creator@example.com', 'Owner Test', 'Script Stripe cannot read')");
    expect(sql).toContain('ON CONFLICT(email) DO UPDATE');
  });
  it('builds a delete for --revoke', () => {
    expect(buildSql({ email: 'creator@example.com', revoke: true })).toBe(
      "DELETE FROM manual_approvals WHERE email = 'creator@example.com';"
    );
  });
  it('refuses quotes, semicolons and other injection shapes', () => {
    expect(() => buildSql({ email: "a'; DROP TABLE sessions;--@example.com", approver: 'x', reason: 'y' })).toThrow();
    expect(() => buildSql({ email: 'creator@example.com', approver: "x'); DELETE FROM consumptions;--", reason: 'y' })).toThrow();
    expect(() => buildSql({ email: 'creator@example.com', approver: 'x', reason: 'a;b' })).toThrow();
    expect(() => buildSql({ email: 'not-an-email', approver: 'x', reason: 'y' })).toThrow();
    expect(() => buildSql({ email: 'creator@example.com', approver: '', reason: 'y' })).toThrow();
  });
});
