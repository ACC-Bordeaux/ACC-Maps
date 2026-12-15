<script lang="ts">
  import Loader from '../../../lib/Loader.svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { Direction, RouteSummary } from '@accmaps/shared';
  import {
    DIRECTION_LABELS,
    DIRECTIONS,
    DISCIPLINE_LABELS,
    RELIEFS,
    RELIEF_LABELS,
    SLOTS,
    SLOT_LABELS,
    ROUTE_SORT_LABELS,
    headwindScore,
  } from '@accmaps/shared';
  import {
    parseAdminRouteList,
    toAdminRouteListQuery,
    type AdminRouteListState,
    type SortKey,
  } from '../../../lib/admin-route-list.js';
  import { getRouteUsage, listRoutes } from '../../../lib/api.js';
  import { ENABLED_DISCIPLINES } from '../../../lib/disciplines.js';
  import { formatDate, formatKm, formatMeters } from '../../../lib/format.js';
  import { listLibrary } from '../../../lib/member-api.js';
  import BottomSheet from '../../../lib/BottomSheet.svelte';
  import SlotTag from '../../../lib/SlotTag.svelte';
  import TrackPreview from '../../../lib/TrackPreview.svelte';
  import { adminMobile } from '../../../lib/viewport.svelte.js';

  let routes = $state<RouteSummary[] | null>(null);
  let error = $state<string | null>(null);
  // Search, filters and sort live in the URL: the list survives a reload, the back button, and a
  // round trip to a route's page (which gets the query back in `?liste=`)
  const listState = $derived(parseAdminRouteList(page.url.searchParams));
  const disciplines = $derived(listState.disciplines);
  const reliefs = $derived(listState.reliefs);
  const slots = $derived(listState.slots);
  const sortKey = $derived(listState.sortKey);
  const sortDir = $derived(listState.sortDir);
  const wind = $derived(listState.wind);
  // Local copy of the search box so typing is never overwritten by the (async) URL update
  let q = $derived(listState.q);
  const listQuery = $derived(toAdminRouteListQuery(listState));
  const routeHref = (id: number) =>
    `${resolve('/admin/routes/[id]', { id: String(id) })}${listQuery ? `?liste=${encodeURIComponent(listQuery.slice(1))}` : ''}`;

  function update(patch: Partial<AdminRouteListState>) {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string
    void goto(`${resolve('/admin/routes')}${toAdminRouteListQuery({ ...listState, ...patch })}`, {
      replace: true,
      reset: false,
    });
  }
  function toggle<T>(current: T[], value: T): T[] {
    return current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  }

  // Slots scheduled today or later, per route (absent = never scheduled = 0)
  let upcoming = $state(new Map<number, number>());

  $effect(() => {
    Promise.all([listRoutes(), getRouteUsage()]).then(
      ([l, u]) => {
        routes = l;
        upcoming = new Map(u.map((x) => [x.routeId, x.upcomingCount]));
      },
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
  });

  // Outbound direction of each route, for the "Face au vent" sort (only the public list carries it)
  let directions = $state(new Map<number, Direction>());
  $effect(() => {
    listLibrary().then(
      (l) => (directions = new Map(l.map((r) => [r.id, r.outboundDirection]))),
      () => {}, // the sort then falls back to the distance
    );
  });

  const upcomingOf = (id: number) => upcoming.get(id) ?? 0;
  // One column at a time: ascending, then descending, then the catalogue order again
  function cycleSort(key: SortKey) {
    if (sortKey !== key) update({ sortKey: key, sortDir: 'asc' });
    else if (sortDir === 'asc') update({ sortDir: 'desc' });
    else update({ sortKey: null, sortDir: 'asc' });
  }
  const sortArrow = (key: SortKey) => (sortKey !== key ? '↕' : sortDir === 'asc' ? '↑' : '↓');
  const ariaSort = (key: SortKey) =>
    sortKey !== key ? 'none' : sortDir === 'asc' ? 'ascending' : 'descending';

  // null = no value: such routes always go last, whatever the direction
  const sortValue: Record<SortKey, (p: RouteSummary) => string | number | null> = {
    name: (p) => p.name,
    // Practice first, then relief (flat → mountainous)
    discipline: (p) =>
      DISCIPLINE_LABELS[p.discipline] + (p.relief === null ? 9 : RELIEFS.indexOf(p.relief)),
    distance: (p) => p.distanceM,
    gain: (p) => p.elevationGainM,
    upcoming: (p) => upcomingOf(p.id),
    // Earliest suitable slot of the week; "Hors catégorie" last
    slots: (p) => (p.slots.length === 0 ? null : Math.min(...p.slots.map((s) => SLOTS.indexOf(s)))),
    createdAt: (p) => p.createdAt,
    // Routes starting into the wind first; without a wind direction, the shortest first
    wind: (p) => {
      const d = directions.get(p.id);
      return wind && d ? -headwindScore(d, wind) : p.distanceM;
    },
  };

  function compare(a: string | number | null, b: string | number | null, dir: number): number {
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    if (typeof a === 'string' && typeof b === 'string') {
      return dir * a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });
    }
    return dir * (Number(a) - Number(b));
  }

  const shown = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    const list = (routes ?? []).filter(
      (p) =>
        (!needle || `${p.name} ${p.fileName} ${p.id}`.toLowerCase().includes(needle)) &&
        (disciplines.length === 0 || disciplines.includes(p.discipline)) &&
        (reliefs.length === 0 || (p.relief !== null && reliefs.includes(p.relief))) &&
        (slots.length === 0 || p.slots.some((s) => slots.includes(s))),
    );
    if (sortKey === null) return list;
    // Array.sort is stable: routes with the same value keep the catalogue order
    const value = sortValue[sortKey];
    const dir = sortDir === 'asc' ? 1 : -1;
    return list.toSorted((a, b) => compare(value(a), value(b), dir));
  });

  const filtered = $derived(
    q.trim() !== '' ||
      disciplines.length > 0 ||
      reliefs.length > 0 ||
      slots.length > 0 ||
      wind !== undefined,
  );

  // Mobile sort: the same choices as the member library (the table headers cover the rest on desktop)
  const MOBILE_SORTS = ['distance_asc', 'distance_desc', 'gain_asc', 'gain_desc', 'wind'] as const;
  type MobileSort = (typeof MOBILE_SORTS)[number];
  const sortSelectValue = $derived<MobileSort | ''>(
    sortKey === 'wind'
      ? 'wind'
      : sortKey === 'distance' || sortKey === 'gain'
        ? (`${sortKey}_${sortDir}` as MobileSort)
        : '',
  );
  function pickSort(value: string) {
    if (value === 'wind') update({ sortKey: 'wind', sortDir: 'asc' });
    else {
      const [key, dir] = value.split('_') as ['distance' | 'gain', 'asc' | 'desc'];
      update({ sortKey: key, sortDir: dir });
    }
  }

  /** Mobile: the filters live in a bottom sheet opened by the "Filtres" button */
  let sheetOpen = $state(false);
  const activeCount = $derived(disciplines.length + reliefs.length + slots.length + (wind ? 1 : 0));

  function reset() {
    update({ q: '', disciplines: [], reliefs: [], slots: [], wind: undefined });
  }
</script>

<svelte:head><title>Parcours · ACC Maps admin</title></svelte:head>

<header>
  <div>
    <span class="kicker">
      {#if routes}{routes.length} parcours au catalogue{:else}Catalogue{/if}
    </span>
    <h1>Bibliothèque des parcours</h1>
  </div>
  <div class="header-actions">
    <a class="btn new-desktop" href={resolve('/admin/routes/import')}>+ Nouveaux parcours</a>
  </div>
</header>

{#if error}
  <p class="notice" role="alert">{error}</p>
{:else if routes === null}
  <Loader label="Chargement des parcours" fill={false} />
{:else if routes.length === 0}
  <section class="empty">
    <h2>Aucun parcours pour l'instant</h2>
    <p>Importez un fichier GPX pour constituer le catalogue.</p>
    <a class="btn" href={resolve('/admin/routes/import')}>Ajouter le premier parcours</a>
  </section>
{:else}
  <section class="filters" aria-label="Filtres">
    <div class="search">
      <label class="sr-only" for="q">Rechercher un parcours</label>
      <input
        id="q"
        type="search"
        placeholder="Rechercher : nom, fichier, n° de parcours…"
        value={q}
        oninput={(e) => {
          q = e.currentTarget.value;
          update({ q });
        }}
      />
    </div>
    {#if !adminMobile.current}
      {@render groupsBlock()}
    {/if}
    <div class="status" aria-live="polite">
      {#if adminMobile.current}
        <button type="button" class="filters-btn" onclick={() => (sheetOpen = true)}>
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
          Filtres{activeCount ? ` · ${activeCount}` : ''}
        </button>
      {/if}
      {#if filtered && !adminMobile.current}<button type="button" class="reset" onclick={reset}>
          Réinitialiser les filtres
        </button>{/if}
      <label class="sort-mobile">
        <span class="sr-only">Trier par</span>
        <select value={sortSelectValue} onchange={(e) => pickSort(e.currentTarget.value)}>
          {#if sortSelectValue === ''}<option value="" disabled>Tri du tableau</option>{/if}
          {#each MOBILE_SORTS as k (k)}<option value={k}>{ROUTE_SORT_LABELS[k]}</option>{/each}
        </select>
      </label>
    </div>
  </section>
  <!-- Mobile: one card per route instead of the table -->
  <ul class="cards" aria-label="Liste des parcours">
    {#each shown as p (p.id)}
      <li>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string, see routeHref -->
        <a class="card-link" href={routeHref(p.id)}>
          <div class="thumb">
            <TrackPreview
              track={p.thumb}
              label=""
              width={50}
              height={36}
              stroke={2.5}
              marker={false}
            />
          </div>
          <div class="card-body">
            <strong>{p.name}</strong>
            <span>
              {formatKm(p.distanceM)} · {formatMeters(p.elevationGainM)} D+ · {DISCIPLINE_LABELS[
                p.discipline
              ]}{p.relief ? ` · ${RELIEF_LABELS[p.relief]}` : ''}
            </span>
            <span class="card-tags">
              {#each p.slots as c (c)}<SlotTag slot={c} />{:else}<span class="tag dashed">
                  Hors catégorie
                </span>{/each}
            </span>
            <span class="card-next">À venir : {upcomingOf(p.id)}</span>
          </div>
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </a>
      </li>
    {:else}
      <li class="muted none">Aucun parcours ne correspond aux filtres.</li>
    {/each}
  </ul>
  <a class="fab" href={resolve('/admin/routes/import')}>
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
      <path d="M12 5v14M5 12h14" />
    </svg>
    Nouveaux parcours
  </a>
  <section class="table-card" aria-label="Liste des parcours">
    <table>
      <colgroup>
        <col class="name-col" />
        <col class="discipline-col" />
        <col class="distance-col" />
        <col class="gain-col" />
        <col class="upcoming-col" />
        <col class="slots-col" />
        <col class="date-col" />
        <col class="actions-col" />
      </colgroup>
      <thead>
        <tr>
          <th aria-sort={ariaSort('name')}>
            <button
              type="button"
              class="sort"
              onclick={() => cycleSort('name')}
              title="Trier par nom"
            >
              Parcours <span aria-hidden="true">{sortArrow('name')}</span>
            </button>
          </th>
          <th aria-sort={ariaSort('discipline')}>
            <button
              type="button"
              class="sort"
              onclick={() => cycleSort('discipline')}
              title="Trier par pratique, puis relief"
            >
              Pratique <span aria-hidden="true">{sortArrow('discipline')}</span>
            </button>
          </th>
          <th class="num" aria-sort={ariaSort('distance')}>
            <button
              type="button"
              class="sort"
              onclick={() => cycleSort('distance')}
              title="Trier par distance"
            >
              Distance <span aria-hidden="true">{sortArrow('distance')}</span>
            </button>
          </th>
          <th class="num" aria-sort={ariaSort('gain')}>
            <button
              type="button"
              class="sort"
              onclick={() => cycleSort('gain')}
              title="Trier par dénivelé positif"
            >
              D+ <span aria-hidden="true">{sortArrow('gain')}</span>
            </button>
          </th>
          <th class="num" aria-sort={ariaSort('upcoming')}>
            <button
              type="button"
              class="sort"
              onclick={() => cycleSort('upcoming')}
              title="Trier par nombre de planifications à venir"
            >
              À venir <span aria-hidden="true">{sortArrow('upcoming')}</span>
            </button>
          </th>
          <th aria-sort={ariaSort('slots')}>
            <button
              type="button"
              class="sort"
              onclick={() => cycleSort('slots')}
              title="Trier par créneau"
            >
              Convient pour <span aria-hidden="true">{sortArrow('slots')}</span>
            </button>
          </th>
          <th aria-sort={ariaSort('createdAt')}>
            <button
              type="button"
              class="sort"
              onclick={() => cycleSort('createdAt')}
              title="Trier par date d'ajout"
            >
              Ajouté le <span aria-hidden="true">{sortArrow('createdAt')}</span>
            </button>
          </th>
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
            <td class="num">
              <span class:none-yet={upcomingOf(p.id) === 0}>{upcomingOf(p.id)}</span>
            </td>
            <td>
              {#each p.slots as c (c)}<SlotTag slot={c} />{:else}<span class="tag dashed">
                  Hors catégorie
                </span>{/each}
            </td>
            <td>{formatDate(p.createdAt)}</td>
            <td class="num edit">
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string, see routeHref -->
              <a href={routeHref(p.id)} aria-label="Modifier {p.name}"> Modifier </a>
            </td>
          </tr>
        {:else}
          <tr><td colspan="8" class="muted none">Aucun parcours ne correspond aux filtres.</td></tr>
        {/each}
      </tbody>
    </table>
  </section>
{/if}

{#snippet groupsBlock()}
  <div class="groups">
    <fieldset>
      <legend>Pratique</legend>
      {#each ENABLED_DISCIPLINES as d (d)}
        <label class="chip">
          <input
            type="checkbox"
            value={d}
            checked={disciplines.includes(d)}
            onchange={() => update({ disciplines: toggle(disciplines, d) })}
          />
          <span>{DISCIPLINE_LABELS[d]}</span>
        </label>
      {/each}
    </fieldset>
    <fieldset>
      <legend>Relief</legend>
      {#each RELIEFS as r (r)}
        <label class="chip">
          <input
            type="checkbox"
            value={r}
            checked={reliefs.includes(r)}
            onchange={() => update({ reliefs: toggle(reliefs, r) })}
          />
          <span>{RELIEF_LABELS[r]}</span>
        </label>
      {/each}
    </fieldset>
    <fieldset>
      <legend>Convient pour</legend>
      {#each SLOTS as s (s)}
        <label class="chip slot slot-{s}">
          <input
            type="checkbox"
            value={s}
            checked={slots.includes(s)}
            onchange={() => update({ slots: toggle(slots, s) })}
          />
          <span>{SLOT_LABELS[s]}</span>
        </label>
      {/each}
    </fieldset>
  </div>
{/snippet}

{#if adminMobile.current}
  <BottomSheet open={sheetOpen} title="Filtres" onclose={() => (sheetOpen = false)}>
    <div class="sheet-groups">
      {@render groupsBlock()}
      <div class="wind">
        <label for="wind">Vent venant de</label>
        <select
          id="wind"
          value={wind ?? ''}
          onchange={(e) =>
            update({ wind: (e.currentTarget.value || undefined) as Direction | undefined })}
        >
          <option value="">Aucune direction</option>
          {#each DIRECTIONS as d (d)}<option value={d}>{DIRECTION_LABELS[d]}</option>{/each}
        </select>
        <p class="help">
          Avec le tri « Face au vent », les parcours qui partent face au vent et rentrent vent dans
          le dos passent en premier.
        </p>
      </div>
    </div>
    {#snippet footer()}
      <button type="button" class="btn ghost" onclick={reset} disabled={!filtered}>
        Réinitialiser
      </button>
      <button type="button" class="btn grow" onclick={() => (sheetOpen = false)}>
        Voir {shown.length} parcours
      </button>
    {/snippet}
  </BottomSheet>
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
  .btn.ghost {
    background: #fff;
    color: var(--bleu-profond);
    border: 1px solid var(--bleu-clair);
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .filters {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 14px;
  }
  .groups {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  legend {
    float: left;
    padding: 0 8px 0 0;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
  }
  .chip {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 20px;
    border: 1.5px solid var(--bleu-clair);
    background: #fff;
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    box-sizing: border-box;
  }
  .chip input {
    position: absolute;
    inset: 0;
    opacity: 0;
    margin: 0;
    width: 100%;
    max-width: none;
    height: 100%;
    cursor: pointer;
  }
  .chip:has(input:focus-visible) {
    outline: 3px solid var(--bleu-clair);
    outline-offset: 2px;
  }
  /* Selected: plain chips fill deep blue; slot chips take their own colour code. */
  .chip:has(input:checked)::before {
    content: '✓';
    margin-right: 6px;
  }
  .chip:not(.slot):has(input:checked) {
    background: var(--bleu-profond);
    border-color: var(--bleu-profond);
    color: #fff;
  }
  /* Unselected slot chips keep a swatch of their colour so the code is learnable. */
  .chip.slot {
    border-color: var(--slot-border);
  }
  .chip.slot::after {
    content: '';
    order: -1;
    width: 12px;
    height: 12px;
    margin-right: 8px;
    border-radius: 50%;
    background: var(--slot-bg);
    border: 1.5px var(--slot-line, solid) var(--slot-border);
  }
  .chip.slot:has(input:checked) {
    background: var(--slot-bg);
    color: var(--slot-fg);
    box-shadow: 0 0 0 2px var(--bleu-profond);
  }
  .chip.slot:has(input:checked)::after {
    display: none;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 24px;
  }
  .reset {
    border: 0;
    background: none;
    padding: 8px 0;
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    text-decoration: underline;
    color: inherit;
    cursor: pointer;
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
    width: 27%;
  }
  col.discipline-col {
    width: 11%;
  }
  col.distance-col {
    width: 10%;
  }
  col.gain-col {
    width: 8%;
  }
  col.upcoming-col {
    width: 9%;
  }
  col.slots-col {
    width: 17%;
  }
  col.actions-col {
    width: 7%;
  }
  col.date-col {
    width: 11%;
  }
  /* Sortable header: a real button, same look as the other headers */
  .sort {
    border: 0;
    background: none;
    padding: 0;
    min-height: 44px;
    color: inherit;
    font: inherit;
    text-transform: inherit;
    letter-spacing: inherit;
    cursor: pointer;
  }
  .sort:hover {
    text-decoration: underline;
  }
  .none-yet {
    opacity: 0.55;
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
  .tag.dashed {
    display: inline-block;
    margin: 0 4px 2px 0;
    font-size: 12px;
    font-weight: 700;
    border-radius: 10px;
    background: #fff;
    border: 1.5px dashed var(--bleu-profond);
    padding: 1.5px 6.5px;
  }
  .cards,
  .fab,
  .sort-mobile {
    display: none;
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

  /* Mobile: cards instead of the table, chip rows that scroll sideways, floating "new" button */
  @media (max-width: 800px) {
    h1 {
      font-size: 26px;
    }
    header {
      flex-direction: column;
      align-items: stretch;
      gap: 12px;
    }
    .new-desktop {
      display: none;
    }
    .header-actions .btn {
      flex: 1;
      justify-content: center;
    }
    .groups {
      flex-direction: column;
      gap: 8px;
    }
    fieldset {
      flex-wrap: wrap;
      gap: 8px;
    }
    legend {
      float: none;
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .chip {
      min-height: 40px;
      padding-inline: 12px;
      white-space: nowrap;
    }
    .filters-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 16px;
      border-radius: 22px;
      border: 1px solid var(--bleu-profond);
      background: var(--bleu-profond);
      color: #fff;
      font: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
    }
    /* In the sheet the group names are shown (they are hidden in the inline layout) */
    .sheet-groups legend {
      position: static;
      float: none;
      width: auto;
      height: auto;
      overflow: visible;
      clip-path: none;
      display: block;
      margin-bottom: 8px;
    }
    .sheet-groups .groups {
      gap: 18px;
    }
    .grow {
      flex: 1;
      justify-content: center;
    }
    .wind {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 18px;
    }
    .wind label {
      font-weight: 700;
      font-size: 14px;
    }
    .wind select,
    .sort-mobile select {
      height: 44px;
      box-sizing: border-box;
      border-radius: 22px;
      border: 1.5px solid var(--bleu-clair);
      background: #fff;
      color: var(--bleu-profond);
      padding: 0 16px;
      font: inherit;
      font-size: 14px;
    }
    .help {
      margin: 0;
      font-size: 13px;
      line-height: 1.3;
    }
    .sort-mobile {
      display: inline-flex;
      margin-left: auto;
    }
    .table-card {
      display: none;
    }
    .cards {
      display: flex;
      flex-direction: column;
      gap: 8px;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .card-link {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px;
      border-radius: 14px;
      background: #fff;
      color: inherit;
      text-decoration: none;
    }
    .cards .thumb {
      width: 64px;
      height: 52px;
      border-radius: 10px;
      align-self: flex-start;
    }
    .card-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 13px;
    }
    .card-body strong {
      font-size: 15px;
      overflow-wrap: anywhere;
    }
    .card-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .card-next {
      font-size: 12px;
    }
    .cards .none {
      padding: 24px;
      text-align: center;
      background: #fff;
      border-radius: 14px;
    }
    .fab {
      position: fixed;
      right: 16px;
      bottom: calc(84px + env(safe-area-inset-bottom, 0px));
      z-index: 10;
      height: 52px;
      padding: 0 18px;
      border-radius: 26px;
      background: var(--bleu-profond);
      color: #fff;
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      font-size: 15px;
      text-decoration: none;
      box-shadow: 0 6px 16px rgb(4 7 60 / 0.3);
    }
  }
</style>
