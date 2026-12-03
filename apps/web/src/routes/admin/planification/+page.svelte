<script lang="ts">
  import type {
    Discipline,
    IsoDate,
    GroupRide,
    GroupRideDay,
    RouteSummary,
    Slot,
  } from '@accmaps/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import {
    DISCIPLINES,
    DISCIPLINE_LABELS,
    GROUP_RIDE_DAY_LABELS,
    GROUP_RIDE_SLOTS,
    SLOT_GROUP_RIDE_DAY,
  } from '@accmaps/shared';
  import {
    clearGroupRideSlot,
    getRouteUsage,
    listGroupRides,
    listRoutes,
    setGroupRideRoute,
  } from '../../../lib/api.js';
  import { formatKm, formatMeters } from '../../../lib/format.js';
  import GroupRidePanel from '../../../lib/GroupRidePanel.svelte';
  import {
    addDays,
    formatLongDate,
    formatShortDate,
    formatPeriod,
    isoWeek,
    mondayOf,
    parsePlanningContext,
    today,
  } from '../../../lib/planning.js';

  const WEEKS = 6;
  const LENGTH_LABELS = { short: 'Courte', long: 'Longue' } as const;

  // One calendar per discipline (road, gravel, mtb)
  let discipline = $state<Discipline>('road');
  let start = $state(mondayOf(today()));
  let groupRides = $state<GroupRide[]>([]);
  let routes = $state<RouteSummary[]>([]);
  let lastUse = $state(new Map<number, IsoDate>());
  let loaded = $state(false);
  let loadError = $state<string | null>(null);
  let actionError = $state<string | null>(null);
  let busy = $state(false);
  let selected = $state<{ date: IsoDate; day: GroupRideDay } | null>(null);

  const weeks = $derived(
    Array.from({ length: WEEKS }, (_, i) => {
      const monday = addDays(start, i * 7);
      return {
        monday,
        cells: [
          { day: 'wed' as const, date: addDays(monday, 2) },
          { day: 'sat' as const, date: addDays(monday, 5) },
          { day: 'sun' as const, date: addDays(monday, 6) },
        ],
      };
    }),
  );
  const from = $derived(start);
  const to = $derived(addDays(start, WEEKS * 7 - 1));
  const todayDate = $derived(today());
  const byDate = $derived(new Map(groupRides.map((o) => [o.date, o])));

  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  async function loadGroupRides() {
    groupRides = await listGroupRides(discipline, from, to);
  }
  async function loadUsage() {
    lastUse = new Map((await getRouteUsage()).map((u) => [u.routeId, u.lastDate]));
  }

  // (Re)load the window whenever it moves
  $effect(() => {
    const d = discipline;
    const f = from;
    const t = to;
    listGroupRides(d, f, t).then(
      (o) => {
        // ignore a late answer for a window or calendar the user has already left
        if (d === discipline && f === from) groupRides = o;
        loaded = true;
        loadError = null;
      },
      (e: unknown) => (loadError = message(e)),
    );
  });
  $effect(() => {
    Promise.all([listRoutes(), getRouteUsage()]).then(
      ([r, u]) => {
        routes = r;
        lastUse = new Map(u.map((x) => [x.routeId, x.lastDate]));
      },
      (e: unknown) => (loadError = message(e)),
    );
  });

  async function run(action: () => Promise<unknown>) {
    busy = true;
    actionError = null;
    try {
      await action();
      await Promise.all([loadGroupRides(), loadUsage()]);
      return true;
    } catch (e) {
      actionError = message(e);
      return false;
    } finally {
      busy = false;
    }
  }

  const assign = (date: IsoDate, slot: Slot, routeId: number) =>
    run(() => setGroupRideRoute(discipline, date, slot, routeId));
  const clear = (date: IsoDate, slot: Slot) =>
    run(() => clearGroupRideSlot(discipline, date, slot));

  // Back from "create a route" (see GroupRidePanel): reopen that day and put the new route in its slot
  let resumed = false;
  $effect(() => {
    if (resumed) return;
    resumed = true;
    const ctx = parsePlanningContext(page.url.searchParams);
    if (!ctx) return;
    discipline = ctx.discipline;
    start = mondayOf(ctx.date);
    selected = { date: ctx.date, day: SLOT_GROUP_RIDE_DAY[ctx.slot] };
    void (async () => {
      // Drop the query string first so that a reload does not replay it
      await goto(resolve('/admin/planification'), { replaceState: true });
      if (ctx.routeId !== undefined) await assign(ctx.date, ctx.slot, ctx.routeId);
    })();
  });

  function open(date: IsoDate, day: GroupRideDay) {
    actionError = null;
    selected = { date, day };
  }

  const slotLength = (slot: Slot) => (slot.endsWith('_short') ? 'short' : 'long');
</script>

<svelte:head><title>Planification · Espace admin ACC</title></svelte:head>

<header class="head">
  <div>
    <span class="kicker">
      {formatPeriod(from, to)} · sorties du mercredi, du samedi et du dimanche
    </span>
    <h1>Planification</h1>
  </div>
  <div class="tabs" role="group" aria-label="Pratique">
    {#each DISCIPLINES as d (d)}
      <button
        type="button"
        class="tab"
        class:on={discipline === d}
        aria-pressed={discipline === d}
        onclick={() => {
          discipline = d;
          selected = null;
        }}
      >
        {DISCIPLINE_LABELS[d]}
      </button>
    {/each}
  </div>
  <div class="pager" role="group" aria-label="Période affichée">
    <button type="button" class="btn ghost" onclick={() => (start = addDays(start, -WEEKS * 7))}>
      ← Avant
    </button>
    <button type="button" class="btn ghost" onclick={() => (start = mondayOf(today()))}>
      Aujourd'hui
    </button>
    <button type="button" class="btn ghost" onclick={() => (start = addDays(start, WEEKS * 7))}>
      Après →
    </button>
  </div>
</header>

{#if loadError}
  <p class="notice" role="alert">{loadError}</p>
{:else if !loaded}
  <p>Chargement…</p>
{:else}
  <section class="calendar" aria-label="Calendrier">
    <div class="cols" aria-hidden="true">
      <span>Semaine</span><span>Mercredi</span><span>Samedi</span><span>Dimanche</span>
    </div>
    {#each weeks as w (w.monday)}
      <div class="week">
        <div class="label">
          <strong>Semaine {isoWeek(w.monday)}</strong>
        </div>
        {#each w.cells as cell (cell.day)}
          {@const groupRide = byDate.get(cell.date)}
          {@const used = new Set(groupRide?.routes.map((r) => r.slot))}
          <button
            type="button"
            class="cell"
            class:current={selected?.date === cell.date}
            class:past={cell.date < todayDate}
            aria-label={`Ouvrir ${formatLongDate(cell.date)}`}
            onclick={() => open(cell.date, cell.day)}
          >
            <span class="day">
              {GROUP_RIDE_DAY_LABELS[cell.day]}
              <span class="date">{formatShortDate(cell.date)}</span>
            </span>
            {#each groupRide?.routes ?? [] as { slot, route } (slot)}
              <span class="item">
                <span class="tag slot slot-{slot}">{LENGTH_LABELS[slotLength(slot)]}</span>
                <span class="text">
                  <strong>{route.name}</strong>
                  <span>{formatKm(route.distanceM)} · {formatMeters(route.elevationGainM)}</span>
                </span>
              </span>
            {/each}
            {#if used.size < GROUP_RIDE_SLOTS[cell.day].length && cell.date >= todayDate}
              <span class="add">+ Ajouter un parcours</span>
            {/if}
          </button>
        {/each}
      </div>
    {/each}
  </section>
{/if}

{#if selected}
  <GroupRidePanel
    date={selected.date}
    {discipline}
    day={selected.day}
    groupRide={byDate.get(selected.date)}
    {routes}
    {lastUse}
    {busy}
    error={actionError}
    onclose={() => (selected = null)}
    onassign={async (slot, routeId) => !!selected && (await assign(selected.date, slot, routeId))}
    onclear={(slot) => selected && clear(selected.date, slot)}
  />
{/if}

<style>
  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    margin-bottom: 22px;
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
  .tabs {
    display: flex;
    gap: 4px;
    padding: 4px;
    border-radius: 24px;
    background: #fff;
  }
  .tab {
    min-height: 44px;
    padding: 0 20px;
    border-radius: 20px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 700;
    font-size: 14px;
    cursor: pointer;
  }
  .tab.on {
    background: var(--bleu-profond);
    color: #fff;
  }
  .pager {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .notice {
    padding: 12px 16px;
    border-radius: 16px;
    background: #fff;
    border: 2px dashed var(--bleu-profond);
    font-weight: 700;
  }
  .calendar {
    background: #fff;
    border-radius: 16px;
    padding: 6px 0 12px;
  }
  .cols,
  .week {
    display: grid;
    grid-template-columns: 160px repeat(3, minmax(0, 1fr));
    align-items: stretch;
  }
  .cols span {
    padding: 12px 16px;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
  }
  .week {
    border-top: 1px solid var(--voile);
  }
  .label {
    padding: 12px 16px;
    font-size: 14px;
  }
  .cell {
    margin: 8px 6px;
    min-height: 64px;
    padding: 6px;
    border-radius: 12px;
    border: 1px solid transparent;
    background: #fff;
    color: inherit;
    font: inherit;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 6px;
    cursor: pointer;
  }
  .cell:hover,
  .cell.current {
    border-color: var(--bleu-profond);
  }
  .day {
    display: block;
    font-weight: 700;
    font-size: 11px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  .date {
    text-transform: none;
    letter-spacing: 0;
    font-weight: 400;
    font-size: 12px;
  }
  .cell.past {
    opacity: 0.6;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px;
    border-radius: 10px;
    background: var(--voile);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    font-size: 12px;
    min-width: 0;
  }
  .text strong {
    font-size: 13px;
  }
  .tag {
    font-size: 11px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 20px;
    background: var(--slot-bg);
    color: var(--slot-fg);
    border: 1.5px var(--slot-line, solid) var(--slot-border);
    flex-shrink: 0;
  }
  .add {
    padding: 10px;
    border-radius: 10px;
    border: 1.5px dashed var(--bleu-clair);
    font-size: 13px;
    font-weight: 700;
    text-align: center;
  }
  /* Mobile: one card per week, the two rides stacked, each labelled with its day */
  @media (max-width: 800px) {
    .cols {
      display: none;
    }
    .calendar {
      background: none;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .week {
      grid-template-columns: 1fr;
      background: #fff;
      border: 0;
      border-radius: 16px;
      padding: 12px;
      gap: 10px;
    }
    .label {
      padding: 0;
    }
    .cell {
      margin: 0;
      padding: 10px;
      background: var(--voile);
      gap: 8px;
    }
    .item {
      background: none;
      padding: 0;
    }
    .date {
      text-transform: none;
      letter-spacing: 0;
      font-weight: 400;
    }
  }
</style>
