import { describe, expect, it } from 'vitest';
import { REASON_CODES, STRIPE_CODE_TO_REASON, mapStripeReason, plainReason } from './reason.ts';

const STRIPE_CODES = [
  'abandoned', 'consent_declined', 'country_not_supported', 'device_not_supported', 'document_expired',
  'document_type_not_supported', 'document_unverified_other', 'email_unverified_other',
  'email_verification_declined', 'id_number_insufficient_document_data', 'id_number_mismatch',
  'id_number_unverified_other', 'phone_unverified_other', 'phone_verification_declined',
  'selfie_document_missing_photo', 'selfie_face_mismatch', 'selfie_manipulated', 'selfie_unverified_other',
  'under_supported_age'
];

describe('reason map', () => {
  it.each([
    ['document_expired', 'document_expired'],
    ['document_type_not_supported', 'document_type_not_supported'],
    ['document_unverified_other', 'document_unreadable'],
    ['selfie_face_mismatch', 'selfie_mismatch'],
    ['selfie_document_missing_photo', 'selfie_mismatch'],
    ['under_supported_age', 'under_supported_age'],
    ['country_not_supported', 'country_not_supported'],
    ['consent_declined', 'consent_declined']
  ])('%s -> %s', (stripe, plain) => expect(mapStripeReason(stripe)).toBe(plain));

  it('every other Stripe code, an unknown code and no code give "other"', () => {
    for (const code of STRIPE_CODES.filter((c) => !(c in STRIPE_CODE_TO_REASON))) {
      expect(mapStripeReason(code)).toBe('other');
    }
    expect(mapStripeReason('a_new_code_stripe_adds_later')).toBe('other');
    expect(mapStripeReason('__proto__')).toBe('other');
    expect(mapStripeReason(null)).toBe('other');
    expect(mapStripeReason(undefined)).toBe('other');
  });

  it('every mapped value is one of the plain codes', () => {
    for (const plain of Object.values(STRIPE_CODE_TO_REASON)) expect(REASON_CODES).toContain(plain);
    expect(plainReason('Stripe text that is not a code')).toBeNull();
    expect(plainReason('selfie_mismatch')).toBe('selfie_mismatch');
  });
});
