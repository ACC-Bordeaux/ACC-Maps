<script lang="ts">
  import Loader from '../../../lib/Loader.svelte';
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import {
    DIRECTION_LABELS,
    DISCIPLINE_LABELS,
    RELIEF_LABELS,
    SLOTS,
    type LatLon,
    type PublicRouteDetail,
  } from '@accmaps/shared';
  import { ApiRequestError } from '../../../lib/api.js';
  import CounterHelp from '../../../lib/CounterHelp.svelte';
  import ElevationProfile from '../../../lib/ElevationProfile.svelte';
  import { formatDuration, formatInt, formatKm } from '../../../lib/format.js';
  import { trackPosition } from '../../../lib/geo.js';
  import { getPublicRoute, publicGpxUrl } from '../../../lib/member-api.js';
  import MemberHeader from '../../../lib/MemberHeader.svelte';
  import SlotTag from '../../../lib/SlotTag.svelte';
  import TrackMap from '../../../lib/TrackMap.svelte';
  import { desktop } from '../../../lib/viewport.svelte.js';
  let { data } = $props();

  let route = $state<PublicRouteDetail | null>(null);
  let notFound = $state(false);
  let error = $state<string | null>(null);

  $effect(() => {
    const id = Number(page.params.id);
    route = null;
    notFound = false;
    error = null;
    if (!Number.isInteger(id) || id < 1) {
      notFound = true;
      return;
    }
    getPublicRoute(id)
      .then((r) => (route = r))
      .catch((e: unknown) => {
        if (e instanceof ApiRequestError && e.status === 404) notFound = true;
        else
          error = e instanceof ApiRequestError ? e.message : 'Impossible de charger ce parcours.';
      });
  });

  type Tab = 'profile' | 'slopes' | 'climbs';
  let tab = $state<Tab>('profile');
  let helpOpen = $state(false);
  // Position touched on the profile, shown on the map
  let cursor = $state<LatLon | null>(null);

  const slots = $derived(route ? SLOTS.filter((s) => route!.slots.includes(s)) : []);
  const hasProfile = $derived(!!route && route.profile.length > 1);
  const climbZones = $derived(
    route?.climbs.map((c) => ({ fromKm: c.startKm, toKm: c.startKm + c.lengthKm })) ?? [],
  );
  const nf1 = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const TABS: Array<{ id: Tab; label: string }> = [
    { id: 'profile', label: 'Profil' },
    { id: 'slopes', label: 'Pentes' },
    { id: 'climbs', label: 'Montées' },
  ];
  /** Arrow pointing where the outbound leg heads (north is up). */
  const ROTATION = { N: -90, NE: -45, E: 0, SE: 45, S: 90, SW: 135, W: 180, NW: 225 } as const;

  function onTabKey(e: KeyboardEvent) {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (next === null) return;
    tab = TABS[(next + TABS.length) % TABS.length]!.id;
    e.preventDefault();
    (document.getElementById(`tab-${tab}`) as HTMLElement | null)?.focus();
  }
</script>

<svelte:head><title>{route ? route.name : 'Parcours'} · ACC Maps</title></svelte:head>

{#if desktop.current}
  <a class="back-link" href={resolve('/parcours')}>← Les parcours du club</a>
{:else}
  <MemberHeader user={data.user} back="/parcours" />
{/if}

{#if notFound}
  <main class="state">
    <h1>Parcours introuvable</h1>
    <p>Ce parcours n'existe plus ou le lien est incorrect.</p>
    <a class="btn" href={resolve('/parcours')}>Voir tous les parcours du club</a>
  </main>
{:else if error}
  <main class="state" role="alert"><p>{error}</p></main>
{:else if !route}
  <Loader label="Chargement du parcours" />
{:else}
  <div class="layout" class:desk={desktop.current}>
    <div class="map">
      <TrackMap track={route.track} label="Carte du {route.name}" {cursor} draggable={false} />
      <span class="pill">
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          style="transform: rotate({ROTATION[route.outboundDirection]}deg)"
        >
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
        Aller {DIRECTION_LABELS[route.outboundDirection].toLowerCase()}
      </span>
    </div>

    <main class="sheet">
      <div class="chips">
        <span class="chip">{DISCIPLINE_LABELS[route.discipline]}</span>
        {#if route.relief}<span class="chip">{RELIEF_LABELS[route.relief]}</span>{/if}
      </div>
      <h1>{route.name}</h1>
      {#if slots.length}
        <p class="for">
          Convient pour {#each slots as s (s)}<SlotTag slot={s} />{/each}
        </p>
      {/if}

      <dl class="stats">
        <div>
          <dt>Distance</dt>
          <dd>{formatKm(route.distanceM)}</dd>
        </div>
        <div>
          <dt>Dénivelé +</dt>
          <dd>{route.elevationGainM === null ? '—' : `${formatInt(route.elevationGainM)} m`}</dd>
        </div>
        <div>
          <dt>Altitude</dt>
          <dd>
            {#if route.elevationMinM !== null && route.elevationMaxM !== null}
              {formatInt(route.elevationMinM)} <span aria-label="à">→</span>
              {formatInt(route.elevationMaxM)} m
            {:else}—{/if}
          </dd>
        </div>
        <div>
          <dt>À 27 km/h</dt>
          <dd>{formatDuration(route.distanceM)}</dd>
        </div>
      </dl>

      {#if hasProfile}
        <div
          class="tabs"
          role="tablist"
          aria-label="Détail du parcours"
          tabindex="-1"
          onkeydown={onTabKey}
        >
          {#each TABS as t (t.id)}
            <button
              type="button"
              role="tab"
              id="tab-{t.id}"
              aria-selected={tab === t.id}
              aria-controls="panel-{t.id}"
              tabindex={tab === t.id ? 0 : -1}
              class:on={tab === t.id}
              onclick={() => (tab = t.id)}
            >
              {t.label}
            </button>
          {/each}
        </div>

        {#if tab === 'profile' || tab === 'climbs'}
          <div role="tabpanel" id="panel-{tab}" aria-labelledby="tab-{tab}">
            <ElevationProfile
              profile={route.profile}
              label="Profil altimétrique du {route.name}"
              axis
              highlights={tab === 'climbs' ? climbZones : []}
              onhover={(f) => (cursor = f === null ? null : trackPosition(route!.track, f))}
            />
            {#if tab === 'profile'}
              <p class="hint">Touche le profil pour voir l'altitude et la position sur la carte.</p>
            {:else if route.climbs.length === 0}
              <p class="hint">Aucune montée marquée sur ce parcours.</p>
            {:else}
              <ol class="climbs">
                {#each route.climbs as c, i (c.startKm)}
                  <li>
                    <strong>Montée {i + 1} · km {nf1.format(c.startKm)}</strong>
                    <span>
                      {nf1.format(c.lengthKm)} km · {nf1.format(c.gradePercent)} % · +{formatInt(
                        c.gainM,
                      )} m{#if c.category}
                        · catégorie {c.category}{/if}
                    </span>
                  </li>
                {/each}
              </ol>
              <p class="hint">Catégorie 4 à partir de 80 m de gain net.</p>
            {/if}
          </div>
        {:else if route.slopes}
          {@const s = route.slopes}
          <div role="tabpanel" id="panel-slopes" aria-labelledby="tab-slopes">
            <div
              class="slope-bar"
              role="img"
              aria-label="Répartition des pentes : moins de 3 % sur {s.below3} % du parcours, de 3 à 6 % sur {s.from3to6} %, plus de 6 % sur {s.above6} %"
            >
              <span style="flex: {s.below3}" class="s1"></span><span
                style="flex: {s.from3to6}"
                class="s2"
              ></span><span style="flex: {s.above6}" class="s3"></span>
            </div>
            <ul class="legend">
              <li><i class="s1"></i>Moins de 3 % · <strong>{s.below3} %</strong></li>
              <li><i class="s2"></i>De 3 à 6 % · <strong>{s.from3to6} %</strong></li>
              <li><i class="s3"></i>Plus de 6 % · <strong>{s.above6} %</strong></li>
            </ul>
            <p class="hint">Part du parcours selon sa pente, en montée comme en descente.</p>
          </div>
        {:else}
          <p class="hint">Pentes en cours de calcul pour ce parcours.</p>
        {/if}
      {:else}
        <p class="hint">Ce fichier ne contient pas d'altitude : pas de profil ni de dénivelé.</p>
      {/if}

      <section class="send" aria-labelledby="send-title">
        <h2 id="send-title">Envoyer vers mon compteur</h2>
        {#if route.gpxUrl}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- file download, not a page -->
          <a class="dl" href={publicGpxUrl(route.id)} download>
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
            Télécharger le fichier GPX
          </a>
        {:else}
          <p class="missing" role="status">
            Le fichier GPX de ce parcours n'est pas disponible pour le moment.
          </p>
        {/if}
        <button
          type="button"
          class="help-btn"
          aria-expanded={helpOpen}
          aria-controls="help"
          onclick={() => (helpOpen = !helpOpen)}
        >
          {helpOpen ? "Masquer l'aide par compteur" : "Comment l'envoyer sur mon compteur ?"}
        </button>
        {#if helpOpen}<div id="help"><CounterHelp dark /></div>{/if}
      </section>

      <p class="note">
        Le point blanc marque le départ. Distances et dénivelés estimés à partir du GPX. Vérifie les
        conditions et l'accès des routes avant de partir.
      </p>
    </main>
  </div>
{/if}

<style>
  /* Desktop: map on the left, figures, tabbed profile and GPX block on the right */
  .back-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin: 20px 32px 0;
    color: var(--bleu-profond);
    font-weight: 700;
    font-size: 13px;
  }
  .layout.desk {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 24px;
    align-items: start;
    padding: 4px 32px 48px;
  }
  .layout.desk .map {
    position: sticky;
    top: 24px;
    height: calc(100vh - 48px);
    min-height: 420px;
    border-radius: 16px;
    overflow: hidden;
  }
  .layout.desk .sheet {
    margin: 0;
    max-width: none;
    padding: 24px;
    border-radius: 16px;
  }
  .layout.desk .stats {
    grid-template-columns: repeat(4, 1fr);
  }
  .layout.desk h1 {
    font-size: 24px;
  }
  .layout.desk .chip {
    font-size: 13px;
  }
  .layout.desk .for,
  .layout.desk .hint,
  .layout.desk .climbs li,
  .layout.desk .legend {
    font-size: 13px;
  }
  .layout.desk dt {
    font-size: 13px;
  }
  .layout.desk .stats dd {
    font-size: 18px;
  }
  .layout.desk .tabs button,
  .layout.desk .help-btn {
    font-size: 14px;
  }
  .layout.desk .send h2 {
    font-size: 17px;
  }
  .layout.desk .dl {
    min-height: 48px;
    font-size: 14px;
  }
  .layout.desk .note,
  .layout.desk .missing {
    font-size: 12px;
  }
  .map {
    position: relative;
    height: 300px;
    background: var(--bleu-clair);
  }
  .pill {
    position: absolute;
    top: 12px;
    left: 12px;
    z-index: 500;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border-radius: 22px;
    background: #fff;
    font-weight: 700;
    font-size: 15px;
    box-shadow: 0 2px 8px rgba(4, 7, 60, 0.2);
  }
  .sheet {
    position: relative;
    z-index: 600;
    margin-top: -24px;
    padding: 20px 16px 40px;
    background: #fff;
    border-radius: 24px 24px 0 0;
    max-width: 720px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .chips {
    display: flex;
    gap: 8px;
  }
  .chip {
    padding: 4px 14px;
    border-radius: 16px;
    background: var(--voile);
    font-weight: 700;
    font-size: 14px;
  }
  h1 {
    margin: 0;
    font-size: 30px;
    line-height: 1.1;
    text-transform: uppercase;
  }
  .for {
    margin: 0;
    font-size: 16px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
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
    padding: 12px 14px;
  }
  dt {
    font-size: 14px;
  }
  dd {
    margin: 2px 0 0;
    font-weight: 700;
    font-size: 22px;
  }
  .tabs {
    display: flex;
    gap: 4px;
    padding: 5px;
    border-radius: 28px;
    background: var(--voile);
  }
  .tabs button {
    flex: 1;
    min-height: 44px;
    border: 0;
    border-radius: 22px;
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
  .hint {
    margin: 8px 0 0;
    font-size: 15px;
    line-height: 1.3;
  }
  .climbs {
    list-style: none;
    margin: 12px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .climbs li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--voile);
    font-size: 15px;
  }
  .slope-bar {
    display: flex;
    height: 28px;
    border-radius: 14px;
    overflow: hidden;
  }
  .s1 {
    background: var(--bleu-clair);
  }
  .s2 {
    background: color-mix(in srgb, var(--bleu-clair) 45%, var(--bleu-profond));
  }
  .s3 {
    background: var(--bleu-profond);
  }
  .legend {
    list-style: none;
    margin: 12px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 15px;
  }
  .legend i {
    display: inline-block;
    width: 14px;
    height: 14px;
    border-radius: 4px;
    margin-right: 8px;
    vertical-align: -2px;
  }
  .send {
    margin-top: 6px;
    padding: 20px;
    border-radius: 20px;
    background: var(--bleu-profond);
    color: #fff;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .send h2 {
    margin: 0;
    font-size: 22px;
  }
  .dl {
    min-height: 52px;
    border-radius: 26px;
    background: #fff;
    color: var(--bleu-profond);
    font-weight: 700;
    font-size: 17px;
    text-decoration: none;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }
  .missing {
    margin: 0;
    padding: 12px 16px;
    border-radius: 12px;
    border: 1.5px dashed rgba(255, 255, 255, 0.6);
    font-size: 15px;
  }
  .help-btn {
    min-height: 48px;
    border-radius: 24px;
    border: 1.5px solid rgba(255, 255, 255, 0.6);
    background: transparent;
    color: #fff;
    font: inherit;
    font-weight: 700;
    font-size: 15px;
    padding: 0 12px;
    cursor: pointer;
  }
  .note {
    margin: 0;
    font-size: 14px;
    line-height: 1.3;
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
