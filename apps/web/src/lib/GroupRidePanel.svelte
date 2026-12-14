<script lang="ts">
  import { resolve } from '$app/paths';
  import type {
    Discipline,
    IsoDate,
    GroupRide,
    GroupRideDay,
    RouteSummary,
    Slot,
  } from '@accmaps/shared';
  import { GROUP_RIDE_SLOTS } from '@accmaps/shared';
  import { DISCIPLINE_LABELS } from '@accmaps/shared';
  import { formatKm, formatMeters } from './format.js';
  import { formatLongDate, planningQuery, today } from './planning.js';
  import TrackPreview from './TrackPreview.svelte';

  /**
   * Side panel (desktop) / bottom sheet (mobile) of one group ride: the routes it carries, then the
   * "choose a route" list for a free slot. Built on the native <dialog>: focus is trapped,
   * Escape closes it, and focus returns to the cell that opened it.
   */
  let {
    date,
    discipline,
    day,
    groupRide,
    routes,
    lastUse,
    busy,
    error,
    onclose,
    onassign,
    onclear,
  }: {
    date: IsoDate;
    discipline: Discipline;
    day: GroupRideDay;
    groupRide: GroupRide | undefined;
    routes: RouteSummary[];
    /** route id -> last scheduled date */
    lastUse: Map<number, IsoDate>;
    busy: boolean;
    error: string | null;
    onclose: () => void;
    /** Resolves to true when the route was saved */
    onassign: (slot: Slot, routeId: number) => Promise<boolean>;
    onclear: (slot: Slot) => void;
  } = $props();

  const LENGTH_LABELS = { short: 'Court', long: 'Long' } as const;
  /** Distance range the club suggests for each slot (same thresholds as the suggested slots on a new route). */
  const SLOT_RANGE_LABELS: Record<Slot, string> = {
    wed_short: 'moins de 50 km',
    wed_long: '50–69 km',
    sat_short: '70–89 km',
    sun_short: '70–89 km',
    sat_long: '90–130 km',
    sun_long: '90–130 km',
  };
  const slotLength = (slot: Slot) => (slot.endsWith('_short') ? 'short' : 'long');

  let dialog = $state<HTMLDialogElement | null>(null);
  let picking = $state<Slot | null>(null);
  let fit = $state(true);
  let q = $state('');

  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  /** A past group ride is history: read-only. */
  const past = $derived(date < today());
  const slots = $derived(GROUP_RIDE_SLOTS[day]);
  const byslot = $derived(new Map((groupRide?.routes ?? []).map((r) => [r.slot, r.route])));

  const candidates = $derived.by(() => {
    if (!picking) return [];
    const slot = picking;
    const needle = q.trim().toLowerCase();
    return (
      routes
        .filter((r) => r.discipline === discipline)
        .filter(
          (r) =>
            (!fit || r.slots.includes(slot)) && (!needle || r.name.toLowerCase().includes(needle)),
        )
        .map((r) => ({ route: r, last: lastUse.get(r.id) }))
        // never scheduled first, then the least recently scheduled
        .sort((a, b) => (a.last ?? '').localeCompare(b.last ?? '') || a.route.id - b.route.id)
    );
  });

  /** Saves the choice, then goes back to the group ride, or closes the panel once both slots are filled. */
  async function choose(slot: Slot, routeId: number) {
    if (!(await onassign(slot, routeId))) return; // the error is shown by the page, stay on the list
    if (slots.every((s) => s === slot || byslot.has(s))) dialog?.close();
    else picking = null;
  }

  // The imported route comes back to this slot: the import returns here with the new route's id
  const newRouteHref = (slot: Slot) =>
    `${resolve('/admin/routes/import')}${planningQuery({ discipline, date, slot })}`;

  function startPicking(slot: Slot) {
    picking = slot;
    fit = true;
    q = '';
  }
</script>

<dialog
  bind:this={dialog}
  class:picking={picking !== null}
  aria-labelledby="group-ride-title"
  {onclose}
  onclick={(e) => {
    if (e.target === dialog) dialog?.close();
  }}
>
  <div class="sheet">
    <span class="grip" aria-hidden="true"></span>
    {#if picking === null}
      <header>
        <div>
          <span class="kicker">Sortie · {DISCIPLINE_LABELS[discipline]}</span>
          <h2 id="group-ride-title">{formatLongDate(date)}</h2>
        </div>
        <button type="button" class="close" aria-label="Fermer" onclick={() => dialog?.close()}>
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
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      {#if past}
        <p class="past-note">Cette sortie est passée : elle ne peut plus être modifiée.</p>
      {/if}
      {#if error}<p class="error box" role="alert">{error}</p>{/if}
      <ul class="slots">
        {#each slots as slot (slot)}
          {@const route = byslot.get(slot)}
          <li>
            <span class="tag slot slot-{slot} outer">{LENGTH_LABELS[slotLength(slot)]}</span>
            {#if route}
              <div class="assigned">
                <a
                  class="detail"
                  href={resolve('/admin/routes/[id]', { id: String(route.id) })}
                  aria-label={`Voir le détail du parcours ${route.name}`}
                >
                  <div class="thumb">
                    <TrackPreview track={route.thumb} label="" marker={false} stroke={9} />
                  </div>
                  <div class="info">
                    <span class="tag slot slot-{slot} m-tag">
                      {LENGTH_LABELS[slotLength(slot)]}
                    </span>
                    <strong>{route.name}</strong>
                    <span>
                      {formatKm(route.distanceM)} · {formatMeters(route.elevationGainM)} D+
                    </span>
                  </div>
                  <svg
                    class="chevron"
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </a>
                <div class="row-actions">
                  {#if !past}
                    <button
                      type="button"
                      class="link"
                      disabled={busy}
                      onclick={() => startPicking(slot)}
                    >
                      Modifier
                    </button>
                    <button
                      type="button"
                      class="link"
                      disabled={busy}
                      onclick={() => onclear(slot)}
                    >
                      Retirer
                    </button>
                  {/if}
                </div>
                {#if !past}
                  <div class="m-actions">
                    <button type="button" disabled={busy} onclick={() => startPicking(slot)}>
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
                        <path d="M4 8h13l-3-3M20 16H7l3 3" />
                      </svg>
                      Remplacer
                    </button>
                    <button type="button" disabled={busy} onclick={() => onclear(slot)}>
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
                        <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
                      </svg>
                      Retirer
                    </button>
                  </div>
                {/if}
              </div>
            {:else if past}
              <p class="none-past">Aucun parcours.</p>
            {:else}
              <button
                type="button"
                class="btn ghost add"
                disabled={busy}
                onclick={() => startPicking(slot)}
              >
                <span class="tag slot slot-{slot} m-tag">{LENGTH_LABELS[slotLength(slot)]}</span>
                <span class="d-only">+ Ajouter un parcours</span>
                <span class="m-label">
                  Choisir un parcours {slotLength(slot) === 'short' ? 'court' : 'long'}
                </span>
                <svg
                  class="plus"
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <header>
        <div class="with-back">
          <button type="button" class="close" aria-label="Retour" onclick={() => (picking = null)}>
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <div>
            <span class="kicker">Choisir un parcours</span>
            <h2 id="group-ride-title">
              {LENGTH_LABELS[slotLength(picking)]} · {formatLongDate(date)}
            </h2>
          </div>
        </div>
        <button type="button" class="close" aria-label="Fermer" onclick={() => dialog?.close()}>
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
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div class="search">
        <label class="sr-only" for="picker-q">Rechercher un parcours</label>
        <input
          id="picker-q"
          type="search"
          placeholder="Rechercher dans la bibliothèque…"
          bind:value={q}
        />
        <div class="chips" role="group" aria-label="Filtre">
          <button
            type="button"
            class="chip"
            class:on={fit}
            aria-pressed={fit}
            onclick={() => (fit = true)}
          >
            Adaptés · {SLOT_RANGE_LABELS[picking]}
          </button>
          <button
            type="button"
            class="chip"
            class:on={!fit}
            aria-pressed={!fit}
            onclick={() => (fit = false)}
          >
            Toute la bibliothèque
          </button>
        </div>
      </div>
      {#if error}<p class="error box" role="alert">{error}</p>{/if}
      <p class="count" aria-live="polite">
        {candidates.length} parcours · les moins récemment programmés en premier
      </p>
      <ul class="candidates">
        {#each candidates as { route, last } (route.id)}
          <li>
            <div class="thumb">
              <TrackPreview track={route.thumb} label="" marker={false} stroke={9} />
            </div>
            <div class="info">
              <strong>{route.name}</strong>
              <span>
                {formatKm(route.distanceM)} · {formatMeters(route.elevationGainM)} D+ · {DISCIPLINE_LABELS[
                  route.discipline
                ]}
              </span>
              <span class="last">
                {last ? `Dernière sortie : ${formatLongDate(last)}` : 'Jamais programmé'}
              </span>
            </div>
            <button
              type="button"
              class="btn choose"
              disabled={busy}
              onclick={() => picking && choose(picking, route.id)}
            >
              Choisir
            </button>
          </li>
        {:else}
          <li class="none">
            Aucun parcours{fit ? ' adapté à ce créneau' : ''}.
            {#if fit}Essayez « Toute la bibliothèque » ou cochez ce créneau sur le parcours.{/if}
          </li>
        {/each}
      </ul>
      <footer>
        <span class="ask">Pas le bon parcours ?</span>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string, see newRouteHref -->
        <a class="btn ghost" href={newRouteHref(picking)}> + Créer un nouveau parcours </a>
      </footer>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    margin: 0;
    padding: 0;
    border: 0;
    background: #fff;
    color: var(--bleu-profond);
    box-sizing: border-box;
    overscroll-behavior: contain;
    box-shadow: 0 8px 24px rgb(4 7 60 / 0.18);
  }
  dialog::backdrop {
    background: rgb(4 7 60 / 0.35);
  }
  .grip {
    display: none;
  }
  /* Desktop: drawer on the right */
  @media (min-width: 801px) {
    dialog {
      position: fixed;
      inset: 0 0 0 auto;
      width: 460px;
      max-width: 100%;
      height: 100%;
      max-height: none;
    }
  }
  /* Mobile: bottom sheet */
  @media (max-width: 800px) {
    dialog {
      position: fixed;
      inset: auto 0 0 0;
      width: 100%;
      max-width: none;
      max-height: calc(100dvh - 48px);
      border-radius: 20px 20px 0 0;
    }
    /* Choosing a route: almost full height, the list scrolls and the footer stays in reach */
    dialog.picking {
      height: calc(100dvh - 48px);
      overflow: hidden;
    }
    .sheet {
      padding: 10px 16px calc(20px + env(safe-area-inset-bottom, 0px));
    }
    dialog.picking .sheet {
      height: 100%;
      min-height: 0;
    }
    /* Group ride sheet: one bordered card per slot (mockup D2) */
    .sheet .outer,
    .sheet .row-actions,
    .sheet .d-only {
      display: none;
    }
    .sheet .m-tag {
      display: inline-block;
      align-self: flex-start;
    }
    .sheet .chevron {
      display: block;
      flex-shrink: 0;
    }
    .sheet .slots li {
      gap: 0;
    }
    .sheet .assigned {
      flex-direction: column;
      align-items: stretch;
      gap: 0;
      padding: 0;
      background: #fff;
      border: 1px solid var(--bleu-clair);
      border-radius: 16px;
      overflow: hidden;
    }
    .sheet .assigned .detail {
      padding: 12px;
    }
    .sheet .assigned .info {
      gap: 4px;
    }
    .sheet .assigned .info strong {
      font-size: 16px;
    }
    .sheet .assigned .thumb {
      background: var(--voile);
    }
    .sheet .m-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      border-top: 1px solid var(--voile);
    }
    .sheet .m-actions button {
      height: 48px;
      border: 0;
      background: #fff;
      color: inherit;
      font: inherit;
      font-weight: 700;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
    }
    .sheet .m-actions button + button {
      border-left: 1px solid var(--voile);
    }
    .slots .add {
      min-height: 64px;
      height: auto;
      padding: 12px;
      border-radius: 16px;
      justify-content: flex-start;
      gap: 12px;
      text-align: left;
    }
    .sheet .slots .add .m-tag {
      align-self: center;
    }
    .slots .add .m-label {
      display: block;
      flex: 1;
      font-size: 15px;
    }
    .slots .add .plus {
      display: block;
      flex-shrink: 0;
    }
    .grip {
      display: block;
      width: 40px;
      height: 4px;
      border-radius: 2px;
      background: var(--bleu-clair);
      align-self: center;
      flex-shrink: 0;
    }
    h2 {
      font-size: 20px;
    }
    dialog.picking h2 {
      font-size: 18px;
    }
    dialog.picking .candidates {
      overflow-y: auto;
      min-height: 0;
    }
    footer {
      flex-direction: column;
      align-items: stretch;
      flex-shrink: 0;
    }
    footer .ask {
      display: none;
    }
    footer .btn {
      justify-content: center;
      height: 48px;
    }
  }
  .sheet {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 22px 20px 26px;
    min-height: 100%;
    box-sizing: border-box;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }
  .with-back {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .kicker {
    font-weight: 700;
    font-size: 12px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  h2 {
    margin: 2px 0 0;
    font-size: 22px;
    line-height: 1.1;
  }
  .close {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    border-radius: 22px;
    border: 0;
    background: var(--voile);
    color: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .slots {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .slots li {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .m-tag,
  .m-actions,
  .m-label,
  .chevron,
  .plus {
    display: none;
  }
  .tag {
    align-self: flex-start;
    font-size: 12px;
    font-weight: 700;
    padding: 2px 10px;
    border-radius: 10px;
    background: var(--slot-bg);
    color: var(--slot-fg);
    border: 1.5px var(--slot-line, solid) var(--slot-border);
  }
  .assigned,
  .candidates li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px;
    border-radius: 12px;
    background: var(--voile);
  }
  /* The thumbnail and the text open the route's detail page */
  .detail {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;
  }
  .detail:hover strong {
    text-decoration: underline;
  }
  .thumb {
    width: 64px;
    height: 48px;
    flex-shrink: 0;
    border-radius: 8px;
    background: #fff;
    padding: 4px;
    box-sizing: border-box;
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 13px;
  }
  .info strong {
    font-size: 14px;
  }
  .last {
    font-size: 12px;
  }
  .row-actions {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    font-size: 13px;
    font-weight: 700;
  }

  .link {
    color: inherit;
    min-height: 32px;
    display: inline-flex;
    align-items: center;
  }
  .link {
    background: none;
    border: 0;
    padding: 0;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .past-note,
  .none-past {
    margin: 0;
    font-size: 13px;
  }
  .past-note {
    padding: 10px 14px;
    border-radius: 12px;
    border: 1.5px dashed var(--bleu-profond);
    font-weight: 700;
  }
  .add {
    justify-content: center;
    border: 1.5px dashed var(--bleu-clair);
    width: 100%;
  }
  .search {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .search input {
    height: 44px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    padding: 0 16px;
    font: inherit;
    font-size: 15px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    min-height: 40px;
    padding: 0 14px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    background: #fff;
    color: inherit;
    font: inherit;
    font-weight: 700;
    font-size: 13px;
    cursor: pointer;
  }
  .chip.on {
    background: var(--bleu-profond);
    color: #fff;
    border-color: var(--bleu-profond);
  }
  .count {
    margin: 0;
    font-size: 13px;
  }
  .candidates {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
  }
  .choose {
    height: 44px;
    flex-shrink: 0;
  }
  .none {
    display: block;
    font-size: 14px;
    background: none !important;
    border: 1.5px dashed var(--bleu-clair);
  }
  footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    padding-top: 14px;
    border-top: 1px solid var(--voile);
    font-size: 13px;
  }
</style>
