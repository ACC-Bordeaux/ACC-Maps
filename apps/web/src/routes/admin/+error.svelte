<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
</script>

<svelte:head><title>Erreur · Espace admin ACC</title></svelte:head>

<section class="card">
  <h1 class="page-title">{page.status === 404 ? 'Introuvable' : 'Une erreur est survenue'}</h1>
  <p>{page.error?.message}</p>
  <a class="btn" href={resolve('/admin/routes')}>Retour à la bibliothèque</a>
</section>

<style>
  section {
    align-items: flex-start;
  }
  p {
    margin: 0;
  }
</style>
