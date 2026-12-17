<script lang="ts">
  import Loader from '../../../lib/Loader.svelte';
  import type {
    AutofillPreview,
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
    DISCIPLINE_LABELS,
    GROUP_RIDE_DAY_LABELS,
    GROUP_RIDE_SLOTS,
    SLOT_GROUP_RIDE_DAY,
    SLOT_LABELS,
    SLOT_LENGTH_LABELS,
    lastPlannableDate,
  } from '@accmaps/shared';
  import {
    autofillGroupRides,
    getAutofillPreview,
    clearGroupRideSlot,
    clearGroupRides,
    getRouteUsage,
    listGroupRides,
    listRoutes,
    setGroupRideRoute,
  } from '../../../lib/api.js';
  import { ENABLED_DISCIPLINES } from '../../../lib/disciplines.js';
  import { formatKm, formatMeters } from '../../../lib/format.js';
  import Toast from '../../../lib/Toast.svelte';
  import ConfirmDialog from '../../../lib/ConfirmDialog.svelte';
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

  const WEEKS = 4;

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
  let confirmAutofill = $state(false);
  // "Compléter jusqu'au": always editable, starts at the end of the displayed period and can be moved to extend (or shorten) the filled period
  let endDate = $state('');
  let preview = $state<AutofillPreview | null>(null);
  let previewError = $state<string | null>(null);
  let confirmClear = $state(false);
  // "Vider jusqu'au": always editable, starts at the end of the displayed period
  let clearEnd = $state('');
  // the red "Vider la période" button stays disabled until this box is ticked
  let clearSure = $state(false);
  let clearCount = $state<number | null>(null);
  let clearCountError = $state<string | null>(null);
  let autofillResult = $state<string | null>(null);
  // green check when the action did what was asked, orange warning when nothing (or not all) was done
  let resultOk = $state(false);
  let selected = $state<{ date: IsoDate; day: GroupRideDay } | null>(null);

  const weeks = $derived(
    Array.from({ length: WEEKS }, (_, i) => {
      const monday = addDays(start, i * 7);
      return {
        monday,
        cells: [
          { day: 'mon' as const, date: monday },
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
  /** Planning stops at the end of the week 12 months from now. */
  const limitDate = $derived(lastPlannableDate(todayDate));
  /** Latest date the "jusqu'au" fields accept: the API cap on a period, and the planning horizon. */
  const maxEnd = $derived.by(() => {
    const cap = addDays(from, MAX_FILL_DAYS);
    return cap < limitDate ? cap : limitDate;
  });
  /** Last day of the automatic fill: the end of the displayed period unless a date was chosen. */
  const autofillTo = $derived(endDate || to);
  const MAX_FILL_DAYS = 399; // the API refuses longer periods
  function endDateError(date: string): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Choisissez une date de fin.';
    if (date < todayDate) return 'La date de fin est déjà passée.';
    if (date < from) return 'La date de fin précède le début de la période affichée.';
    if (date > limitDate)
      return `La planification est limitée à 12 mois : dernière date planifiable le ${formatLongDate(limitDate)}.`;
    if (date > addDays(from, MAX_FILL_DAYS)) return 'La période est limitée à environ 13 mois.';
    return null;
  }
  const autofillRangeError = $derived(endDateError(endDate));
  /** Last day of the emptying: the end of the displayed period unless a date was chosen. */
  const clearTo = $derived(clearEnd || to);
  const clearRangeError = $derived(endDateError(clearEnd));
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

  // What the fill would work with, refreshed whenever the dialog opens or the end date changes
  $effect(() => {
    if (!confirmAutofill || autofillRangeError) {
      preview = null;
      return;
    }
    const d = discipline;
    const f = from;
    const t = autofillTo;
    previewError = null;
    getAutofillPreview(d, f, t).then(
      (p) => {
        if (d === discipline && f === from && t === autofillTo) preview = p;
      },
      (e: unknown) => (previewError = message(e)),
    );
  });

  async function autofill() {
    autofillResult = null;
    const d = discipline;
    let filled = 0;
    let unfilled = 0;
    const ok = await run(async () => {
      ({ filled, unfilled } = await autofillGroupRides(d, from, autofillTo));
    });
    confirmAutofill = false;
    if (!ok) return;
    const slotsLabel = (n: number) => `${n} créneau${n > 1 ? 'x' : ''}`;
    resultOk = filled > 0 && unfilled === 0;
    autofillResult =
      filled === 0
        ? 'Aucun créneau rempli : rien à compléter, ou aucun parcours adapté.'
        : `${slotsLabel(filled)} complété${filled > 1 ? 's' : ''}` +
          (unfilled > 0
            ? `, ${slotsLabel(unfilled)} laissé${unfilled > 1 ? 's' : ''} vide${unfilled > 1 ? 's' : ''} (aucun parcours adapté).`
            : '.');
  }

  // Slots that "Vider" would empty (from today on, past group rides are kept), counted again
  // whenever the dialog opens or the end date changes: the period may go beyond the displayed window
  $effect(() => {
    if (!confirmClear || clearRangeError) {
      clearCount = null;
      return;
    }
    const d = discipline;
    const f = from;
    const t = clearTo;
    clearCountError = null;
    listGroupRides(d, f < todayDate ? todayDate : f, t).then(
      (l) => {
        if (d === discipline && f === from && t === clearTo) {
          clearCount = l.reduce((n, o) => n + o.routes.length, 0);
        }
      },
      (e: unknown) => (clearCountError = message(e)),
    );
  });

  async function clearPeriod() {
    autofillResult = null;
    let removed = 0;
    const ok = await run(async () => {
      ({ removed } = await clearGroupRides(discipline, from, clearTo));
    });
    confirmClear = false;
    if (ok) {
      resultOk = removed > 0;
      autofillResult =
        removed === 0
          ? 'Rien à vider.'
          : `${removed} parcours retiré${removed > 1 ? 's' : ''} de la planification.`;
    }
  }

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
</script>

<svelte:head><title>Planification · ACC Maps admin</title></svelte:head>

<header class="head">
  <div>
    <h1>Planification</h1>
    <span class="kicker">{formatPeriod(from, to)}</span>
  </div>
  <!-- A single enabled discipline leaves nothing to choose: no tab -->
  {#if ENABLED_DISCIPLINES.length > 1}
    <div class="tabs" role="group" aria-label="Pratique">
      {#each ENABLED_DISCIPLINES as d (d)}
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
  {/if}
</header>

<div class="pager" role="group" aria-label="Période affichée">
  <button type="button" class="btn ghost" onclick={() => (start = addDays(start, -WEEKS * 7))}>
    ← Avant
  </button>
  <button type="button" class="btn ghost" onclick={() => (start = mondayOf(today()))}>
    Aujourd'hui
  </button>
  <button
    type="button"
    class="btn ghost"
    disabled={to >= limitDate}
    onclick={() => (start = addDays(start, WEEKS * 7))}
  >
    Après →
  </button>
  <button
    type="button"
    class="btn"
    disabled={busy || !loaded || to < todayDate}
    onclick={() => {
      autofillResult = null;
      actionError = null;
      endDate = to;
      confirmAutofill = true;
    }}
  >
    Compléter automatiquement
  </button>
  <button
    type="button"
    class="btn danger"
    onclick={() => {
      autofillResult = null;
      actionError = null;
      clearEnd = to;
      clearSure = false;
      confirmClear = true;
    }}
  >
    Vider la période
  </button>
</div>

<!-- Floating at the top, so that showing or hiding a message never moves the calendar -->
{#if autofillResult}
  {#key autofillResult}
    <Toast kind={resultOk ? 'ok' : 'warn'} onclose={() => (autofillResult = null)}>
      {autofillResult}
    </Toast>
  {/key}
{:else if actionError && !selected}
  {#key actionError}
    <Toast kind="warn" onclose={() => (actionError = null)}>{actionError}</Toast>
  {/key}
{/if}

<ConfirmDialog
  bind:open={confirmClear}
  title="Vider la planification ?"
  confirmLabel="Vider la période"
  confirmDisabled={clearRangeError !== null || !clearCount || !clearSure}
  danger
  {busy}
  onconfirm={clearPeriod}
>
  <p>
    Les parcours programmés sur la période <strong>{formatPeriod(from, clearTo)}</strong>
    ({DISCIPLINE_LABELS[discipline]}) vont être retirés de la planification.
  </p>
  <div class="until">
    <label class="until-check" for="clear-end">Vider jusqu'au</label>
    <input
      id="clear-end"
      type="date"
      class="until-date"
      bind:value={clearEnd}
      min={todayDate}
      max={maxEnd}
    />
  </div>
  {#if clearRangeError}<p class="error" role="alert">{clearRangeError}</p>{/if}
  {#if clearCountError}
    <p class="error" role="alert">{clearCountError}</p>
  {:else if clearCount === 0}
    <p class="info">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#04073c" />
        <path d="M12 11v6" stroke="#fff" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="12" cy="7.5" r="1.3" fill="#fff" />
      </svg>
      Aucun parcours planifié sur la période sélectionnée.
    </p>
  {:else if clearCount !== null}
    <p class="warning">
      {clearCount} parcours seront retirés. Cette action est définitive : il faudra les reprogrammer à
      la main ou avec « Compléter automatiquement ».
    </p>
  {:else if !clearRangeError}
    <p class="muted" aria-live="polite">Calcul du nombre de parcours…</p>
  {/if}
  <p>Les sorties passées ne sont pas modifiées.</p>
  {#if clearCount}
    <label class="sure">
      <input type="checkbox" bind:checked={clearSure} />
      Je suis sûr de vouloir vider toute la période sélectionnée
    </label>
  {/if}
</ConfirmDialog>

<ConfirmDialog
  bind:open={confirmAutofill}
  title="Compléter automatiquement ?"
  confirmLabel="Compléter"
  confirmDisabled={autofillRangeError !== null}
  {busy}
  onconfirm={autofill}
>
  <p>
    Les créneaux vides de la période {formatPeriod(from, autofillTo)} ({DISCIPLINE_LABELS[
      discipline
    ]}) seront remplis avec les parcours adaptés à chaque créneau : d'abord ceux jamais programmés,
    puis ceux programmés le plus anciennement.
  </p>
  <div class="until">
    <label class="until-check" for="autofill-end">Compléter jusqu'au</label>
    <input
      id="autofill-end"
      type="date"
      class="until-date"
      bind:value={endDate}
      min={todayDate}
      max={maxEnd}
    />
  </div>
  {#if autofillRangeError}<p class="error" role="alert">{autofillRangeError}</p>{/if}

  {#if previewError}
    <p class="error" role="alert">{previewError}</p>
  {:else if preview}
    {@const rows = preview.slots.filter((r) => r.empty > 0)}
    {@const repeats = rows.some((r) => r.empty > r.routes)}
    {#if rows.length === 0}
      <p>Aucun créneau vide à remplir sur cette période.</p>
    {:else}
      <table class="preview">
        <caption>Parcours disponibles par type de créneau</caption>
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col" class="n">Parcours</th>
            <th scope="col" class="n">À remplir</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.slot)}
            <tr class:repeat={r.empty > r.routes}>
              <th scope="row"><span class="tag slot slot-{r.slot}">{SLOT_LABELS[r.slot]}</span></th>
              <td class="n">{r.routes}</td>
              <td class="n">{r.empty}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if repeats}
        <p class="muted">
          Contour pointillé : plus de créneaux à remplir que de parcours, certains reviendront.
        </p>
      {/if}
    {/if}
  {:else if !autofillRangeError}
    <p class="muted" aria-live="polite">Calcul des parcours disponibles…</p>
  {/if}
  <p>Les parcours déjà choisis et les dates passées ne sont pas modifiés.</p>
</ConfirmDialog>

{#if loadError}
  <p class="notice" role="alert">{loadError}</p>
{:else if !loaded}
  <Loader label="Chargement de la planification" fill={false} />
{:else}
  <section class="calendar" aria-label="Calendrier">
    <div class="cols" aria-hidden="true">
      <span>Semaine</span><span>Lundi</span><span>Mercredi</span><span>Samedi</span><span>
        Dimanche
      </span>
    </div>
    {#each weeks as w (w.monday)}
      <div class="week">
        <div class="label">
          <strong>Semaine {isoWeek(w.monday)}</strong>
        </div>
        {#each w.cells as cell (cell.day)}
          {@const groupRide = byDate.get(cell.date)}
          {@const bySlot = new Map(groupRide?.routes.map((r) => [r.slot, r.route]))}
          <button
            type="button"
            class="cell"
            class:current={selected?.date === cell.date}
            class:past={cell.date < todayDate || cell.date > limitDate}
            disabled={cell.date > limitDate}
            aria-label={`Ouvrir ${formatLongDate(cell.date)}`}
            onclick={() => open(cell.date, cell.day)}
          >
            <span class="day">
              {GROUP_RIDE_DAY_LABELS[cell.day]}
              <span class="date">{formatShortDate(cell.date)}</span>
            </span>
            <!-- Always two rows of the same height, filled or not: the layout never shifts -->
            {#each GROUP_RIDE_SLOTS[cell.day] as slot (slot)}
              {@const route = bySlot.get(slot)}
              {#if route}
                <span class="item">
                  <span class="tag slot slot-{slot}">{SLOT_LENGTH_LABELS[slot]}</span>
                  <span class="text">
                    <strong>{route.name}</strong>
                    <span>{formatKm(route.distanceM)} · {formatMeters(route.elevationGainM)}</span>
                  </span>
                </span>
              {:else if cell.date >= todayDate && cell.date <= limitDate}
                <span class="item add">
                  <span class="tag slot slot-{slot}">{SLOT_LENGTH_LABELS[slot]}</span>
                  <span class="text"><strong>+ Ajouter un parcours</strong></span>
                </span>
              {:else}
                <span class="item none">
                  <span class="tag slot slot-{slot}">{SLOT_LENGTH_LABELS[slot]}</span>
                  <span class="text">Aucun parcours</span>
                </span>
              {/if}
            {/each}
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
    margin-bottom: 16px;
  }
  .kicker {
    display: block;
    margin-top: 6px;
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  h1 {
    margin: 0;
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
    margin-bottom: 22px;
  }
  .notice {
    margin: 0 0 16px;
    padding: 12px 16px;
    border-radius: 16px;
    background: #fff;
    border: 2px dashed var(--bleu-profond);
    font-weight: 700;
  }
  .until {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin: 12px 0;
  }
  .until-check {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-weight: 700;
    cursor: pointer;
  }
  .sure {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    margin-top: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .sure input {
    flex-shrink: 0;
    width: 20px;
    height: 20px;
    accent-color: var(--bleu-profond);
  }
  .info {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0;
    padding: 12px 16px;
    border-radius: 12px;
    border: 2px solid var(--bleu-clair);
    background: var(--voile);
    font-weight: 700;
  }
  .info svg {
    flex-shrink: 0;
  }
  .warning {
    margin: 0;
    padding: 12px 16px;
    border-radius: 12px;
    border: 2px solid #c04f0a;
    background: #fdf0e6;
    color: #7a3106;
    font-weight: 700;
  }
  .until-date {
    min-height: 44px;
    padding: 0 14px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    font: inherit;
    color: inherit;
    background: #fff;
  }
  .until-date:disabled {
    opacity: 0.5;
  }
  .preview {
    width: 100%;
    margin: 12px 0;
    border-collapse: collapse;
    font-size: 13px;
  }
  .preview caption {
    text-align: left;
    font-weight: 700;
    padding-bottom: 6px;
  }
  .preview th,
  .preview td {
    padding: 6px 4px;
    text-align: left;
    border-top: 1px solid var(--voile);
    font-weight: 400;
  }
  .preview thead th {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    border-top: 0;
  }
  .preview .n {
    text-align: right;
  }
  /* A route that will come back often (or a slot with no route at all): bold, dashed outline */
  .preview tr.repeat td {
    font-weight: 700;
  }
  .preview tr.repeat td:last-child {
    border: 1.5px dashed var(--bleu-profond);
    border-radius: 8px;
  }
  .calendar {
    background: #fff;
    border-radius: 16px;
    padding: 6px 0 12px;
  }
  .cols,
  .week {
    display: grid;
    grid-template-columns: 130px repeat(4, minmax(0, 1fr));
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
    height: 52px;
    box-sizing: border-box;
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
  .item.add {
    background: none;
    border: 1.5px dashed var(--bleu-clair);
  }
  .item.none {
    background: none;
    opacity: 0.55;
  }
  /* Mobile: one card per week, the two rides stacked, each labelled with its day */
  @media (max-width: 800px) {
    .until {
      flex-wrap: nowrap;
    }
    .until-check {
      flex-shrink: 0;
    }
    .until-date {
      flex: 1;
      min-width: 0;
      width: auto;
      box-sizing: border-box;
    }
    .head {
      flex-direction: column;
      align-items: stretch;
      gap: 12px;
    }
    h1 {
      font-size: 26px;
    }
    .kicker {
      font-size: 12px;
    }
    .tabs {
      justify-content: stretch;
    }
    .tab {
      flex: 1;
      padding: 0 8px;
    }
    /* Avant / Aujourd'hui / Après on one row, the two bulk actions below */
    .pager {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      margin-bottom: 16px;
    }
    .pager .btn {
      justify-content: center;
      padding: 0 8px;
      font-size: 13px;
    }
    .pager .btn:nth-child(n + 4) {
      grid-column: span 3;
    }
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
      padding: 0 8px 0 0;
    }
    .item.add {
      padding: 0 8px;
    }
    .date {
      text-transform: none;
      letter-spacing: 0;
      font-weight: 400;
    }
  }
</style>
