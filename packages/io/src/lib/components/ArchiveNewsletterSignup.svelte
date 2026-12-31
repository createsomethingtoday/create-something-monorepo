<script lang="ts">
  import { NewsletterSignup } from '@create-something/canon';
  let { turnstileSiteKey = '' } = $props();
</script>

<NewsletterSignup
  turnstileSiteKey={turnstileSiteKey}
  eyebrow="Field notes"
  headline="Get the next note first."
  description="What we tested, what tripped, and the links worth keeping, sent only when an issue is ready. Every published note stays open in the archive."
  actionLabel="Send me the next issue"
  submitLabel="Subscribe"
  note="Double opt-in. Sent only when an issue is ready. Unsubscribe anytime."
  source="io-newsletter-archive"
/>
