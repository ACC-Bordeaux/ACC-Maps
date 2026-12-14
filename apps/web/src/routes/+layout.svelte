<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { watchPwaInstall } from '../lib/pwa-install.svelte.js';
  let { children } = $props();

  onMount(watchPwaInstall);
</script>

{@render children()}
