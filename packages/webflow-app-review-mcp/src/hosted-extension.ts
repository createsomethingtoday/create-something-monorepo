/**
 * The built Designer Extension of an app version is served at a public address made of two ids that
 * the version record holds. The address is built only from two ids of 24 lower-case hex characters;
 * any other value gives null, never a URL made from free text. Nothing here writes a record.
 */
const HEX_24 = /^[0-9a-f]{24}$/;

export function buildHostedExtensionUrl(adminAppId: string | null | undefined, extensionVersionId: string | null | undefined): string | null {
  if (typeof adminAppId !== 'string' || typeof extensionVersionId !== 'string') return null;
  if (!HEX_24.test(adminAppId) || !HEX_24.test(extensionVersionId)) return null;
  return `https://${adminAppId}.webflow-ext.com/${extensionVersionId}/`;
}
