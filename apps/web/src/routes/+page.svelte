<script lang="ts">
  import { resolve } from '$app/paths';
  import type { HealthResponse } from '@accmaps/shared';

  let health = $state<HealthResponse | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    fetch('/api/health')
      .then((r) => r.json() as Promise<HealthResponse>)
      .then((h) => (health = h))
      .catch((e: unknown) => (error = e instanceof Error ? e.message : String(e)));
  });
</script>

<svelte:head><title>ACC Maps</title></svelte:head>

<main>
  <h1>Hello ACC Maps</h1>
  {#if error}
    <p class="ko">API injoignable : {error}</p>
  {:else if health}
    <p class="ok">API : {health.status} · base : {health.db} · version : {health.version}</p>
  {:else}
    <p>Chargement…</p>
  {/if}
  <p><a href={resolve('/admin')}>Espace admin →</a></p>
  <footer>Crédit : ACC Bordeaux</footer>
</main>

<style>
  main {
    font-family: system-ui, sans-serif;
    max-width: 40rem;
    margin: 4rem auto;
    padding: 0 1rem;
  }
  .ok {
    color: #166534;
  }
  .ko {
    color: #991b1b;
  }
</style>
