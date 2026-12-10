/**
 * Plain reason codes for a session that did not verify (contract v1.3).
 * Stripe's `last_error.code` is mapped to one of these. Only the plain code is stored,
 * never Stripe's text. Any Stripe code that is not in the map is "other".
 *
 * Stripe codes (last_error.code, from Stripe's OpenAPI spec): abandoned, consent_declined,
 * country_not_supported, device_not_supported, document_expired, document_type_not_supported,
 * document_unverified_other, email_unverified_other, email_verification_declined,
 * id_number_insufficient_document_data, id_number_mismatch, id_number_unverified_other,
 * phone_unverified_other, phone_verification_declined, selfie_document_missing_photo,
 * selfie_face_mismatch, selfie_manipulated, selfie_unverified_other, under_supported_age.
 */

export const REASON_CODES = [
  'document_expired',
  'document_type_not_supported',
  'document_unreadable',
  'selfie_mismatch',
  'under_supported_age',
  'country_not_supported',
  'consent_declined',
  'other'
] as const;

export type Reason = (typeof REASON_CODES)[number];

export const STRIPE_CODE_TO_REASON: Readonly<Record<string, Reason>> = {
  document_expired: 'document_expired',
  document_type_not_supported: 'document_type_not_supported',
  document_unverified_other: 'document_unreadable',
  selfie_face_mismatch: 'selfie_mismatch',
  selfie_document_missing_photo: 'selfie_mismatch',
  under_supported_age: 'under_supported_age',
  country_not_supported: 'country_not_supported',
  consent_declined: 'consent_declined'
};

export function mapStripeReason(code: unknown): Reason {
  return typeof code === 'string' && Object.hasOwn(STRIPE_CODE_TO_REASON, code)
    ? STRIPE_CODE_TO_REASON[code]
    : 'other';
}

/** A stored value is returned only when it is one of the plain codes. */
export function plainReason(value: unknown): Reason | null {
  return typeof value === 'string' && (REASON_CODES as readonly string[]).includes(value)
    ? (value as Reason)
    : null;
}
