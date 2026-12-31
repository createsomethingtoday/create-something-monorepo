<script lang="ts">
  import { canonTaskScenes } from '$lib/canon-task-scenes';
  import WorkshopScene from '$lib/workshop/WorkshopScene.svelte';
  import { SEO } from '@create-something/canon';
  import WorkshopTrace from '$lib/workshop/WorkshopTrace.svelte';
  import ProjectCard from '$lib/workshop/ProjectCard.svelte';
  import { projects, workbenchTools } from '$lib/workshop/catalog';
  import '$lib/workshop/workshop.css';
</script>

<SEO
  title="The Public Workshop | CREATE SOMETHING .space"
  description="Open-source tools, workflows, skills, and building blocks from CREATE SOMETHING. Read the source, run the tests, and take what helps."
  ogImage={canonTaskScenes['welcome-bench'].src}
  propertyName="space"
/>
<div class="workshop">

<div data-mobile-search-boundary class="opening" aria-labelledby="workshop-title">
    <div class="opening__copy">
      <p class="eyebrow">CREATE SOMETHING / The public workshop</p>
      <h1 id="workshop-title">Real tools.<br />Take them apart.</h1>
      <p class="lead">
        Workflows, skills, plugins, and small utilities that survived real builds. No glued-shut
        casing, no waitlist. Read the source, run the code, and adapt what fits.
      </p>
      <div class="actions">
        <a class="primary" href="/projects">Explore projects ↗</a><a
          class="text-link"
          href="/workbench">Open the Workbench</a
        >
      </div>
    </div>

    <WorkshopScene scene="workshop" eager />
  </div>
  <section class="section wrap" aria-labelledby="selected-title">
    <div class="section-head">
      <div>
        <p class="eyebrow">01 / Bench picks</p>
        <h2 id="selected-title">What we reach for<br />first.</h2>
      </div>
      <a class="text-link" href="/projects">All {projects.length} projects and building blocks ↗</a>
    </div>
    <div class="project-grid">
      {#each projects.filter((project) => project.featured) as project, index}<ProjectCard
          {project}
          {index}
        />{/each}
    </div>
  </section>
  <section class="workbench section" aria-labelledby="workbench-title">
    <div class="wrap workbench__grid">
      <div>
        <p class="eyebrow">02 / The Workbench</p>
        <h2 id="workbench-title">Try it live.<br />See what holds up.</h2>
        <p class="lead">
          Five browser tools for testing code mode, integration drills, CSS timing, live feeds, and
          concept maps without cloning a repo first. Pick one and put real input through it.
        </p>
        <div class="actions">
          <a class="primary" href="/workbench">Open the Workbench ↗</a>
        </div>
      </div>
      <div class="tool-list">
        {#each workbenchTools as tool}<a href={tool.href}
            ><span><strong>{tool.name}</strong><small>{tool.description}</small></span><span
              aria-hidden="true">↗</span
            ></a
          >{/each}
      </div>
    </div>
  </section>
  <div class="wrap"><WorkshopTrace /></div>
  <section class="section wrap closing" aria-labelledby="closing-title">
    <p class="eyebrow">03 / In the repo</p>
    <h2 id="closing-title">Use the work.<br />Show us where it breaks.</h2>
    <p class="lead">
      Read the source, file an issue with a working test case, or fork a piece for your codebase.
      We'd rather get a blunt bug report than polite applause. Every project lives on GitHub.
    </p>
    <div class="actions">
      <a class="primary" href="https://github.com/createsomethingtoday">Find us on GitHub ↗</a><a
        class="text-link"
        href="/about">About the workshop</a
      >
    </div>
  </section>
</div>

<style>
  .workshop :global(.project-grid) { gap: 2.5rem; }
  .opening {
    width: min(1440px, calc(100% - 2 * var(--space-performance-lg)));
    margin-inline: auto;
    display: grid;
    grid-template-columns: 1fr 1.08fr;
    align-items: center;
    gap: clamp(2rem, 5vw, 6rem);
    padding-block: 4rem 3rem;
  }
  .opening__copy {
    padding-block: 0;
  }
  .opening .eyebrow {
    margin-bottom: 1.5rem;
    color: var(--color-performance-fg-secondary);
  }
  .opening .lead {
    margin-top: 1.5rem;
    color: var(--color-performance-fg-secondary);
    max-width: 30rem;
  }
  .opening :global(h1) {
    font-size: clamp(3rem, 6.4vw, 5.75rem);
  }
  .workbench {
    background: var(--color-performance-panel);
    border-block: 1px solid var(--color-performance-line);
  }
  .workbench__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-performance-xl);
  }
  .workbench h2,
  .closing h2 {
    margin-block: 1.5rem;
  }
  .tool-list a {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.5rem 0.25rem;
    border-bottom: 1px solid var(--color-performance-line-strong);
    text-decoration: none;
  }
  .tool-list a:hover {
    background: var(--color-performance-court);
  }
  .tool-list a:first-child {
    border-top: 1px solid var(--color-performance-line-strong);
  }
  .tool-list strong {
    font-size: 1.25rem;
    font-weight: 500;
  }
  .tool-list small {
    display: block;
    margin-top: 0.4rem;
    color: var(--color-performance-fg-secondary);
    font-size: 0.9rem;
  }
  .closing {
    max-width: 1280px;
  }
  @media (max-width: 800px) {
    .opening {
      width: calc(100% - 2 * var(--space-performance-sm));
      grid-template-columns: 1fr;
      gap: 1.5rem;
      padding-block: 2rem;
    }
    .workbench__grid {
      grid-template-columns: 1fr;
      gap: 2rem;
    }
  }
  @media (max-width: 400px) {
    #selected-title { font-size: 30px; line-height: 1.1; }
  }
</style>
