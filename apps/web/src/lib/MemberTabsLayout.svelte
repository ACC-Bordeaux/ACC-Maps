<script lang="ts">
  import type { Snippet } from 'svelte';
  import MemberSidebar from './MemberSidebar.svelte';
  import MemberTabBar from './MemberTabBar.svelte';
  import { desktop } from './viewport.svelte.js';

  let {
    user,
    children,
  }: {
    user: { name: string; email?: string; role?: unknown; image?: string | null };
    children: Snippet;
  } = $props();
</script>

<!--
  One tree for both layouts: `children` never moves, so resizing across 1024 px keeps the page and its
  state. Desktop adds the side column; mobile adds the bottom tab bar.
-->
<div class="shell" class:desk={desktop.current}>
  {#if desktop.current}<MemberSidebar {user} />{/if}
  <div class="content" class:with-tabs={!desktop.current}>
    {@render children()}
  </div>
</div>
{#if !desktop.current}<MemberTabBar />{/if}

<style>
  .shell.desk {
    display: grid;
    grid-template-columns: 248px minmax(0, 1fr);
    min-height: 100vh;
  }
  /* Room for the fixed bar, so that the end of a page is never hidden behind it */
  .with-tabs {
    padding-bottom: calc(76px + env(safe-area-inset-bottom));
  }
</style>
