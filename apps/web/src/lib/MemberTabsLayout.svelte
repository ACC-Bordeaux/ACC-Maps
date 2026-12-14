<script lang="ts">
  import type { Snippet } from 'svelte';
  import MemberTabBar from './MemberTabBar.svelte';

  let { children }: { children: Snippet } = $props();
</script>

<div class="with-tabs">
  {@render children()}
</div>
<MemberTabBar />

<style>
  /* Room for the fixed bar, so that the end of a page is never hidden behind it */
  .with-tabs {
    padding-bottom: calc(76px + env(safe-area-inset-bottom));
  }
</style>
