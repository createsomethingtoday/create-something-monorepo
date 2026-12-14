#!/usr/bin/env node
/**
 * Manual approval (version 1): the owner runs this one command.
 *
 *   node scripts/manual-approve.mjs --email creator@example.com --approver "Owner Name" --reason "Script Stripe cannot read" [--run]
 *   node scripts/manual-approve.mjs --revoke --email creator@example.com [--run]
 *
 * Without --run it prints the SQL and does nothing. With --run it runs `wrangler d1 execute`
 * against the remote database (no shell: the arguments go to wrangler as an array).
 * `wrangler d1 execute` cannot bind parameters, so the values are checked here
 * (email shape, plain characters only) and quoted before they go into the statement.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DATABASE = 'creator-verification';
const EMAIL = /^[^\s@'";\\]+@[^\s@'";\\]+\.[^\s@'";\\]+$/;
const TEXT = /^[\p{L}\p{N} .,:@()\-_/]{1,200}$/u;

const quote = (value) => `'${value.replaceAll("'", "''")}'`;

export function buildSql({ email, approver, reason, revoke = false }) {
  const e = String(email ?? '').trim().toLowerCase();
  if (e.length > 254 || !EMAIL.test(e)) throw new Error('--email is not a plain email address');
  // A revoke also removes a consumption that was made with the manual approval, so the pass ends.
  if (revoke) {
    return (
      `DELETE FROM manual_approvals WHERE email = ${quote(e)}; ` +
      `DELETE FROM consumptions WHERE email = ${quote(e)} AND method = 'manual';`
    );
  }
  for (const [name, value] of [['--approver', approver], ['--reason', reason]]) {
    if (typeof value !== 'string' || !TEXT.test(value.trim())) {
      throw new Error(`${name} is required: letters, digits, spaces and . , : @ ( ) - _ / only, up to 200 characters`);
    }
  }
  return (
    'INSERT INTO manual_approvals (email, approver, reason) ' +
    `VALUES (${quote(e)}, ${quote(approver.trim())}, ${quote(reason.trim())}) ` +
    'ON CONFLICT(email) DO UPDATE SET approver = excluded.approver, reason = excluded.reason, ' +
    "approved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');"
  );
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--run' || arg === '--revoke') out[arg.slice(2)] = true;
    else if (['--email', '--approver', '--reason'].includes(arg)) out[arg.slice(2)] = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const sql = buildSql(args);
    console.log(sql);
    if (!args.run) {
      console.log('\nDry run. Add --run to write to the remote database.');
    } else {
      execFileSync('npx', ['wrangler', 'd1', 'execute', DATABASE, '--remote', '--command', sql], { stdio: 'inherit' });
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
