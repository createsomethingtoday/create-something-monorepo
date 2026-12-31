<script lang="ts">
  import { canonTaskScenes } from '$lib/canon-task-scenes';
  import TaskOpening from '$lib/components/TaskOpening.svelte';
  import { SEO } from '@create-something/canon';
  import '$lib/workshop/workshop.css';
</script>

<SEO
  title="About the Workshop | CREATE SOMETHING .space"
  description="Why CREATE SOMETHING publishes its tools, workflows, skills, and small libraries in the open, along with what they won't do."
  propertyName="space"
  ogImage={canonTaskScenes['review-nook'].src}
/>
<article class="workshop">
  <TaskOpening scene="review-nook" caption="Keep the shop notes that save the next person an afternoon.">
<div class="wrap section story-opening">
    <div>
      <p class="eyebrow">About the workshop</p>
      <h1>Used in real work.<br />Scuffs still on.</h1>
    </div>

  </div>
</TaskOpening>
  <section class="wrap body">
    <p class="lead">
      CREATE SOMETHING wires AI models into real tools and puts clear checks around what they can
      do. This workshop is where we put the working parts out on the table: a code verifier, a
      workflow compiler, agent skills, and small libraries we got tired of writing twice.
    </p>
    <p>
      Every project here started with a real snag, not a speculative feature list. We publish the
      source alongside its limits so you don't discover the sharp edges in production. Some entries
      install as packages. Others are building blocks meant to be read, trimmed, and adapted for
      your codebase.
    </p>
    <h2>Borrow a tool, no intake form required.</h2>
    <p>
      Try a package, report a bug we can reproduce, fix a doc, or open a pull request in the
      project repository. You don't need to hire us, book a demo, or trade a work email to use
      what's here.
    </p>
    <h2>Where the rest of the work lives.</h2>
    <p>
      <a href="/workbench">The Workbench</a> has the interactive tools you can test right in the
      browser.
      <a href="https://createsomething.ltd">.ltd</a> collects the operating library, design canon,
      and principles we build by.
      <a href="https://createsomething.io">.io</a>
      publishes the research, tests, and field notes behind the patterns.
      <a href="https://createsomething.agency">.agency</a> is where teams hire us to wire up and run
      production workflows.
    </p>
  </section>
  <footer class="wrap section">
    <h2>Pick a piece and test it.</h2>
    <div class="actions">
      <a class="primary" href="/projects">Explore projects ↗</a><a
        class="text-link"
        href="https://github.com/createsomethingtoday">Contribute on GitHub ↗</a
      >
    </div>
  </footer>
</article>

<style>
  .body {
    max-width: 850px;
  }
  .story-opening h1 {
    margin-top: 1.5rem;
  }
  .body p {
    margin-bottom: 2rem;
  }
  .body h2 {
    font-size: 2rem;
    margin: 3rem 0 1rem;
  }
  .body a {
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
</style>
