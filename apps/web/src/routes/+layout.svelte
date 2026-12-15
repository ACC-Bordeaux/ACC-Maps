<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { watchPwaInstall } from '../lib/pwa-install.svelte.js';
  let { children } = $props();

  onMount(watchPwaInstall);

  // The launch splash (`app.html`) stays until the first page, and its session check, is ready.
  onMount(() => document.getElementById('splash')?.remove());
</script>

{@render children()}
