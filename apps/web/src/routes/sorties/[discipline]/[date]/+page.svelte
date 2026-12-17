<script lang="ts">
  import Loader from '../../../../lib/Loader.svelte';
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import {
    DISCIPLINES,
    DISCIPLINE_LABELS,
    GROUP_RIDE_DAY_LABELS,
    isSingleRideSlot,
    RELIEF_LABELS,
    type LatLon,
    type PublicGroupRide,
    type Slot,
  } from '@accmaps/shared';
  import { ApiRequestError } from '../../../../lib/api.js';
  import CounterHelp from '../../../../lib/CounterHelp.svelte';
  import ElevationProfile from '../../../../lib/ElevationProfile.svelte';
  import {
    formatDuration,
    formatInt,
    formatKm,
    formatLocalMoment,
    formatLongDate,
    formatPublishedAt,
  } from '../../../../lib/format.js';
  import { trackPosition } from '../../../../lib/geo.js';
  import { getPublicGroupRide, publicRideGpxUrl } from '../../../../lib/member-api.js';
  import MemberHeader from '../../../../lib/MemberHeader.svelte';
  import SlotTag from '../../../../lib/SlotTag.svelte';
  import TrackMap from '../../../../lib/TrackMap.svelte';
  import { desktop } from '../../../../lib/viewport.svelte.js';
  let { data } = $props();

  let ride = $state<PublicGroupRide | null>(null);
  let notFound = $state(false);
  let error = $state<string | null>(null);
  let helpOpen = $state(false);
  /** Position hovered on a card's elevation profile, shown on that card's map */
  let cursors = $state<Partial<Record<Slot, LatLon | null>>>({});

  $effect(() => {
    const { discipline, date } = page.params;
    ride = null;
    notFound = false;
    error = null;
    const known = DISCIPLINES.find((d) => d === discipline);
    if (!known || !date) {
      notFound = true;
      return;
    }
    getPublicGroupRide(known, date)
      .then((r) => (ride = r))
      .catch((e: unknown) => {
        if (e instanceof ApiRequestError && e.status === 404) notFound = true;
        else
          error = e instanceof ApiRequestError ? e.message : 'Impossible de charger cette sortie.';
      });
  });

  const announcement = $derived(ride?.announcement ?? null);
  const count = $derived(ride?.routes.length ?? 0);
</script>

<svelte:head>
  <title>{ride ? `Sortie du ${formatLongDate(ride.date)}` : 'Sortie du club'} · ACC Maps</title>
</svelte:head>

{#if notFound}
  {#if !desktop.current}<MemberHeader user={data.user} />{/if}
  <main class="state">
    <h1>Sortie introuvable</h1>
    <p>Cette sortie n'existe plus : elle a peut-être été supprimée de la planification.</p>
    <a class="btn" href={resolve('/parcours')}>Voir tous les parcours du club</a>
  </main>
{:else if error}
  {#if !desktop.current}<MemberHeader user={data.user} />{/if}
  <main class="state" role="alert"><p>{error}</p></main>
{:else if !ride}
  {#if !desktop.current}<MemberHeader user={data.user} />{/if}
  <Loader label="Chargement de la sortie" />
{:else}
  {#snippet when()}
    {#if announcement?.publishedAt}
      <p class="when">
        Publiée dans #{announcement.channelName} · {formatPublishedAt(
          announcement.publishedAt,
        )}{#if desktop.current && count > 1}
          · deux parcours au choix{/if}
      </p>
    {:else if announcement?.scheduledFor}
      <p class="when">
        Publication prévue dans #{announcement.channelName} · {formatLocalMoment(
          announcement.scheduledFor,
        )}
      </p>
    {/if}
  {/snippet}

  {#if desktop.current}
    <header class="desk-head">
      <div class="titles">
        <p class="line">
          <span class="group day-{ride.day}">
            Groupe du {GROUP_RIDE_DAY_LABELS[ride.day].toLowerCase()}
          </span>
          <span class="kicker">
            SORTIE DU CLUB{ride.discipline !== 'road'
              ? ` · ${DISCIPLINE_LABELS[ride.discipline]}`
              : ''}
          </span>
        </p>
        <h1>{formatLongDate(ride.date)}</h1>
        {@render when()}
      </div>
      <a class="btn ghost all-btn" href={resolve('/parcours')}>Voir tous les parcours</a>
    </header>
  {:else}
    <div class="hero">
      <MemberHeader user={data.user} />
      <div class="hero-body">
        <span class="group">Groupe du {GROUP_RIDE_DAY_LABELS[ride.day].toLowerCase()}</span>
        <span class="kind">
          Sortie du club{ride.discipline !== 'road'
            ? ` · ${DISCIPLINE_LABELS[ride.discipline]}`
            : ''}
        </span>
        <h1>{formatLongDate(ride.date)}</h1>
        {@render when()}
      </div>
    </div>
  {/if}

  <main class="content" class:desk={desktop.current} class:single={count === 1}>
    {#if !desktop.current}<p class="intro">
        {#if count > 1}Deux parcours au choix pour cette sortie. Télécharge celui que tu fais et
          charge-le sur ton compteur.{:else}Un seul parcours pour cette sortie. Télécharge-le et
          charge-le sur ton compteur.{/if}
      </p>{/if}
    <div class="cards">
      {#each ride.routes as { slot, route, track, profile, gpxUrl } (slot)}
        <article
          class="ride-card"
          aria-label="{route.name}, {isSingleRideSlot(slot)
            ? 'parcours du jour'
            : slot.endsWith('_short')
              ? 'courte'
              : 'longue'}"
        >
          <div class="mini-map">
            <TrackMap
              {track}
              label="Carte du {route.name}"
              cursor={cursors[slot] ?? null}
              draggable={false}
            />
            <span class="slot-wrap">
              <SlotTag
                {slot}
                label={isSingleRideSlot(slot)
                  ? 'Parcours'
                  : slot.endsWith('_short')
                    ? 'Courte'
                    : 'Longue'}
              />
            </span>
          </div>
          <div class="card-body">
            <div class="title">
              <h2>{route.name}</h2>
              <span class="meta">
                {[
                  DISCIPLINE_LABELS[route.discipline],
                  route.relief ? RELIEF_LABELS[route.relief] : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <dl class="stats">
              <div>
                <dt>Distance</dt>
                <dd>{formatKm(route.distanceM)}</dd>
              </div>
              <div>
                <dt>Dénivelé +</dt>
                <dd>
                  {route.elevationGainM === null ? '—' : `${formatInt(route.elevationGainM)} m`}
                </dd>
              </div>
              {#if desktop.current}
                <div>
                  <dt>À 27 km/h</dt>
                  <dd>{formatDuration(route.distanceM)}</dd>
                </div>
              {/if}
            </dl>
            {#if profile.length > 1}
              <div class="profile">
                <ElevationProfile
                  {profile}
                  label="Profil altimétrique du {route.name}"
                  axis={desktop.current}
                  onhover={(f) => (cursors[slot] = f === null ? null : trackPosition(track, f))}
                />
              </div>
            {/if}
            {#if gpxUrl}
              {@const download = publicRideGpxUrl(ride.discipline, ride.date, slot)}
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- file download, not a page -->
              <a class="btn primary" href={download} download>
                <svg
                  viewBox="0 0 24 24"
                  width="22"
                  height="22"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
                </svg>
                Télécharger le GPX
              </a>
            {:else}
              <p class="missing" role="status">
                Le fichier GPX n'est pas disponible pour le moment.
              </p>
            {/if}
            <a class="btn ghost" href={resolve('/parcours/[id]', { id: String(route.id) })}>
              Voir le détail du parcours
            </a>
          </div>
        </article>
      {/each}
    </div>

    {#if desktop.current}
      <section class="help ride-card" aria-labelledby="help-title">
        <h2 id="help-title">Comment l'envoyer sur mon compteur</h2>
        <CounterHelp columns />
        <p class="note">
          Distances et dénivelés estimés à partir du GPX. Vérifie les conditions et l'accès des
          routes avant de partir.
        </p>
      </section>
    {:else}
      <section class="help ride-card">
        <button
          type="button"
          class="help-toggle"
          aria-expanded={helpOpen}
          aria-controls="counter-help"
          onclick={() => (helpOpen = !helpOpen)}
        >
          Comment l'envoyer sur mon compteur
          <span aria-hidden="true">{helpOpen ? '−' : '+'}</span>
        </button>
        {#if helpOpen}<div id="counter-help" class="help-body"><CounterHelp /></div>{/if}
      </section>

      <a class="all" href={resolve('/parcours')}>Voir tous les parcours du club →</a>
    {/if}
  </main>
{/if}

<style>
  .hero {
    background: var(--bleu-profond);
    color: #fff;
  }
  .hero-body {
    padding: 14px 16px 28px;
    max-width: 720px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
  .group {
    padding: 4px 14px;
    border-radius: 16px;
    background: var(--bleu-clair);
    color: var(--bleu-profond);
    font-weight: 700;
    font-size: 14px;
  }
  .kind {
    font-size: 18px;
    margin-top: 4px;
  }
  h1 {
    margin: 0;
    font-size: 32px;
    line-height: 1.1;
    text-transform: uppercase;
  }
  .when {
    margin: 6px 0 0;
    font-size: 15px;
    opacity: 0.9;
  }
  .content {
    max-width: 720px;
    margin: 0 auto;
    padding: 16px 12px 40px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .intro {
    margin: 0 4px;
    font-size: 16px;
    line-height: 1.3;
  }
  .ride-card {
    background: #fff;
    border-radius: 16px;
    overflow: hidden;
  }
  .mini-map {
    position: relative;
    height: 170px;
    background: var(--bleu-clair);
  }
  .slot-wrap {
    position: absolute;
    top: 12px;
    left: 12px;
    /* Above the map panes of Leaflet */
    z-index: 1000;
  }
  .slot-wrap :global(.tag) {
    font-size: 14px;
    padding: 6px 16px;
    border-radius: 20px;
    margin: 0;
  }
  .card-body {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .title {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
  }
  h2 {
    margin: 0;
    font-size: 22px;
    text-transform: uppercase;
  }
  .meta {
    font-size: 15px;
  }
  .stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin: 0;
  }
  .stats div {
    background: var(--voile);
    border-radius: 12px;
    padding: 10px 14px;
  }
  dt {
    font-size: 14px;
  }
  dd {
    margin: 2px 0 0;
    font-weight: 700;
    font-size: 22px;
  }
  .btn {
    min-height: 52px;
    border-radius: 26px;
    justify-content: center;
    font-size: 17px;
    height: auto;
  }
  .btn.primary {
    background: var(--bleu-profond);
    color: #fff;
  }
  .btn.ghost {
    background: #fff;
    border: 1.5px solid var(--bleu-profond);
    color: var(--bleu-profond);
  }
  .missing {
    margin: 0;
    padding: 12px 16px;
    border-radius: 12px;
    border: 1.5px dashed var(--bleu-profond);
    font-size: 15px;
  }
  .help-toggle {
    width: 100%;
    min-height: 64px;
    padding: 0 20px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 700;
    font-size: 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    cursor: pointer;
    text-align: left;
  }
  .help-toggle span {
    font-size: 26px;
  }
  .help-body {
    padding: 0 16px 16px;
  }
  .all {
    align-self: center;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    color: var(--bleu-profond);
    font-weight: 700;
    font-size: 17px;
  }
  .cards {
    display: contents;
  }
  /* Desktop: header, then the short and the long ride side by side, then the counter help */
  .desk-head {
    padding: 28px 32px 0;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .titles {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .line {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .desk-head .group {
    color: #fff;
    background: var(--bleu-profond);
  }
  .group.day-mon {
    background: #0f766e;
  }
  .group.day-wed {
    background: #1d6fb8;
  }
  .group.day-sat {
    background: #c04f0a;
  }
  .group.day-sun {
    background: #a02c78;
  }
  .kicker {
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
  }
  .desk-head h1 {
    font-size: 32px;
  }
  .desk-head .when {
    margin: 0;
    opacity: 1;
  }
  .all-btn {
    min-height: 52px;
    height: auto;
    justify-content: center;
    border-color: var(--bleu-clair);
    font-size: 14px;
  }
  .content.desk {
    max-width: none;
    margin: 0;
    padding: 20px 32px 48px;
    gap: 20px;
  }
  .content.desk .cards {
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
  }
  .content.desk .cards .ride-card {
    flex: 1 1 420px;
    min-width: 0;
  }
  .content.desk.single .cards .ride-card {
    max-width: 760px;
  }
  .content.desk h2 {
    font-size: 18px;
  }
  .content.desk .meta {
    font-size: 13px;
  }
  .content.desk dt {
    font-size: 13px;
  }
  .content.desk dd {
    font-size: 18px;
  }
  .content.desk .btn {
    min-height: 48px;
    font-size: 14px;
  }
  .content.desk .missing {
    font-size: 13px;
  }
  .content.desk .mini-map {
    height: 280px;
  }
  .content.desk .card-body {
    padding: 24px 28px;
  }
  .content.desk .stats {
    grid-template-columns: repeat(3, 1fr);
  }
  .content.desk .card-body :global(.btn) {
    align-self: stretch;
  }
  .help {
    padding: 24px 28px;
  }
  .content.desk :global(.help li) {
    font-size: 13px;
  }
  .help h2 {
    margin: 0 0 16px;
    font-size: 17px;
    text-transform: none;
  }
  .help .note {
    margin: 14px 0 0;
    font-size: 14px;
  }
  .state {
    max-width: 720px;
    margin: 0 auto;
    padding: 40px 16px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
  .state h1 {
    font-size: 26px;
  }
  .state p {
    margin: 0;
  }
</style>
