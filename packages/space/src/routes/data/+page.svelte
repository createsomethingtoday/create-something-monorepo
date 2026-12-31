<script lang="ts">
  import {
    PerformanceCardGrid,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem
  } from '@create-something/canon';

  const datasets: PerformanceCardItem[] = [
    {
      eyebrow: 'Live feed',
      icon: 'settings',
      title: 'NBA Analytics',
      href: '/data/nba',
      detail:
        'Basketball is a noisy stress test: play-by-play updates, box scores, shot networks, and pace metrics refreshing while the clock runs.',
      points: [
        'Worker-backed proxy with caching and rate limits',
        'Historical snapshots so you can compare games after the buzzer',
        'Built to inspect feed behavior, not hang on a lobby TV'
      ]
    }
  ];
</script>

<SEO
  title="Data Studio"
  description="Live dashboards tested against polling loops, Worker caches, and rate limits. Start with NBA game feeds, shot networks, and historical snapshots."
  keywords="data studio, live dashboards, NBA analytics, real-time data, Cloudflare Workers"
  propertyName="space"
  breadcrumbs={[
    { name: 'Home', url: 'https://createsomething.space' },
    { name: 'Data Studio', url: 'https://createsomething.space/data' }
  ]}
/>

<PerformancePageSection
  variant="hero"
  titleLevel="h1"
  eyebrow="Live data"
  title="Mock data behaves. Live feeds don't."
  description="Data Studio is where we test dashboards, historical snapshots, and derived stats against live refresh loops, Worker caches, and rate limits."
>
  {#snippet after()}
    <PerformanceCardGrid items={datasets} columns={1} ariaLabel="Available live data surfaces" />
  {/snippet}
</PerformancePageSection>
