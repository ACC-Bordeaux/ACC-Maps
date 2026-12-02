<script lang="ts">
  import type { ProfilePoint } from '@accmaps/shared';
  import { profilePath } from './geo.js';

  let { profile, label }: { profile: ProfilePoint[]; label: string } = $props();
  const p = $derived(profilePath(profile, 600, 80));
</script>

<svg viewBox="0 0 600 80" preserveAspectRatio="none" role="img" aria-label={label}>
  <path
    d={p.d}
    fill="var(--bleu-clair)"
    stroke="var(--bleu-profond)"
    stroke-width="2"
    vector-effect="non-scaling-stroke"
  />
</svg>

<style>
  svg {
    width: 100%;
    height: 60px;
    display: block;
  }
</style>
