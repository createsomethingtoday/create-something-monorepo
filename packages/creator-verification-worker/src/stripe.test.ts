import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyStripeSignature } from './stripe.ts';

const secret = 'whsec_test_fixture';
const body = '{"id":"evt_test_1"}';
const now = 1_800_000_000;
const sign = (t: number, s = secret) => createHmac('sha256', s).update(`${t}.${body}`).digest('hex');

describe('Stripe signature', () => {
  it('accepts a good signature', async () => {
    expect(await verifyStripeSignature(body, `t=${now},v1=${sign(now)}`, secret, now)).toBe(true);
  });
  it('accepts when one of several v1 values is good', async () => {
    expect(await verifyStripeSignature(body, `t=${now},v1=${'0'.repeat(64)},v1=${sign(now)}`, secret, now)).toBe(true);
  });
  it('rejects a bad signature (wrong secret, changed body, missing or malformed header)', async () => {
    expect(await verifyStripeSignature(body, `t=${now},v1=${sign(now, 'whsec_other')}`, secret, now)).toBe(false);
    expect(await verifyStripeSignature(body + ' ', `t=${now},v1=${sign(now)}`, secret, now)).toBe(false);
    expect(await verifyStripeSignature(body, null, secret, now)).toBe(false);
    expect(await verifyStripeSignature(body, 'garbage', secret, now)).toBe(false);
    expect(await verifyStripeSignature(body, `t=${now},v1=${sign(now)}`, '', now)).toBe(false);
  });
  it('rejects a stale timestamp even with a valid signature', async () => {
    const old = now - 301;
    expect(await verifyStripeSignature(body, `t=${old},v1=${sign(old)}`, secret, now)).toBe(false);
    const future = now + 301;
    expect(await verifyStripeSignature(body, `t=${future},v1=${sign(future)}`, secret, now)).toBe(false);
    const edge = now - 300;
    expect(await verifyStripeSignature(body, `t=${edge},v1=${sign(edge)}`, secret, now)).toBe(true);
  });
});
