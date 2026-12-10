import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script
import { buildSql } from './manual-approve.mjs';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

describe('manual approval SQL', () => {
  it('revoke ends a pass that was consumed under the manual approval, and keeps a Stripe consumption', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(join(import.meta.dirname, '../migrations/0001_init.sql'), 'utf8'));
    db.exec(buildSql({ email: 'a@example.com', approver: 'Owner Test', reason: 'test' }));
    db.exec("INSERT INTO consumptions (email, profile_ref, method, consumed_at) VALUES ('a@example.com', 'p1', 'manual', 'x')");
    db.exec("INSERT INTO consumptions (email, profile_ref, method, consumed_at) VALUES ('b@example.com', 'p2', 'stripe', 'x')");
    db.exec("INSERT INTO manual_approvals (email, approver, reason) VALUES ('b@example.com', 'o', 'r')");
    db.exec(buildSql({ email: 'a@example.com', revoke: true }));
    db.exec(buildSql({ email: 'b@example.com', revoke: true }));
    expect(db.prepare('SELECT COUNT(*) AS n FROM manual_approvals').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT email FROM consumptions').all()).toEqual([{ email: 'b@example.com' }]);
  });

  it('builds an upsert with the email lowercased', () => {
    const sql = buildSql({ email: ' Creator@Example.COM ', approver: 'Owner Test', reason: 'Script Stripe cannot read' });
    expect(sql).toContain("VALUES ('creator@example.com', 'Owner Test', 'Script Stripe cannot read')");
    expect(sql).toContain('ON CONFLICT(email) DO UPDATE');
  });
  it('builds a delete for --revoke', () => {
    expect(buildSql({ email: 'creator@example.com', revoke: true })).toBe(
      "DELETE FROM manual_approvals WHERE email = 'creator@example.com'; " +
        "DELETE FROM consumptions WHERE email = 'creator@example.com' AND method = 'manual';"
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
