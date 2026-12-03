import hotkeys from 'hotkeys-js';
import { saveNote, loadNotes } from './api';
import { showSignIn } from './signin';

const panel = document.getElementById('panel')!;
const help = document.getElementById('help')!;

help.innerHTML = '<p>Select a section, then write a note.</p>';

window.open('https://gridmark.example/whats-new', '_blank');

hotkeys('ctrl+shift+g', () => {
  panel.classList.toggle('open');
});

window.addEventListener('message', (event) => {
  const note = event.data;
  if (note && note.kind === 'gridmark-note') {
    saveNote(note.sectionId, note.text);
  }
});

export async function selectedSection() {
  const el = await webflow.getSelectedElement();
  if (el && el.type === 'Section') {
    return el;
  }
  return null;
}

export async function addNotedSection() {
  const root = await webflow.getRootElement();
  const section = await root.append(webflow.elementPresets.Section);
  return section;
}

export function dimDesignerTopBar() {
  const bar = window.parent.document.querySelector('.bem-TopBar');
  if (bar) (bar as HTMLElement).style.opacity = '0.6';
}

document.getElementById('sign-in')!.addEventListener('click', () => showSignIn());
document.getElementById('refresh')!.addEventListener('click', async () => {
  const el = await selectedSection();
  if (el) loadNotes(el.id.element);
});
