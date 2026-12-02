<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { Creneau, GpxAnalysis, Pratique } from '@accmaps/shared';
  import {
    CRENEAUX,
    CRENEAU_LABELS,
    DIRECTION_LABELS,
    PRATIQUES,
    PRATIQUE_LABELS,
    RELIEF_LABELS,
  } from '@accmaps/shared';
  import { analyseGpx, ApiRequestError, createParcours } from '../../../../lib/api.js';
  import { formatKm, formatMeters } from '../../../../lib/format.js';
  import ElevationProfile from '../../../../lib/ElevationProfile.svelte';
  import { trackPosition } from '../../../../lib/geo.js';
  import TrackMap from '../../../../lib/TrackMap.svelte';

  const MAX_BYTES = 10 * 1024 * 1024;

  let file = $state<File | null>(null);
  let analysis = $state<GpxAnalysis | null>(null);
  let analysing = $state(false);
  let fileError = $state<string | null>(null);
  let dragging = $state(false);

  let name = $state('');
  let pratique = $state<Pratique>('route');
  let creneaux = $state<Creneau[]>([]);
  let suggested = $state<Creneau[]>([]);

  let hoverFraction = $state<number | null>(null);
  const cursor = $derived(
    analysis && hoverFraction !== null ? trackPosition(analysis.track, hoverFraction) : null,
  );

  let saving = $state(false);
  let saveError = $state<string | null>(null);
  let duplicateId = $state<number | null>(null);
  let submitted = $state(false);

  async function pick(f: File | undefined) {
    if (!f) return;
    fileError = saveError = null;
    duplicateId = null;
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
      pratique = a.suggestions.pratique ?? 'route'; // déduit du nom de fichier, sinon Route
      creneaux = [...a.suggestions.creneaux];
      suggested = a.suggestions.creneaux;
    } catch (e) {
      // On garde l'éventuel fichier précédent : une erreur ne vide pas le formulaire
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
    if (!file || !analysis || name.trim() === '') return;
    saving = true;
    try {
      await createParcours(file, { name: name.trim(), pratique, creneaux });
      await goto(resolve('/admin/parcours'));
    } catch (err) {
      if (err instanceof ApiRequestError && err.body?.code === 'duplicate') {
        duplicateId = err.body.existingId ?? null;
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

<a class="back" href={resolve('/admin/parcours')}>← Bibliothèque des parcours</a>
<h1>Ajouter un parcours</h1>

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
              e.currentTarget.value = ''; // permet de re-choisir le même fichier
            }}
          />
        </label>
      </div>
      {#if fileError}<p class="error" role="alert">{fileError}</p>{/if}

      {#if analysis}
        <dl class="stats">
          <div>
            <dt>Distance</dt>
            <dd>{formatKm(analysis.distanceM)}</dd>
          </div>
          <div>
            <dt>Dénivelé +</dt>
            <dd>{formatMeters(analysis.elevationGainM)}</dd>
          </div>
          <div>
            <dt>Relief</dt>
            <dd>{analysis.relief ? RELIEF_LABELS[analysis.relief] : '—'}</dd>
          </div>
          <div>
            <dt>Sens de l'aller</dt>
            <dd>{DIRECTION_LABELS[analysis.outboundDirection]}</dd>
          </div>
        </dl>
        <p class="muted">
          Calculé à partir du fichier GPX, rien à saisir.
          {#if analysis.elevationGainM === null}Ce fichier ne contient pas d'altitude : dénivelé et
            relief indisponibles.{/if}
        </p>
      {/if}
    </section>

    <section class="card" class:disabled={!analysis}>
      <h2>2 · Infos pour les adhérents</h2>
      <fieldset disabled={!analysis}>
        <div class="field">
          <label for="nom">Nom du parcours</label>
          <input
            id="nom"
            bind:value={name}
            maxlength="120"
            aria-invalid={nameMissing}
            aria-describedby={nameMissing ? 'nom-err' : undefined}
            class:dashed={nameMissing}
          />
          {#if nameMissing}<span id="nom-err" class="error">Le nom est obligatoire.</span>{/if}
        </div>

        <fieldset class="choices">
          <legend>Pratique</legend>
          <div class="row">
            {#each PRATIQUES as p (p)}
              <label class="chip" class:on={pratique === p}>
                <input type="radio" name="pratique" value={p} bind:group={pratique} />
                {PRATIQUE_LABELS[p]}
              </label>
            {/each}
          </div>
        </fieldset>

        <fieldset class="choices">
          <legend>
            Convient pour <span class="muted">(suggéré d'après la distance, modifiable)</span>
          </legend>
          <div class="row">
            {#each CRENEAUX as c (c)}
              <label class="chip" class:on={creneaux.includes(c)}>
                <input type="checkbox" value={c} bind:group={creneaux} />
                {CRENEAU_LABELS[c]}{#if suggested.includes(c)}<span class="sr-only">
                    (suggéré)
                  </span>{/if}
              </label>
            {/each}
          </div>
          {#if analysis && creneaux.length === 0}
            <span class="muted">Aucun créneau : le parcours sera « hors catégorie ».</span>
          {/if}
        </fieldset>
      </fieldset>
    </section>

    {#if saveError}
      <p class="error box" role="alert">
        {saveError}
        {#if duplicateId}<a href={resolve('/admin/parcours')}>Voir la bibliothèque</a>{/if}
      </p>
    {/if}
    <div class="actions">
      <a class="btn ghost" href={resolve('/admin/parcours')}>Annuler</a>
      <button class="btn" type="submit" disabled={!analysis || saving}>
        {saving ? 'Enregistrement…' : 'Enregistrer le parcours'}
      </button>
    </div>
  </form>

  <aside aria-label="Aperçu">
    <div class="card preview">
      <div class="map">
        {#if analysis}
          <TrackMap track={analysis.track} label="Aperçu du tracé sur la carte" {cursor} />
        {:else}
          <p class="muted placeholder">L'aperçu du tracé apparaît dès que le fichier est lu.</p>
        {/if}
      </div>
      <div class="profile">
        {#if analysis && analysis.profile.length}
          <strong class="small">
            Profil · {analysis.elevationMinM} → {analysis.elevationMaxM} m
          </strong>
          <ElevationProfile
            profile={analysis.profile}
            label="Profil altimétrique du parcours"
            onhover={(f) => (hoverFraction = f)}
          />
        {:else if analysis}
          <span class="muted">Pas de profil : le fichier n'a pas d'altitude.</span>
        {/if}
      </div>
    </div>
  </aside>
</div>

<style>
  .back {
    font-size: 13px;
    font-weight: 700;
    color: inherit;
  }
  h1 {
    margin: 6px 0 20px;
    font-size: 32px;
    text-transform: uppercase;
    line-height: 1.1;
  }
  h2 {
    margin: 0;
    font-size: 17px;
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
  aside {
    flex: 1 1 340px;
    max-width: 440px;
    position: sticky;
    top: 16px;
  }
  .card {
    background: #fff;
    border-radius: 16px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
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
  .muted {
    font-size: 12px;
  }
  .small {
    font-size: 13px;
  }
  .btn {
    height: 44px;
    padding: 0 18px;
    border-radius: 20px;
    border: 1px solid var(--bleu-profond);
    background: var(--bleu-profond);
    color: #fff;
    font: inherit;
    font-weight: 700;
    font-size: 14px;
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    cursor: pointer;
    box-sizing: border-box;
  }
  .btn.ghost {
    background: #fff;
    color: var(--bleu-profond);
    border-color: var(--bleu-clair);
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn:has(:focus-visible) {
    outline: 3px solid var(--bleu-clair);
    outline-offset: 2px;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 10px;
    margin: 0;
  }
  .stats div {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--voile);
  }
  dt {
    font-size: 12px;
  }
  dd {
    margin: 2px 0 0;
    font-weight: 700;
    font-size: 18px;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  fieldset.choices {
    gap: 8px;
  }
  legend {
    font-size: 13px;
    font-weight: 700;
    margin-bottom: 8px;
    padding: 0;
  }
  legend .muted {
    font-weight: 400;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field label {
    font-size: 13px;
    font-weight: 700;
  }
  input#nom {
    height: 44px;
    box-sizing: border-box;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    padding: 0 12px;
    font: inherit;
    font-size: 15px;
    color: inherit;
  }
  input#nom.dashed {
    border: 1.5px dashed var(--bleu-profond);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    box-sizing: border-box;
    padding: 0 14px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    font-size: 14px;
    cursor: pointer;
  }
  .chip.on {
    border: 2px solid var(--bleu-profond);
    padding: 0 13px;
    font-weight: 700;
  }
  .chip:has(:focus-visible) {
    outline: 3px solid var(--bleu-clair);
    outline-offset: 2px;
  }
  .error {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
  }
  .error.box {
    padding: 12px 16px;
    border-radius: 16px;
    background: #fff;
    border: 2px dashed var(--bleu-profond);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    padding: 6px 0;
  }
  .preview {
    padding: 0;
    gap: 0;
    overflow: hidden;
  }
  .map {
    height: 260px;
    background: var(--bleu-clair);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    box-sizing: border-box;
  }
  .placeholder {
    max-width: 220px;
    text-align: center;
    font-size: 13px;
  }
  .profile {
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 60px;
  }
</style>
