<script lang="ts">
  import { resolve } from '$app/paths';
  import {
    DIRECTION_LABELS,
    DIRECTIONS,
    DISCIPLINE_LABELS,
    RELIEF_LABELS,
    ROUTE_SORTS,
    ROUTE_SORT_LABELS,
    SLOTS,
    SLOT_LABELS,
    type Direction,
    type PublicRouteSummary,
    type RouteFilters,
    type Slot,
  } from '@accmaps/shared';
  import { ENABLED_DISCIPLINES } from './disciplines.js';
  import { formatInt, formatKm } from './format.js';
  import { DEFAULT_SORT, type LibraryView } from './library-filters.js';
  import Loader from './Loader.svelte';
  import { publicGpxUrl } from './member-api.js';
  import SlotTag from './SlotTag.svelte';
  import TrackPreview from './TrackPreview.svelte';

  /**
   * Desktop library (≥ 1024 px): permanent filter panel applied live, grid or table. The state (filters,
   * sort, view) is owned by the page and lives in the URL; this component only draws it.
   */
  let {
    filters,
    view,
    results,
    loaded,
    loadError,
    onapply,
    onreload,
  }: {
    filters: RouteFilters;
    view: LibraryView;
    results: PublicRouteSummary[];
    loaded: boolean;
    loadError: string | null;
    onapply: (filters: RouteFilters, view?: LibraryView) => void;
    onreload: () => void;
  } = $props();

  const showPractice = ENABLED_DISCIPLINES.length > 1;
  const summary = $derived(
    [
      filters.discipline ? DISCIPLINE_LABELS[filters.discipline] : null,
      filters.relief ? RELIEF_LABELS[filters.relief].toLowerCase() : null,
    ]
      .filter(Boolean)
      .join(', ') || 'tous les parcours',
  );

  function toggleSlot(s: Slot) {
    const cur = filters.slots ?? [];
    onapply({ ...filters, slots: cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s] });
  }
  /** A number field: empty = no bound. */
  const bound = (e: Event) => {
    const raw = (e.currentTarget as HTMLInputElement).value.replace(',', '.').trim();
    const n = Number(raw);
    return raw === '' || !Number.isFinite(n) || n < 0 ? undefined : n;
  };
  const meta = (r: PublicRouteSummary) =>
    [DISCIPLINE_LABELS[r.discipline], r.relief ? RELIEF_LABELS[r.relief] : null]
      .filter(Boolean)
      .join(' · ');
  const slotsOf = (r: PublicRouteSummary) => SLOTS.filter((s) => r.slots.includes(s));
  const reset = () => onapply({ sort: filters.sort });
</script>

{#snippet download(r: PublicRouteSummary)}
  <!-- eslint-disable svelte/no-navigation-without-resolve -- file download, not a page -->
  <a
    class="btn primary"
    href={publicGpxUrl(r.id)}
    download
    aria-label="Télécharger le GPX du {r.name}"
  >
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
    </svg>
    GPX
  </a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

{#snippet tags(r: PublicRouteSummary)}
  {#if slotsOf(r).length}
    {#each slotsOf(r) as s (s)}<SlotTag slot={s} />{/each}
  {:else}
    <span class="none">Hors créneau</span>
  {/if}
{/snippet}

<div class="page">
  <header>
    <div>
      <span class="kicker">BORDEAUX ET SES ALENTOURS</span>
      <h1>Les parcours du club</h1>
    </div>
    <div class="view" role="group" aria-label="Affichage">
      <button
        type="button"
        class:on={view === 'grid'}
        aria-pressed={view === 'grid'}
        onclick={() => onapply(filters, 'grid')}
      >
        Grille
      </button>
      <button
        type="button"
        class:on={view === 'list'}
        aria-pressed={view === 'list'}
        onclick={() => onapply(filters, 'list')}
      >
        Liste
      </button>
    </div>
  </header>

  <section class="panel" aria-label="Filtres">
    <div class="line">
      <label class="search">
        <span class="sr-only">Rechercher un parcours</span>
        <input
          type="search"
          placeholder="Rechercher : nom, n° de parcours…"
          value={filters.q ?? ''}
          oninput={(e) => onapply({ ...filters, q: e.currentTarget.value })}
        />
      </label>
      {#if showPractice}
        <div class="row" role="group" aria-label="Pratique">
          <button
            type="button"
            class="chip"
            class:on={!filters.discipline}
            aria-pressed={!filters.discipline}
            onclick={() => onapply({ ...filters, discipline: undefined })}
          >
            Toutes
          </button>
          {#each ENABLED_DISCIPLINES as d (d)}
            <button
              type="button"
              class="chip"
              class:on={filters.discipline === d}
              aria-pressed={filters.discipline === d}
              onclick={() => onapply({ ...filters, discipline: d })}
            >
              {DISCIPLINE_LABELS[d]}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <div class="line fields">
      <fieldset>
        <legend>Relief</legend>
        <div class="segment">
          <button
            type="button"
            class:on={!filters.relief}
            aria-pressed={!filters.relief}
            onclick={() => onapply({ ...filters, relief: undefined })}
          >
            Tous
          </button>
          {#each ['flat', 'hilly'] as const as r (r)}
            <button
              type="button"
              class:on={filters.relief === r}
              aria-pressed={filters.relief === r}
              onclick={() => onapply({ ...filters, relief: r })}
            >
              {RELIEF_LABELS[r]}
            </button>
          {/each}
        </div>
      </fieldset>

      <fieldset>
        <legend>Convient pour</legend>
        <div class="row">
          {#each SLOTS as s (s)}
            {@const on = filters.slots?.includes(s) ?? false}
            <button
              type="button"
              class="chip slot slot-{s}"
              class:slot-on={on}
              aria-pressed={on}
              onclick={() => toggleSlot(s)}
            >
              {#if on}<span aria-hidden="true">✓ </span>{/if}{SLOT_LABELS[s]}
            </button>
          {/each}
        </div>
      </fieldset>

      <fieldset>
        <legend>Distance · km</legend>
        <div class="pair">
          <input
            type="number"
            inputmode="decimal"
            min="0"
            placeholder="Min"
            aria-label="Distance minimale, en km"
            value={filters.distanceMinKm ?? ''}
            oninput={(e) => onapply({ ...filters, distanceMinKm: bound(e) })}
          />
          <input
            type="number"
            inputmode="decimal"
            min="0"
            placeholder="Max"
            aria-label="Distance maximale, en km"
            value={filters.distanceMaxKm ?? ''}
            oninput={(e) => onapply({ ...filters, distanceMaxKm: bound(e) })}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend>D+ · m</legend>
        <div class="pair">
          <input
            type="number"
            inputmode="numeric"
            min="0"
            placeholder="Min"
            aria-label="Dénivelé minimal, en mètres"
            value={filters.gainMinM ?? ''}
            oninput={(e) => onapply({ ...filters, gainMinM: bound(e) })}
          />
          <input
            type="number"
            inputmode="numeric"
            min="0"
            placeholder="Max"
            aria-label="Dénivelé maximal, en mètres"
            value={filters.gainMaxM ?? ''}
            oninput={(e) => onapply({ ...filters, gainMaxM: bound(e) })}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend><label for="wind-desktop">Vent venant de</label></legend>
        <select
          id="wind-desktop"
          value={filters.wind ?? ''}
          onchange={(e) =>
            onapply({
              ...filters,
              wind: (e.currentTarget.value || undefined) as Direction | undefined,
            })}
        >
          <option value="">Aucune direction</option>
          {#each DIRECTIONS as d (d)}<option value={d}>{DIRECTION_LABELS[d]}</option>{/each}
        </select>
      </fieldset>

      <button type="button" class="reset" onclick={reset}>Réinitialiser</button>
    </div>
  </section>

  <div class="bar">
    <p class="count" aria-live="polite">
      {#if loaded}<strong>{results.length} parcours</strong> · {summary}{/if}
    </p>
    <label class="sort">
      <span>Trier par</span>
      <select
        value={filters.sort ?? DEFAULT_SORT}
        onchange={(e) =>
          onapply({ ...filters, sort: e.currentTarget.value as RouteFilters['sort'] })}
      >
        {#each ROUTE_SORTS.filter((s) => s !== 'recent') as s (s)}
          <option value={s}>{ROUTE_SORT_LABELS[s]}</option>
        {/each}
      </select>
    </label>
  </div>

  {#if loadError}
    <div class="state" role="alert">
      <p>{loadError}</p>
      <button type="button" class="btn" onclick={onreload}>Réessayer</button>
    </div>
  {:else if !loaded}
    <Loader label="Chargement des parcours" fill={false} />
  {:else if results.length === 0}
    <div class="state">
      <p><strong>Aucun parcours ne correspond</strong></p>
      <button type="button" class="btn ghost" onclick={reset}>Réinitialiser les filtres</button>
    </div>
  {:else if view === 'grid'}
    <ul class="grid">
      {#each results as r (r.id)}
        <li class="card">
          <a
            class="top"
            href={resolve('/parcours/[id]', { id: String(r.id) })}
            aria-label="{r.name}, voir le détail"
          >
            <span class="thumb">
              <TrackPreview
                track={r.thumb}
                label="Tracé du {r.name}"
                width={300}
                height={170}
                stroke={3.5}
                marker={false}
              />
            </span>
            <span class="head">
              <strong class="name">{r.name}</strong>
              <span class="meta">{meta(r)}</span>
            </span>
          </a>
          <div class="body">
            <p class="nums">
              <strong>{formatKm(r.distanceM)}</strong>
              <strong>
                {r.elevationGainM === null ? '—' : `${formatInt(r.elevationGainM)} m D+`}
              </strong>
            </p>
            <p class="tags">{@render tags(r)}</p>
            <div class="actions">
              {@render download(r)}
              <a class="btn ghost" href={resolve('/parcours/[id]', { id: String(r.id) })}>Détail</a>
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="table-wrap">
      <table>
        <caption class="sr-only">Les parcours du club</caption>
        <thead>
          <tr>
            <th scope="col">Parcours</th>
            <th scope="col">Pratique · relief</th>
            <th scope="col" class="num">Distance</th>
            <th scope="col" class="num">D+</th>
            <th scope="col">Convient pour</th>
            <th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {#each results as r (r.id)}
            <tr>
              <th scope="row">
                <a class="cell-name" href={resolve('/parcours/[id]', { id: String(r.id) })}>
                  <span class="mini">
                    <TrackPreview
                      track={r.thumb}
                      label="Tracé du {r.name}"
                      width={96}
                      height={64}
                      stroke={3}
                      marker={false}
                    />
                  </span>
                  {r.name}
                </a>
              </th>
              <td>{meta(r)}</td>
              <td class="num"><strong>{formatKm(r.distanceM)}</strong></td>
              <td class="num">
                <strong>
                  {r.elevationGainM === null ? '—' : `${formatInt(r.elevationGainM)} m`}
                </strong>
              </td>
              <td>{@render tags(r)}</td>
              <td class="act">
                {@render download(r)}
                <a class="btn ghost" href={resolve('/parcours/[id]', { id: String(r.id) })}>
                  Détail
                </a>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<style>
  .page {
    padding: 28px 32px 48px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .kicker {
    font-weight: 700;
    font-size: 14px;
    letter-spacing: 1.5px;
  }
  h1 {
    margin: 4px 0 0;
    font-size: 40px;
    line-height: 1.1;
    text-transform: uppercase;
  }
  .view,
  .segment {
    display: inline-flex;
    gap: 4px;
    padding: 4px;
    border-radius: 24px;
    border: 1.5px solid var(--bleu-clair);
    background: #fff;
  }
  .segment {
    background: var(--voile);
    border: 0;
  }
  .view button,
  .segment button {
    min-height: 44px;
    padding: 0 20px;
    border: 0;
    border-radius: 20px;
    background: transparent;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    font-size: 16px;
    cursor: pointer;
  }
  .view button.on,
  .segment button.on {
    background: var(--bleu-profond);
    color: #fff;
  }
  .panel {
    background: #fff;
    border-radius: 16px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .line {
    display: flex;
    gap: 12px;
    align-items: center;
  }
  .line.fields {
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 16px 28px;
  }
  .search {
    flex: 1;
  }
  .search input {
    width: 100%;
    height: 52px;
    box-sizing: border-box;
    border: 1.5px solid var(--bleu-clair);
    border-radius: 26px;
    padding: 0 24px;
    font: inherit;
    font-size: 16px;
    color: var(--bleu-profond);
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  legend,
  legend label {
    padding: 0;
    margin-bottom: 8px;
    font-weight: 700;
    font-size: 14px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  .row {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }
  .chip {
    min-height: 44px;
    padding: 0 18px;
    border-radius: 22px;
    border: 1.5px solid var(--bleu-clair);
    background: #fff;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    font-size: 15px;
    cursor: pointer;
  }
  .chip.on {
    background: var(--bleu-profond);
    border-color: var(--bleu-profond);
    color: #fff;
  }
  /* Slot toggles keep their day colour as an outline; ticked, they take the slot's own fill */
  .chip.slot {
    border-color: var(--slot-border);
    background: #fff;
    color: var(--bleu-profond);
  }
  .chip.slot.slot-on {
    background: var(--slot-bg);
    color: var(--slot-fg);
  }
  .pair {
    display: flex;
    gap: 8px;
  }
  .pair input {
    width: 104px;
  }
  input[type='number'],
  select {
    height: 48px;
    box-sizing: border-box;
    border-radius: 24px;
    border: 1.5px solid var(--bleu-clair);
    background: #fff;
    color: var(--bleu-profond);
    padding: 0 18px;
    font: inherit;
    font-size: 16px;
  }
  .reset {
    min-height: 44px;
    padding: 0 8px;
    border: 0;
    background: transparent;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    font-size: 16px;
    text-decoration: underline;
    cursor: pointer;
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .count {
    margin: 0;
    font-size: 18px;
  }
  .sort {
    display: inline-flex;
    align-items: center;
    gap: 12px;
  }
  .state {
    padding: 40px 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    text-align: center;
  }
  .state p {
    margin: 0;
    font-size: 18px;
  }
  .btn {
    min-height: 48px;
    height: auto;
    padding: 0 22px;
    justify-content: center;
    font-size: 16px;
  }
  .btn.primary {
    background: var(--bleu-profond);
    color: #fff;
  }
  .btn.ghost {
    border-color: var(--bleu-profond);
  }
  .none {
    display: inline-block;
    padding: 1.5px 10px;
    border-radius: 10px;
    border: 1.5px solid var(--bleu-clair);
    background: #fff;
    font-size: 12px;
    font-weight: 700;
  }
  /* Grid */
  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 24px;
  }
  .card {
    background: #fff;
    border-radius: 16px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .top {
    color: inherit;
    text-decoration: none;
    display: flex;
    flex-direction: column;
  }
  .thumb {
    display: block;
    height: 200px;
    padding: 12px 16px;
    box-sizing: border-box;
    background: var(--bleu-clair);
  }
  .thumb :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
    padding: 16px 20px 0;
  }
  .name {
    font-size: 22px;
    text-transform: uppercase;
  }
  .meta {
    font-size: 14px;
    text-align: right;
  }
  .top:focus-visible {
    outline-offset: -3px;
  }
  .body {
    padding: 8px 20px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1;
  }
  .nums {
    margin: 0;
    display: flex;
    gap: 18px;
    font-size: 20px;
  }
  .tags {
    margin: 0;
    flex: 1;
    min-height: 56px;
    align-content: flex-start;
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  /* Table */
  .table-wrap {
    background: #fff;
    border-radius: 16px;
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
  }
  th,
  td {
    padding: 12px 16px;
    text-align: left;
    vertical-align: middle;
    border-bottom: 1px solid var(--voile);
  }
  thead th {
    font-size: 13px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  tbody tr:last-child > * {
    border-bottom: 0;
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .cell-name {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 44px;
    color: inherit;
    font-size: 17px;
    text-transform: uppercase;
    text-decoration: none;
  }
  .mini {
    flex: none;
    width: 72px;
    height: 52px;
    padding: 4px;
    box-sizing: border-box;
    border-radius: 10px;
    background: var(--bleu-clair);
  }
  .mini :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
  .act {
    white-space: nowrap;
  }
  .act .btn + .btn {
    margin-left: 8px;
  }
</style>
