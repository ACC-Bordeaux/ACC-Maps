<script lang="ts">
  import Loader from '../../lib/Loader.svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import {
    DIRECTION_LABELS,
    DIRECTIONS,
    DISCIPLINE_LABELS,
    RELIEF_LABELS,
    ROUTE_SORTS,
    ROUTE_SORT_LABELS,
    SLOTS,
    SLOT_LABELS,
    searchRoutes,
    type Direction,
    type PublicRouteSummary,
    type Relief,
    type RouteFilters,
    type Slot,
  } from '@accmaps/shared';
  import BottomSheet from '../../lib/BottomSheet.svelte';
  import { ENABLED_DISCIPLINES } from '../../lib/disciplines.js';
  import {
    activeFilterCount,
    DEFAULT_SORT,
    parseFilters,
    parseView,
    toQuery,
    type LibraryView,
  } from '../../lib/library-filters.js';
  import MemberHeader from '../../lib/MemberHeader.svelte';
  import { ApiRequestError } from '../../lib/api.js';
  import { listLibrary } from '../../lib/member-api.js';
  import LibraryDesktop from '../../lib/LibraryDesktop.svelte';
  import RouteCard from '../../lib/RouteCard.svelte';
  import { desktop } from '../../lib/viewport.svelte.js';
  let { data } = $props();

  const PAGE_STEP = 40;

  let library = $state<PublicRouteSummary[] | null>(null);
  let loadError = $state<string | null>(null);
  let shown = $state(PAGE_STEP);

  async function load() {
    loadError = null;
    try {
      library = await listLibrary();
    } catch (e) {
      loadError = e instanceof ApiRequestError ? e.message : 'Impossible de charger les parcours.';
    }
  }
  $effect(() => {
    void load();
  });

  const filters = $derived(parseFilters(page.url.searchParams));
  const results = $derived(library ? searchRoutes(library, filters) : []);
  const view = $derived(parseView(page.url.searchParams));
  const count = $derived(activeFilterCount(filters));
  const showPractice = ENABLED_DISCIPLINES.length > 1;

  function apply(next: RouteFilters, nextView: LibraryView = view) {
    shown = PAGE_STEP;
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string
    void goto(`${resolve('/parcours')}${toQuery(next, nextView)}`, {
      replace: true,
      reset: false,
    });
  }

  // "36 parcours · Route, vallonné"
  const summary = $derived(
    [
      filters.discipline ? DISCIPLINE_LABELS[filters.discipline] : null,
      filters.relief ? RELIEF_LABELS[filters.relief].toLowerCase() : null,
    ]
      .filter(Boolean)
      .join(', '),
  );

  // --- Filters sheet: edited as a draft, applied with "Voir N parcours" ---
  let sheetOpen = $state(false);
  let draft = $state<RouteFilters>({});
  const draftCount = $derived(library ? searchRoutes(library, draft).length : 0);

  function openSheet() {
    draft = { ...filters };
    sheetOpen = true;
  }
  function applyDraft() {
    apply({ ...draft, q: filters.q, sort: filters.sort });
    sheetOpen = false;
  }
  const resetDraft = () => (draft = { q: filters.q, sort: filters.sort });
  function toggleSlot(s: Slot) {
    const cur = draft.slots ?? [];
    draft.slots = cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s];
  }
  /** A number field: empty = no bound. */
  const bound = (e: Event) => {
    const raw = (e.currentTarget as HTMLInputElement).value.replace(',', '.').trim();
    const n = Number(raw);
    return raw === '' || !Number.isFinite(n) || n < 0 ? undefined : n;
  };
</script>

<svelte:head><title>Les parcours du club · ACC Maps</title></svelte:head>

{#if desktop.current}
  <LibraryDesktop
    {filters}
    {view}
    {results}
    loaded={library !== null}
    {loadError}
    onapply={apply}
    onreload={load}
  />
{:else}
  <div class="top">
    <MemberHeader user={data.user} />
    <div class="banner">
      <span class="kicker">BORDEAUX ET SES ALENTOURS</span>
      <h1>Les parcours du club</h1>
      <label class="search">
        <span class="sr-only">Rechercher un parcours</span>
        <input
          type="search"
          placeholder="Nom, n° de parcours…"
          value={filters.q ?? ''}
          oninput={(e) => apply({ ...filters, q: e.currentTarget.value })}
        />
      </label>
    </div>
  </div>

  <main>
    <div class="chips" role="group" aria-label="Filtres rapides">
      <button type="button" class="chip on" onclick={openSheet}>
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M4 7h16M7 12h10M10 17h4" />
        </svg>
        Filtres{count ? ` · ${count}` : ''}
      </button>
      {#if showPractice}
        <button
          type="button"
          class="chip"
          class:on={!filters.discipline}
          aria-pressed={!filters.discipline}
          onclick={() => apply({ ...filters, discipline: undefined })}
        >
          Toutes
        </button>
        {#each ENABLED_DISCIPLINES as d (d)}
          <button
            type="button"
            class="chip"
            class:on={filters.discipline === d}
            aria-pressed={filters.discipline === d}
            onclick={() => apply({ ...filters, discipline: d })}
          >
            {DISCIPLINE_LABELS[d]}
          </button>
        {/each}
      {/if}
    </div>

    <div class="bar">
      <p class="count" aria-live="polite">
        {#if library}<strong>{results.length} parcours</strong>{#if summary}
            · {summary}{/if}{/if}
      </p>
      <label class="sort">
        <span class="sr-only">Trier par</span>
        <select
          value={filters.sort ?? DEFAULT_SORT}
          onchange={(e) =>
            apply({ ...filters, sort: e.currentTarget.value as RouteFilters['sort'] })}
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
        <button type="button" class="btn" onclick={load}>Réessayer</button>
      </div>
    {:else if !library}
      <Loader label="Chargement des parcours" fill={false} />
    {:else if results.length === 0}
      <div class="state">
        <p><strong>Aucun parcours ne correspond.</strong></p>
        <button type="button" class="btn ghost" onclick={() => apply({ sort: filters.sort })}>
          Réinitialiser
        </button>
      </div>
    {:else}
      <ul class="list">
        {#each results.slice(0, shown) as r (r.id)}
          <li><RouteCard route={r} /></li>
        {/each}
      </ul>
      {#if results.length > shown}
        <button type="button" class="btn ghost more" onclick={() => (shown += PAGE_STEP)}>
          Afficher plus de parcours
        </button>
      {/if}
    {/if}
  </main>

  <BottomSheet open={sheetOpen} title="Filtres" onclose={() => (sheetOpen = false)}>
    {#if showPractice}
      <fieldset>
        <legend>Pratique</legend>
        <div class="row">
          <button
            type="button"
            class="chip"
            class:on={!draft.discipline}
            aria-pressed={!draft.discipline}
            onclick={() => (draft.discipline = undefined)}
          >
            Toutes
          </button>
          {#each ENABLED_DISCIPLINES as d (d)}
            <button
              type="button"
              class="chip"
              class:on={draft.discipline === d}
              aria-pressed={draft.discipline === d}
              onclick={() => (draft.discipline = d)}
            >
              {DISCIPLINE_LABELS[d]}
            </button>
          {/each}
        </div>
      </fieldset>
    {/if}

    <fieldset>
      <legend>Relief</legend>
      <div class="row">
        <button
          type="button"
          class="chip"
          class:on={!draft.relief}
          aria-pressed={!draft.relief}
          onclick={() => (draft.relief = undefined)}
        >
          Tous
        </button>
        {#each ['flat', 'hilly'] as const satisfies readonly Relief[] as r (r)}
          <button
            type="button"
            class="chip"
            class:on={draft.relief === r}
            aria-pressed={draft.relief === r}
            onclick={() => (draft.relief = r)}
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
          {@const on = draft.slots?.includes(s) ?? false}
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

    <div class="ranges">
      <fieldset>
        <legend>Distance · km</legend>
        <div class="pair">
          <input
            type="number"
            inputmode="decimal"
            min="0"
            placeholder="Min"
            aria-label="Distance minimale, en km"
            value={draft.distanceMinKm ?? ''}
            oninput={(e) => (draft.distanceMinKm = bound(e))}
          />
          <input
            type="number"
            inputmode="decimal"
            min="0"
            placeholder="Max"
            aria-label="Distance maximale, en km"
            value={draft.distanceMaxKm ?? ''}
            oninput={(e) => (draft.distanceMaxKm = bound(e))}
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
            value={draft.gainMinM ?? ''}
            oninput={(e) => (draft.gainMinM = bound(e))}
          />
          <input
            type="number"
            inputmode="numeric"
            min="0"
            placeholder="Max"
            aria-label="Dénivelé maximal, en mètres"
            value={draft.gainMaxM ?? ''}
            oninput={(e) => (draft.gainMaxM = bound(e))}
          />
        </div>
      </fieldset>
    </div>

    <div class="wind">
      <label for="wind">Vent venant de</label>
      <select
        id="wind"
        value={draft.wind ?? ''}
        onchange={(e) =>
          (draft.wind = (e.currentTarget.value || undefined) as Direction | undefined)}
      >
        <option value="">Aucune direction</option>
        {#each DIRECTIONS as d (d)}<option value={d}>{DIRECTION_LABELS[d]}</option>{/each}
      </select>
      <p class="help">
        Avec le tri « Face au vent », les parcours qui partent face au vent et rentrent vent dans le
        dos passent en premier.
      </p>
    </div>

    {#snippet footer()}
      <button type="button" class="btn ghost" onclick={resetDraft}>Réinitialiser</button>
      <button type="button" class="btn grow" onclick={applyDraft}>
        Voir {draftCount} parcours
      </button>
    {/snippet}
  </BottomSheet>
{/if}

<style>
  .top {
    background: var(--bleu-profond);
    color: #fff;
  }
  .banner {
    padding: 8px 16px 22px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 720px;
    margin: 0 auto;
  }
  .kicker {
    color: var(--bleu-clair);
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
  }
  h1 {
    margin: 0 0 6px;
    font-size: 28px;
    line-height: 1.1;
    text-transform: uppercase;
  }
  .search input {
    width: 100%;
    height: 48px;
    box-sizing: border-box;
    border: 0;
    border-radius: 24px;
    padding: 0 20px;
    font: inherit;
    font-size: 16px; /* avoids the zoom on iOS */
    color: var(--bleu-profond);
  }
  main {
    max-width: 720px;
    margin: 0 auto;
    padding: 16px 12px 40px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .chips,
  .row {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }
  .chips {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding: 2px 4px;
    scrollbar-width: none;
  }
  .chip {
    flex: none;
    min-height: 44px;
    padding: 0 18px;
    border-radius: 22px;
    border: 1.5px solid var(--bleu-clair);
    background: #fff;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    font-size: 15px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .chip.on {
    background: var(--bleu-profond);
    border-color: var(--bleu-profond);
    color: #fff;
  }
  /* Slot toggles: neutral until ticked, then the slot's own colours (colour = day, fill = length) */
  .chip.slot {
    background: #fff;
    color: var(--bleu-profond);
    border-color: var(--bleu-clair);
  }
  .chip.slot.slot-on {
    background: var(--slot-bg);
    color: var(--slot-fg);
    border-color: var(--slot-border);
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 4px;
  }
  .count {
    margin: 0;
    font-size: 15px;
    line-height: 1.3;
  }
  select,
  input[type='number'] {
    height: 44px;
    box-sizing: border-box;
    border-radius: 22px;
    border: 1.5px solid var(--bleu-clair);
    background: #fff;
    color: var(--bleu-profond);
    padding: 0 16px;
    font: inherit;
    font-size: 16px;
  }
  .sort select {
    max-width: 210px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .state {
    padding: 28px 16px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    margin: 0;
  }
  .state p {
    margin: 0;
  }
  .more {
    align-self: center;
  }
  /* Filters sheet */
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  legend,
  .wind label {
    padding: 0;
    margin-bottom: 8px;
    font-weight: 700;
    font-size: 15px;
  }
  .ranges {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  .pair {
    display: flex;
    gap: 8px;
  }
  .pair input {
    width: 100%;
    min-width: 0;
  }
  .wind {
    display: flex;
    flex-direction: column;
  }
  .wind select {
    width: 100%;
  }
  .help {
    margin: 8px 0 0;
    font-size: 14px;
    line-height: 1.3;
  }
  .grow {
    flex: 1;
    justify-content: center;
  }
  .btn {
    height: 48px;
    border-radius: 24px;
    font-size: 16px;
  }
</style>
