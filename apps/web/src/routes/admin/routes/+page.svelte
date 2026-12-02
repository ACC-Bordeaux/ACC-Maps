<script lang="ts">
  import { resolve } from '$app/paths';
  import type { RouteSummary } from '@accmaps/shared';
  import { DISCIPLINE_LABELS, RELIEF_LABELS, SLOT_LABELS } from '@accmaps/shared';
  import { listRoutes } from '../../../lib/api.js';
  import { formatDate, formatKm, formatMeters } from '../../../lib/format.js';
  import TrackPreview from '../../../lib/TrackPreview.svelte';

  let routes = $state<RouteSummary[] | null>(null);
  let error = $state<string | null>(null);
  let q = $state('');

  $effect(() => {
    listRoutes().then(
      (l) => (routes = l),
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
  });

  const shown = $derived(
    (routes ?? []).filter((p) => {
      const needle = q.trim().toLowerCase();
      return !needle || `${p.name} ${p.fileName} ${p.id}`.toLowerCase().includes(needle);
    }),
  );
</script>

<svelte:head><title>Parcours · Espace admin ACC</title></svelte:head>

<header>
  <div>
    <span class="kicker">
      {#if routes}{routes.length} parcours au catalogue{:else}Catalogue{/if}
    </span>
    <h1>Bibliothèque des parcours</h1>
  </div>
  <div class="header-actions">
    <a class="btn ghost" href={resolve('/admin/routes/import')}>Importer un dossier</a>
    <a class="btn" href={resolve('/admin/routes/new')}>+ Nouveau parcours</a>
  </div>
</header>

{#if error}
  <p class="notice" role="alert">{error}</p>
{:else if routes === null}
  <p>Chargement…</p>
{:else if routes.length === 0}
  <section class="empty">
    <h2>Aucun parcours pour l'instant</h2>
    <p>Importez un fichier GPX pour constituer le catalogue.</p>
    <a class="btn" href={resolve('/admin/routes/new')}>Ajouter le premier parcours</a>
  </section>
{:else}
  <div class="search">
    <label class="sr-only" for="q">Rechercher un parcours</label>
    <input
      id="q"
      type="search"
      placeholder="Rechercher : nom, fichier, n° de parcours…"
      bind:value={q}
    />
  </div>
  <section class="table-card" aria-label="Liste des parcours">
    <table>
      <colgroup>
        <col class="name-col" />
        <col class="discipline-col" />
        <col class="distance-col" />
        <col class="gain-col" />
        <col class="slots-col" />
        <col class="date-col" />
        <col class="actions-col" />
      </colgroup>
      <thead>
        <tr>
          <th>Parcours</th>
          <th>Pratique</th>
          <th class="num">Distance</th>
          <th class="num">D+</th>
          <th>Convient pour</th>
          <th>Ajouté le</th>
          <th><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        {#each shown as p (p.id)}
          <tr>
            <td>
              <div class="name">
                <div class="thumb">
                  <TrackPreview
                    track={p.thumb}
                    label="Tracé de {p.name}"
                    width={58}
                    height={38}
                    stroke={2.5}
                    marker={false}
                  />
                </div>
                <div>
                  <strong>{p.name}</strong><br />
                  <span class="muted">{p.fileName}</span>
                </div>
              </div>
            </td>
            <td>
              {DISCIPLINE_LABELS[p.discipline]}<br /><span class="muted">
                {p.relief ? RELIEF_LABELS[p.relief] : '—'}
              </span>
            </td>
            <td class="num"><strong>{formatKm(p.distanceM)}</strong></td>
            <td class="num">{formatMeters(p.elevationGainM)}</td>
            <td>
              {#each p.slots as c (c)}<span class="tag">{SLOT_LABELS[c]}</span>{:else}<span
                  class="tag dashed"
                >
                  Hors catégorie
                </span>{/each}
            </td>
            <td>{formatDate(p.createdAt)}</td>
            <td class="num edit">
              <a
                href={resolve('/admin/routes/[id]', { id: String(p.id) })}
                aria-label="Modifier {p.name}"
              >
                Modifier
              </a>
            </td>
          </tr>
        {:else}
          <tr><td colspan="6" class="muted none">Aucun résultat pour « {q} ».</td></tr>
        {/each}
      </tbody>
    </table>
  </section>
{/if}

<style>
  .header-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    margin-bottom: 20px;
  }
  .kicker {
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  h1 {
    margin: 4px 0 0;
    font-size: 32px;
    text-transform: uppercase;
    line-height: 1.1;
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  .btn {
    height: 44px;
    padding: 0 18px;
    border-radius: 20px;
    background: var(--bleu-profond);
    color: #fff;
    font-weight: 700;
    font-size: 14px;
    display: inline-flex;
    align-items: center;
    text-decoration: none;
  }
  .search {
    margin-bottom: 14px;
  }
  input {
    width: 100%;
    max-width: 520px;
    height: 44px;
    box-sizing: border-box;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    padding: 0 16px;
    font: inherit;
    font-size: 14px;
    color: inherit;
  }
  .table-card {
    background: #fff;
    border-radius: 16px;
    overflow-x: auto;
  }
  table {
    width: 100%;
    min-width: 900px;
    table-layout: fixed; /* widths in %: the route column stays compact on wide screens */
    border-collapse: collapse;
    font-size: 14px;
  }
  col.name-col {
    width: 30%;
  }
  col.discipline-col {
    width: 12%;
  }
  col.distance-col {
    width: 11%;
  }
  col.gain-col {
    width: 9%;
  }
  col.slots-col {
    width: 17%;
  }
  col.actions-col {
    width: 9%;
  }
  col.date-col {
    width: 12%;
  }
  th {
    text-align: left;
    padding: 14px 12px;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.6px;
  }
  td {
    padding: 12px;
    vertical-align: middle;
    border-top: 1px solid var(--voile);
  }
  th:first-child,
  td:first-child {
    padding-left: 16px;
  }
  .num {
    text-align: right;
    white-space: nowrap;
    padding-right: 24px;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 16px;
    min-width: 0;
  }
  .name > div:last-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .thumb {
    flex: none;
    width: 96px;
    height: 60px;
    border-radius: 20px;
    background: var(--voile);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .muted {
    font-size: 12px;
  }
  td.edit {
    padding-right: 16px;
  }
  td.edit a {
    font-weight: 700;
    font-size: 13px;
    color: inherit;
  }
  .none {
    text-align: center;
    padding: 24px;
  }
  .tag {
    display: inline-block;
    margin: 0 4px 2px 0;
    font-size: 12px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 10px;
    background: var(--bleu-clair);
  }
  .tag.dashed {
    background: #fff;
    border: 1.5px dashed var(--bleu-profond);
    padding: 1.5px 6.5px;
  }
  .empty {
    background: #fff;
    border-radius: 16px;
    padding: 40px 24px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
  .empty p {
    margin: 0;
  }
  .notice {
    padding: 14px 16px;
    border-radius: 16px;
    background: #fff;
    border: 2px dashed var(--bleu-profond);
  }
</style>
