<script lang="ts">
  import { goto } from '$app/navigation';
  import Toast from '../../../../lib/Toast.svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { Discipline, GpxAnalysis, Slot } from '@accmaps/shared';
  import { analyseGpx, ApiRequestError, createRoute } from '../../../../lib/api.js';
  import { parsePlanningContext, planningQuery } from '../../../../lib/planning.js';
  import RouteMetaForm from '../../../../lib/RouteMetaForm.svelte';
  import RoutePreview from '../../../../lib/RoutePreview.svelte';
  import RouteStats from '../../../../lib/RouteStats.svelte';

  const MAX_BYTES = 10 * 1024 * 1024;

  // Coming from the planning panel: the new route goes back to the slot it was created for
  const planning = parsePlanningContext(page.url.searchParams);

  let file = $state<File | null>(null);
  let analysis = $state<GpxAnalysis | null>(null);
  let analysing = $state(false);
  let fileError = $state<string | null>(null);
  let dragging = $state(false);

  let name = $state('');
  let discipline = $state<Discipline>(planning?.discipline ?? 'road');
  let slots = $state<Slot[]>([]);
  let suggested = $state<Slot[]>([]);

  let saving = $state(false);
  let saveError = $state<string | null>(null);
  let submitted = $state(false);
  // Set when the file is already in the library: the message links to that route
  let duplicate = $state<{ id: number; name: string } | null>(null);

  async function pick(f: File | undefined) {
    if (!f) return;
    fileError = saveError = null;
    duplicate = null;
    submitted = false;
    if (f.size > MAX_BYTES) {
      fileError = 'Fichier trop volumineux (10 Mo maximum).';
      return;
    }
    analysing = true;
    try {
      const a = await analyseGpx(f);
      file = f;
      analysis = a;
      name = a.suggestions.name;
      // Guessed from the file name, otherwise road; a calendar's own discipline wins
      discipline = planning?.discipline ?? a.suggestions.discipline ?? 'road';
      slots = [...new Set([...a.suggestions.slots, ...(planning ? [planning.slot] : [])])];
      suggested = a.suggestions.slots;
    } catch (e) {
      // Keep the previous file, if any: an error does not clear the form
      fileError = e instanceof Error ? e.message : String(e);
    } finally {
      analysing = false;
    }
  }

  const nameMissing = $derived(submitted && name.trim() === '');

  async function save(e: SubmitEvent) {
    e.preventDefault();
    submitted = true;
    saveError = null;
    duplicate = null;
    if (!file || !analysis || name.trim() === '') return;
    saving = true;
    try {
      const created = await createRoute(file, {
        name: name.trim(),
        discipline: planning?.discipline ?? discipline,
        slots,
      });
      if (planning) {
        // Back to the planning, with the new route chosen for the slot
        const query = planningQuery(planning, created.id);
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string
        await goto(`${resolve('/admin/planification')}${query}`);
      } else {
        await goto(resolve('/admin/routes'));
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.body?.code === 'duplicate' && err.body.existingId) {
        duplicate = { id: err.body.existingId, name: err.body.existingName ?? 'ce parcours' };
      }
      saveError = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }

  const loopLabel = (a: GpxAnalysis) =>
    a.isLoop ? 'boucle fermée · départ et arrivée au même point' : 'parcours ouvert (aller simple)';
</script>

<svelte:head><title>Ajouter un parcours · Espace admin ACC</title></svelte:head>

{#if planning}
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string -->
  <a class="back" href={resolve('/admin/planification') + planningQuery(planning)}>
    ← Planification
  </a>
{:else}
  <a class="back" href={resolve('/admin/routes')}>← Bibliothèque des parcours</a>
{/if}
<h1 class="page-title">Ajouter un parcours</h1>

<div class="layout">
  <form onsubmit={save} novalidate>
    <section class="card">
      <h2>1 · Fichier GPX</h2>
      <div
        class="drop"
        class:dragging
        role="group"
        aria-label="Zone de dépôt du fichier GPX"
        ondragover={(e) => {
          e.preventDefault();
          dragging = true;
        }}
        ondragleave={() => (dragging = false)}
        ondrop={(e) => {
          e.preventDefault();
          dragging = false;
          void pick(e.dataTransfer?.files[0]);
        }}
      >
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
          {#if analysing}
            <strong>Lecture du fichier…</strong>
          {:else if file && analysis}
            <strong>{file.name}</strong>
            <span class="muted">Lu sans erreur · {loopLabel(analysis)}</span>
          {:else}
            <strong>Glissez un fichier .gpx ici</strong>
            <span class="muted">ou choisissez-le sur votre ordinateur (10 Mo maximum)</span>
          {/if}
        </div>
        <label class="btn ghost">
          {file ? 'Remplacer le fichier' : 'Choisir un fichier'}
          <input
            class="sr-only"
            type="file"
            accept=".gpx,application/gpx+xml,application/xml,text/xml"
            disabled={analysing}
            onchange={(e) => {
              void pick(e.currentTarget.files?.[0]);
              e.currentTarget.value = ''; // allows choosing the same file again
            }}
          />
        </label>
      </div>
      {#if fileError}<p class="error" role="alert">{fileError}</p>{/if}

      {#if analysis}
        <RouteStats
          distanceM={analysis.distanceM}
          elevationGainM={analysis.elevationGainM}
          relief={analysis.relief}
          outboundDirection={analysis.outboundDirection}
        />
        <p class="muted">
          Calculé à partir du fichier GPX, rien à saisir.
          {#if analysis.elevationGainM === null}Ce fichier ne contient pas d'altitude : dénivelé et
            relief indisponibles.{/if}
        </p>
      {/if}
    </section>

    <section class="card" class:disabled={!analysis}>
      <h2>2 · Infos pour les adhérents</h2>
      <RouteMetaForm
        bind:name
        bind:discipline
        bind:slots
        lockedDiscipline={planning?.discipline}
        {suggested}
        hint="(suggéré d'après la distance, modifiable)"
        {nameMissing}
        disabled={!analysis}
      />
    </section>

    {#if saveError}
      <Toast kind="warn" onclose={() => (saveError = null)}>
        {#if duplicate}
          Ce fichier est déjà au catalogue (« <a
            href={resolve('/admin/routes/[id]', { id: String(duplicate.id) })}
          >
            {duplicate.name}
          </a> »).
        {:else}
          {saveError}
        {/if}
      </Toast>
    {/if}
    <div class="actions">
      <a class="btn ghost" href={resolve('/admin/routes')}>Annuler</a>
      <button class="btn" type="submit" disabled={!analysis || saving}>
        {saving ? 'Enregistrement…' : 'Enregistrer le parcours'}
      </button>
    </div>
  </form>

  <RoutePreview
    track={analysis?.track ?? null}
    profile={analysis?.profile ?? []}
    elevationMinM={analysis?.elevationMinM ?? null}
    elevationMaxM={analysis?.elevationMaxM ?? null}
  />
</div>

<style>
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
  .card.disabled {
    opacity: 0.55;
  }
  .drop {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px;
    padding: 14px;
    border-radius: 16px;
    border: 1.5px dashed var(--bleu-clair);
    background: var(--voile);
  }
  .drop.dragging {
    border-color: var(--bleu-profond);
    background: var(--bleu-clair);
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
    justify-content: flex-end;
    gap: 8px;
    padding: 6px 0;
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
    .drop {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
      padding: 12px;
    }
    .grow {
      min-width: 0;
    }
    .drop :global(.btn) {
      justify-content: center;
    }
    .actions {
      order: 5;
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
    .actions :global(.btn) {
      height: 48px;
      justify-content: center;
      font-size: 15px;
    }
  }
</style>
