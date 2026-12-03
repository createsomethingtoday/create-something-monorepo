// Hublight is the third-party CRM. Its token comes from Hublight's own consent screen.
export const HUBLIGHT_SCOPES = ['contacts.write', 'lists.read'];

export async function pushList(hublightToken: string, listId: string, rows: unknown[]) {
  return fetch(`https://api.hublight.example/v1/lists/${listId}/contacts`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${hublightToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(rows)
  });
}
