<script lang="ts">
  import { untrack } from 'svelte';
  import { goto, invalidateAll } from '$app/navigation';
  import Toast from '../../../../lib/Toast.svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { sanitizeAdminRouteListQuery } from '../../../../lib/admin-route-list.js';
  import type { Discipline, Slot } from '@accmaps/shared';
  import {
    ApiRequestError,
    deleteRoute,
    gpxDownloadUrl,
    restoreRouteGpx,
    updateRoute,
  } from '../../../../lib/api.js';
  import ConfirmDialog from '../../../../lib/ConfirmDialog.svelte';
  import { formatDate } from '../../../../lib/format.js';
  import RouteMetaForm from '../../../../lib/RouteMetaForm.svelte';
  import RoutePreview from '../../../../lib/RoutePreview.svelte';
  import RouteStats from '../../../../lib/RouteStats.svelte';

  let { data } = $props();
  // The list the mapper came from (search, filters, sort), given back by `?liste=`
  const listHref = $derived(
    `${resolve('/admin/routes')}${sanitizeAdminRouteListQuery(page.url.searchParams.get('liste'))}`,
  );
  const route = $derived(data.route);

  // Editable copy of the saved values (the track and the file cannot be changed)
  let name = $state(untrack(() => data.route.name));
  let discipline = $state<Discipline>(untrack(() => data.route.discipline));
  let slots = $state<Slot[]>(untrack(() => [...data.route.slots]));

  let saving = $state(false);
  let deleting = $state(false);
  let confirmDelete = $state(false);
  let submitted = $state(false);
  let errorMessage = $state<string | null>(null);

  const nameMissing = $derived(submitted && name.trim() === '');
  const dates = $derived(
    `Ajouté le ${formatDate(route.createdAt)}` +
      (route.updatedAt !== route.createdAt ? ` · modifié le ${formatDate(route.updatedAt)}` : ''),
  );

  async function save(e: SubmitEvent) {
    e.preventDefault();
    submitted = true;
    errorMessage = null;
    if (mismatch || name.trim() === '') return;
    saving = true;
    try {
      await updateRoute(route.id, { name: name.trim(), discipline, slots });
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string
      await goto(listHref);
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }

  let restoring = $state(false);
  let restoreError = $state<string | null>(null);
  // The file given back is not the one that was imported: this route cannot be saved or restored
  // any more from here, only deleted
  let mismatch = $state(false);

  /** The GPX file went missing from the server: the mapper gives back the file that was imported. */
  async function restore(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    restoring = true;
    restoreError = null;
    try {
      await restoreRouteGpx(route.id, file);
      await invalidateAll();
    } catch (err) {
      mismatch = err instanceof ApiRequestError && err.body?.code === 'gpx_mismatch';
      restoreError = err instanceof Error ? err.message : String(err);
    } finally {
      restoring = false;
    }
  }

  async function remove() {
    errorMessage = null;
    deleting = true;
    try {
      await deleteRoute(route.id);
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string
      await goto(listHref);
    } catch (err) {
      confirmDelete = false;
      errorMessage = err instanceof Error ? err.message : String(err);
    } finally {
      deleting = false;
    }
  }
</script>

<svelte:head><title>{route.name} · ACC Maps admin</title></svelte:head>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string, see listHref -->
<a class="back" href={listHref}>← Bibliothèque des parcours</a>
<div class="head">
  <h1 class="page-title">{route.name}</h1>
  <span class="muted">{dates}</span>
</div>

<div class="layout">
  <form onsubmit={save} novalidate>
    <section class="card">
      <h2>1 · Fichier GPX</h2>
      <div class="file">
        <svg
          viewBox="0 0 24 24"
          width="28"
          height="28"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path
            d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 14l2 2 4-4"
          />
        </svg>
        <div class="grow">
          <strong>{route.fileName}</strong>
          <span class="muted">
            {route.isLoop
              ? 'Boucle fermée · départ et arrivée au même point'
              : 'Parcours ouvert (aller simple)'}
          </span>
        </div>
        {#if route.gpxMissing}
          <label class="btn" class:disabled={restoring || mismatch}>
            {restoring ? 'Envoi…' : 'Rétablir le fichier'}
            <input
              type="file"
              class="sr-only"
              accept=".gpx,application/gpx+xml,application/xml,text/xml"
              disabled={restoring || mismatch}
              onchange={restore}
            />
          </label>
        {:else}
          <!-- Same-origin API link: the session cookie authenticates it, the server sends it as an attachment -->
          <a class="btn ghost" href={gpxDownloadUrl(route.id)} download rel="external">
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
            </svg>
            Télécharger le GPX
          </a>
        {/if}
      </div>
      {#if route.gpxMissing}
        <p class="missing" role="alert">
          Le fichier GPX de ce parcours a disparu du serveur : il ne peut plus être téléchargé. Le
          tracé, les statistiques et la planification ne sont pas touchés. Rétablissez-le en
          renvoyant le fichier d'origine (<strong>{route.fileName}</strong>) : un autre fichier est
          refusé.
        </p>
      {/if}
      {#if mismatch}
        <!-- Explicit exception to the "no red" rule: a wrong file is a dead end, not a hiccup -->
        <p class="mismatch" role="alert">
          {restoreError}
          Ce parcours ne peut plus être enregistré : il ne reste qu'à le supprimer (retirez-le d'abord
          de la planification s'il y est programmé).
        </p>
      {:else if restoreError}
        <p class="error" role="alert">{restoreError}</p>
      {/if}

      <RouteStats
        distanceM={route.distanceM}
        elevationGainM={route.elevationGainM}
        relief={route.relief}
        outboundDirection={route.outboundDirection}
      />
      <p class="muted">
        Calculé à partir du fichier GPX, rien à saisir. Le tracé ne peut pas être modifié : pour le
        remplacer, supprimez le parcours et importez le nouveau fichier.
      </p>
    </section>

    <section class="card">
      <h2>2 · Infos pour les adhérents</h2>
      <RouteMetaForm bind:name bind:discipline bind:slots {nameMissing} />
    </section>

    {#if errorMessage}
      <Toast kind="warn" onclose={() => (errorMessage = null)}>{errorMessage}</Toast>
    {/if}

    <div class="actions">
      <button
        type="button"
        class="btn danger"
        onclick={() => (confirmDelete = true)}
        disabled={saving || deleting}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
        </svg>
        Supprimer le parcours
      </button>
      <div class="right">
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string, see listHref -->
        <a class="btn ghost" href={listHref}>Annuler</a>
        <button class="btn" type="submit" disabled={saving || deleting || mismatch}>
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </div>
  </form>

  <RoutePreview
    track={route.track}
    profile={route.profile}
    elevationMinM={route.elevationMinM}
    elevationMaxM={route.elevationMaxM}
  />
</div>

<ConfirmDialog
  bind:open={confirmDelete}
  title="Supprimer « {route.name} » ?"
  confirmLabel="Supprimer définitivement"
  busyLabel="Suppression…"
  busy={deleting}
  onconfirm={remove}
>
  Il sera retiré du catalogue et son fichier GPX sera effacé. Cette action est définitive.
</ConfirmDialog>

<style>
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 6px 16px;
  }
  .head .page-title {
    margin-bottom: 20px;
    overflow-wrap: anywhere;
  }
  .layout {
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
    align-items: flex-start;
  }
  form {
    flex: 999 1 520px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .file {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px;
    padding: 14px;
    border-radius: 16px;
    border: 1.5px solid var(--bleu-clair);
    background: var(--voile);
  }
  /* Incomplete state: dashed deep-blue outline, never red (brand rule) */
  .missing {
    margin: 10px 0 0;
    padding: 12px 16px;
    border-radius: 16px;
    border: 2px dashed var(--bleu-profond);
    font-size: 14px;
    line-height: 1.35;
  }
  label.btn {
    cursor: pointer;
  }
  label.btn.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .mismatch {
    margin: 10px 0 0;
    padding: 12px 16px;
    border-radius: 16px;
    border: 2px solid #b3261e;
    color: #b3261e;
    background: #fff;
    font-size: 14px;
    font-weight: 700;
    line-height: 1.35;
  }
  .grow {
    flex: 1;
    min-width: 200px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 0;
  }
  .right {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  /* Mobile: single column, the preview right after the file card, actions in a bar fixed at the bottom */
  @media (max-width: 800px) {
    .layout {
      flex-direction: column;
      flex-wrap: nowrap;
      align-items: stretch;
      gap: 12px;
    }
    form {
      display: contents;
    }
    form > .card:nth-of-type(1) {
      order: 1;
    }
    .layout > :global(aside) {
      order: 2;
    }
    form > .card:nth-of-type(2) {
      order: 3;
    }
    .card {
      padding: 16px;
    }
    .file {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
      padding: 12px;
    }
    .grow {
      min-width: 0;
    }
    .file :global(.btn) {
      justify-content: center;
    }
    form > :global(.mismatch) {
      order: 4;
    }
    .actions {
      display: contents;
    }
    .actions > :global(.btn.danger) {
      order: 5;
      height: 48px;
      justify-content: center;
      font-size: 15px;
    }
    .right {
      order: 6;
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 16;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      padding: 12px 16px calc(14px + env(safe-area-inset-bottom, 0px));
      background: #fff;
      border-top: 1px solid var(--bleu-clair);
    }
    .right :global(.btn) {
      height: 48px;
      justify-content: center;
      font-size: 15px;
    }
  }
</style>
