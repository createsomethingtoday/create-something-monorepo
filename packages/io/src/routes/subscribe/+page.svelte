<script lang="ts">
	import { NewsletterSignup, SEO } from '@create-something/canon';
	import '$lib/styles/newsletter-editorial.css';
	import '$lib/styles/newsletter-readers.css';
	let { data } = $props();
</script>
<SEO title="Subscribe to field notes | CREATE SOMETHING .io" description="Field notes from building AI workflows that hold up under review. Sent only when an experiment turns up something worth keeping." propertyName="io" />
<div class="newsletter-editorial newsletter-subscribe">
  <header class="reader-masthead"><a href="/">CREATE SOMETHING</a><a href="/newsletters">Read past field notes ↗</a></header>
  <section class="subscribe-layout" aria-labelledby="subscribe-title">
    <div class="subscribe-copy"><p class="reader-eyebrow">Field notes / By email</p><h1 id="subscribe-title">A note when the work earns it.</h1><p class="reader-lede">Field notes on AI systems you can explain to a skeptical engineer. Working builds, plain boundaries, and the evidence behind both.</p><p>No weekly cadence and no recycled prompt lists. You get the findings, the links worth keeping, and one clear next step when an issue is ready.</p><figure class="subscribe-art"><img src="/images/field-note-640.webp" srcset="/images/field-note-640.webp 640w, /images/field-note-1280.webp 1280w" sizes="(max-width: 768px) calc(100vw - 40px), 45vw" width="1280" height="721" alt="Canon places a folded paper note into an envelope." /><figcaption>Folded and sealed only when there's something to report. / Conceptual illustration</figcaption></figure></div>
    <div class="subscribe-sheet">
      <NewsletterSignup turnstileSiteKey={data.turnstileSiteKey} source="io-subscribe" eyebrow="Double opt-in" headline="Get the field notes" description="Enter your address, click the confirmation link, and you're on the list." actionLabel="Send me the next issue" submitLabel="Subscribe" note="Sent only when an issue is ready. Unsubscribe anytime." />
      <a href="/privacy">Read the privacy policy</a>
    </div>
  </section>
  <footer class="reader-footer"><p>Methods, working tools, policies, and clear limits.</p><a href="/newsletters">Browse the archive →</a></footer>
</div>
