const VERSION = '1.4.0';
const HOSTED = 'https://cdn.loomstack.example/badge/1.4.0/badge.js';

export async function registerBadge(siteId: string, token: string, integrityHash: string) {
  return fetch(`https://api.webflow.com/v2/sites/${siteId}/registered_scripts/hosted`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      displayName: 'loomstack-badge',
      version: VERSION,
      hostedLocation: HOSTED,
      integrityHash
    })
  });
}
