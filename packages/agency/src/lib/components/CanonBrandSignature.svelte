<script lang="ts">
  import CanonCompanion from './CanonCompanion.svelte';
  let open = false;
</script>
<div class="signature">
  <CanonCompanion />
  <div class="signature-copy">
    <p>AI-native technical support for your tools and workflows. We find what’s stuck, build the agreed fix, and make sure your team can run it without calling us.</p>
    <button type="button" aria-expanded={open} aria-controls="canon-origin" onclick={() => { open = !open; }}>Meet Canon <span aria-hidden="true">{open ? '−' : '+'}</span></button>
    {#if open}<p id="canon-origin">Canon is our workshop companion. It guides teams through workflow mapping, review, and handoff. <a href="/canon">Read Canon’s design history</a>.</p>{/if}
  </div>
</div>
<style>
  .signature { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: start; gap: var(--space-performance-sm); color: inherit; }
  .signature :global(.canon) { width: 96px; }
  p { margin: 0; font-size: .875rem; line-height: 1.6; }
  button { display: inline-flex; align-items: center; gap: .5rem; background: transparent; color: inherit; border: 0; text-decoration: underline; text-underline-offset: .25em; min-height: 44px; padding: 0; cursor: pointer; font: inherit; font-size: .875rem; }
  a { color: inherit; text-decoration: underline; text-underline-offset: .25em; }
  a:focus-visible, button:focus-visible { outline: 2px solid var(--color-performance-focus); outline-offset: 3px; }
  #canon-origin { margin-top: var(--space-performance-sm); }
</style>
