// Current local source, demo-r5. This is a source snapshot, not a built bundle.
export function selectionState(selectedIds) {
  return {
    previewDisabled: selectedIds.length === 0,
    hint: selectedIds.length === 0
      ? 'Select at least one element to preview labels.'
      : ''
  };
}

export async function previewLabel(state, renderPreview) {
  try {
    state.result = await renderPreview(state.label);
    state.error = '';
  } catch {
    state.result = null;
    state.error = 'Something went wrong';
  }
}

export async function retryPreview(state, renderPreview) {
  state.label = ''; // Existing defect: loses the user's draft before retry.
  return previewLabel(state, renderPreview);
}
