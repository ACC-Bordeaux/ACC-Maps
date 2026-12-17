<script lang="ts">
  import Loader from '../../lib/Loader.svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import {
    GROUP_RIDE_DAYS,
    SLOT_LABELS,
    type GroupRideDay,
    type PublicProgram,
  } from '@accmaps/shared';
  import { ENABLED_DISCIPLINES } from '../../lib/disciplines.js';
  import { formatKm, formatMeters } from '../../lib/format.js';
  import { ApiRequestError } from '../../lib/api.js';
  import MemberHeader from '../../lib/MemberHeader.svelte';
  import { getProgram } from '../../lib/member-api.js';
  import {
    dateOfDay,
    formatDayLabel,
    formatShortDay,
    formatWeek,
    groupByWeek,
    mondayOf,
  } from '../../lib/program.js';
  import SlotTag from '../../lib/SlotTag.svelte';
  import { desktop } from '../../lib/viewport.svelte.js';
  let { data } = $props();

  /** Weeks shown at first, and added by each "Voir plus de semaines" */
  const WEEKS_STEP = 8;
  const discipline = ENABLED_DISCIPLINES[0] ?? 'road';

  const DAY_TABS: { value: GroupRideDay | undefined; label: string }[] = [
    { value: undefined, label: 'Tous' },
    { value: 'mon', label: 'Lun.' },
    { value: 'wed', label: 'Mer.' },
    { value: 'sat', label: 'Sam.' },
    { value: 'sun', label: 'Dim.' },
  ];

  let program = $state<PublicProgram | null>(null);
  let loadError = $state<string | null>(null);
  let shown = $state(WEEKS_STEP);

  async function load() {
    loadError = null;
    try {
      program = await getProgram(discipline);
    } catch (e) {
      loadError =
        e instanceof ApiRequestError ? e.message : 'Impossible de charger les prochaines sorties.';
    }
  }
  $effect(() => {
    void load();
  });

  /** The weekday filter lives in the URL (`?jour=sat`), like the library's filters */
  const day = $derived.by(() => {
    const raw = page.url.searchParams.get('jour');
    return GROUP_RIDE_DAYS.find((d) => d === raw);
  });
  const weeks = $derived(program ? groupByWeek(program.rides, day) : []);
  const visible = $derived(weeks.slice(0, shown));
  const thisMonday = $derived(program ? mondayOf(program.from) : '');
  // The season is the calendar year of the first upcoming ride
  const season = $derived((program?.rides[0]?.date ?? program?.from ?? '').slice(0, 4));

  /** The label of a slot inside a week card, where the day is already named */
  const slotWord = (slot: keyof typeof SLOT_LABELS) =>
    slot === 'mon'
      ? 'Lundi'
      : slot === 'sat'
        ? 'Samedi'
        : slot.endsWith('_short')
          ? 'Courte'
          : 'Longue';
  /** The days of a week card, in order. Future weeks also list the days that have no route yet. */
  function cardDays(week: (typeof weeks)[number]) {
    const future = week.monday > thisMonday;
    return GROUP_RIDE_DAYS.filter((d) => !day || d === day).flatMap((d) => {
      const ride = week.rides.find((r) => r.day === d);
      if (!ride && !future) return [];
      return [
        { day: d, date: ride?.date ?? dateOfDay(week.monday, d), routes: ride?.routes ?? [] },
      ];
    });
  }

  function pick(next: GroupRideDay | undefined) {
    shown = WEEKS_STEP;
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() + query string
    void goto(`${resolve('/sorties')}${next ? `?jour=${next}` : ''}`, {
      replace: true,
      reset: false,
    });
  }
</script>

<svelte:head><title>Prochaines sorties · ACC Maps</title></svelte:head>

{#snippet tabs()}
  <div class="tabs" role="group" aria-label="Jour de la sortie">
    {#each DAY_TABS as t (t.label)}
      <button
        type="button"
        class:on={day === t.value}
        aria-pressed={day === t.value}
        onclick={() => pick(t.value)}
      >
        {t.label}
      </button>
    {/each}
  </div>
{/snippet}

{#if desktop.current}
  <header class="desk-head">
    <div>
      {#if season}<span class="kicker">SAISON {season}</span>{/if}
      <h1>Programme</h1>
    </div>
    {@render tabs()}
  </header>
{:else}
  <div class="top">
    <MemberHeader user={data.user} />
    <div class="banner">
      {#if season}<span class="kicker">SAISON {season}</span>{/if}
      <h1>Programme</h1>
      {@render tabs()}
    </div>
  </div>
{/if}

<main class:desk={desktop.current}>
  {#if loadError}
    <div class="state" role="alert">
      <p>{loadError}</p>
      <button type="button" class="retry" onclick={load}>Réessayer</button>
    </div>
  {:else if !program}
    <Loader label="Chargement du programme" fill={false} />
  {:else if weeks.length === 0}
    <p class="state">
      {day
        ? 'Aucune sortie programmée ce jour-là pour le moment.'
        : 'Aucune sortie programmée pour le moment.'}
    </p>
  {:else if desktop.current}
    <div class="week-grid">
      {#each visible as week (week.monday)}
        {@const current = week.monday === thisMonday}
        <section class="week-card" class:current aria-labelledby="week-{week.monday}">
          <div class="card-head">
            <h2 id="week-{week.monday}">{formatWeek(week.monday, week.sunday)}</h2>
            <span class="badge" class:badge-on={current}>
              {current ? 'Cette semaine' : 'Programmé'}
            </span>
          </div>
          {#each cardDays(week) as d (d.day)}
            {#if d.routes.length}
              <a
                class="day"
                href={resolve('/sorties/[discipline]/[date]', { discipline, date: d.date })}
              >
                <strong class="day-name">{formatDayLabel(d.date, week.monday)}</strong>
                <ul>
                  {#each d.routes as r (r.slot)}
                    <li>
                      <SlotTag slot={r.slot} label={slotWord(r.slot)} />
                      <span class="route-name">{r.name}</span>
                      <span class="numbers">
                        {formatKm(r.distanceM)} · {formatMeters(r.elevationGainM)}
                      </span>
                    </li>
                  {/each}
                </ul>
              </a>
            {:else}
              <div class="day empty">
                <strong class="day-name">{formatDayLabel(d.date, week.monday)}</strong>
                <em>Pas encore de parcours</em>
              </div>
            {/if}
          {/each}
        </section>
      {/each}
    </div>
    {#if weeks.length > shown}
      <button type="button" class="more" onclick={() => (shown += WEEKS_STEP)}>
        Voir plus de semaines
      </button>
    {/if}
  {:else}
    {#each visible as week (week.monday)}
      <section>
        <div class="week-head">
          <h2>{formatWeek(week.monday, week.sunday)}</h2>
          <span>{week.monday === thisMonday ? 'Cette semaine' : 'Programmé'}</span>
        </div>
        <ul>
          {#each week.rides as ride (ride.date)}
            {#each ride.routes as r (r.slot)}
              <li>
                <a
                  href={resolve('/sorties/[discipline]/[date]', {
                    discipline,
                    date: ride.date,
                  })}
                >
                  <span class="when">{formatShortDay(ride.date)}</span>
                  <span><SlotTag slot={r.slot} label={SLOT_LABELS[r.slot]} /></span>
                  <span class="numbers">
                    {formatKm(r.distanceM)} · {formatMeters(r.elevationGainM)}
                  </span>
                </a>
              </li>
            {/each}
          {/each}
        </ul>
      </section>
    {/each}
    {#if weeks.length > shown}
      <button type="button" class="more" onclick={() => (shown += WEEKS_STEP)}>
        Voir plus de semaines
      </button>
    {/if}
  {/if}
</main>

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
  .tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
    border-radius: 24px;
    background: var(--voile);
  }
  .tabs button {
    height: 44px;
    border: 0;
    border-radius: 20px;
    background: transparent;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    font-size: 15px;
    cursor: pointer;
  }
  .tabs button.on {
    background: var(--bleu-profond);
    color: #fff;
  }
  main {
    max-width: 720px;
    margin: 0 auto;
    padding: 16px 12px 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .week-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 0 4px;
  }
  h2 {
    margin: 0;
    font-size: 16px;
  }
  .week-head span {
    font-size: 13px;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    background: #fff;
    border-radius: 16px;
    overflow: hidden;
  }
  li + li {
    border-top: 1px solid var(--voile);
  }
  li a {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr) auto;
    gap: 10px;
    align-items: center;
    min-height: 44px;
    padding: 10px 14px;
    color: var(--bleu-profond);
    text-decoration: none;
  }
  .when {
    font-size: 13px;
    font-weight: 700;
  }
  .numbers {
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
  }
  .state {
    margin: 24px 4px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
  .retry,
  .more {
    align-self: center;
    min-height: 44px;
    padding: 0 22px;
    border: 1.5px solid var(--bleu-clair);
    border-radius: 20px;
    background: #fff;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  /* Desktop: week cards two by two, beside the side column */
  .desk-head {
    padding: 28px 32px 0;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .desk-head .kicker {
    color: var(--bleu-profond);
    font-size: 13px;
  }
  .desk-head h1 {
    margin: 4px 0 0;
    font-size: 32px;
  }
  .desk-head .tabs button {
    font-size: 14px;
  }
  .desk-head .tabs {
    background: #fff;
    width: 340px;
    flex: none;
  }
  main.desk {
    max-width: none;
    margin: 0;
    padding: 20px 32px 48px;
  }
  .week-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(480px, 1fr));
    gap: 20px;
    align-items: start;
  }
  .week-card {
    background: #fff;
    border-radius: 16px;
    border: 2px solid transparent;
    overflow: hidden;
  }
  .week-card.current {
    border-color: var(--bleu-profond);
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 20px;
    border-bottom: 2px solid var(--voile);
  }
  .card-head h2 {
    margin: 0;
    font-size: 17px;
  }
  .badge {
    padding: 3px 12px;
    border-radius: 12px;
    background: var(--voile);
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
  }
  .badge-on {
    background: var(--bleu-profond);
    color: #fff;
  }
  .day {
    font-size: 14px;
    display: grid;
    grid-template-columns: 6.5rem minmax(0, 1fr);
    gap: 12px;
    align-items: start;
    min-height: 44px;
    padding: 14px 20px;
    border-bottom: 2px solid var(--voile);
    color: inherit;
    text-decoration: none;
  }
  .day:last-child {
    border-bottom: 0;
  }
  a.day:hover {
    background: var(--voile);
  }
  .day-name {
    font-size: 14px;
    padding-top: 3px;
  }
  .day ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .day li {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    min-height: 28px;
  }
  .day li :global(.tag) {
    justify-self: start;
    margin: 0;
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 20px;
  }
  .route-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .numbers {
    font-weight: 700;
    white-space: nowrap;
  }
  .empty em {
    padding-top: 3px;
  }
</style>
