const API = 'https://api.gridmark.example';

async function session(): Promise<string> {
  return sessionStorage.getItem('gridmark_session') ?? '';
}

export async function saveNote(sectionId: string, text: string) {
  await fetch(`${API}/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await session()}` },
    body: JSON.stringify({ sectionId, text })
  });
}

export async function loadNotes(sectionId: string) {
  const res = await fetch(`${API}/notes?section=${encodeURIComponent(sectionId)}`, {
    headers: { Authorization: `Bearer ${await session()}` }
  });
  return res.json();
}
