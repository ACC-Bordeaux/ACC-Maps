<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { isStaffRole, SLOT_LABELS } from '@accmaps/shared';
  import logo from './assets/logo-acc.png';
  import { authClient, initialsOf } from './auth-client.js';
  import { ENABLED_DISCIPLINES } from './disciplines.js';
  import { formatLongDate } from './format.js';
  import SlotTag from './SlotTag.svelte';
  import { loadWeekRides, weekRides } from './week-rides.svelte.js';

  let { user }: { user: { name: string; email?: string; role?: unknown; image?: string | null } } =
    $props();

  const discipline = ENABLED_DISCIPLINES[0] ?? 'road';
  const staff = $derived(isStaffRole(user.role));
  /** The Slack photo, until it fails to load (then the initials) */
  let photoFailed = $state(false);
  const photo = $derived(user.image && !photoFailed ? user.image : null);
  const onProgram = $derived(
    page.url.pathname === resolve('/sorties') || page.url.pathname === `${resolve('/sorties')}/`,
  );
  const onLibrary = $derived(page.url.pathname.startsWith(resolve('/parcours')));
  const capitalised = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  $effect(() => {
    void loadWeekRides();
  });

  async function logout() {
    await authClient.signOut();
    await goto(resolve('/connexion'));
  }
</script>

<aside>
  <a class="brand" href={resolve('/sorties')} aria-label="ACC Maps, accueil">
    <img src={logo} alt="" width="82" height="44" />
    <span>ESPACE ADHÉRENTS</span>
  </a>

  <nav aria-label="Navigation principale">
    <a
      href={resolve('/sorties')}
      class:on={onProgram}
      aria-current={onProgram ? 'page' : undefined}
    >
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
        <rect x="3.5" y="5" width="17" height="15" rx="2" />
        <path d="M3.5 10h17M8 3v4M16 3v4" />
      </svg>
      Prochaines sorties
    </a>
    <a
      href={resolve('/parcours')}
      class:on={onLibrary}
      aria-current={onLibrary ? 'page' : undefined}
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" />
        <path d="M9 4v14M15 6v14" />
      </svg>
      Parcours
    </a>
  </nav>

  {#if weekRides.rides.length > 0}
    <section aria-labelledby="week-title">
      <h2 id="week-title">Sorties de la semaine</h2>
      <ul>
        {#each weekRides.rides as ride (ride.date)}
          {@const current = page.params.date === ride.date}
          <li>
            <a
              class="ride"
              class:on={current}
              aria-current={current ? 'page' : undefined}
              href={resolve('/sorties/[discipline]/[date]', { discipline, date: ride.date })}
            >
              <strong>{capitalised(formatLongDate(ride.date))}</strong>
              <span class="tags">
                {#each ride.routes as r (r.slot)}
                  <SlotTag slot={r.slot} label={SLOT_LABELS[r.slot]} />
                {/each}
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <div class="me">
    <div class="identity">
      {#if photo}
        <img
          class="photo"
          src={photo}
          alt=""
          referrerpolicy="no-referrer"
          onerror={() => (photoFailed = true)}
        />
      {:else}
        <span class="photo initials" aria-hidden="true">{initialsOf(user.name)}</span>
      {/if}
      <div class="names">
        <span class="who">{user.name}</span>
        {#if user.email}<span class="mail">{user.email}</span>{/if}
      </div>
    </div>
    {#if staff}<a href={resolve('/admin')}>Espace admin</a>{/if}
    <button type="button" onclick={logout}>Se déconnecter</button>
  </div>
</aside>

<style>
  aside {
    position: sticky;
    top: 0;
    height: 100vh;
    box-sizing: border-box;
    padding: 22px 16px;
    background: var(--bleu-profond);
    color: #fff;
    display: flex;
    flex-direction: column;
    gap: 24px;
    overflow-y: auto;
  }
  .brand {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 0 8px;
    color: inherit;
    text-decoration: none;
  }
  /* Fixed height, width follows the file: the logo is never stretched */
  .brand img {
    display: block;
    height: 44px;
    width: auto;
    object-fit: contain;
    align-self: flex-start;
  }
  .brand span {
    font-weight: 700;
    font-size: 11px;
    letter-spacing: 1.5px;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  nav a {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 11px 12px;
    border-radius: 10px;
    color: #fff;
    font-size: 15px;
    text-decoration: none;
  }
  nav a:hover:not(.on) {
    background: rgba(255, 255, 255, 0.12);
  }
  nav a.on {
    background: #fff;
    color: var(--bleu-profond);
    font-weight: 700;
  }
  h2 {
    margin: 0 0 10px 8px;
    color: var(--bleu-clair);
    font-size: 12px;
    letter-spacing: 1.5px;
    text-transform: uppercase;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .ride {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 44px;
    padding: 12px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.12);
    color: #fff;
    text-decoration: none;
  }
  .ride:hover:not(.on) {
    background: rgba(255, 255, 255, 0.2);
  }
  .ride.on {
    background: #fff;
    color: var(--bleu-profond);
  }
  .ride strong {
    font-size: 14px;
  }
  .tags :global(.tag) {
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 20px;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 0;
  }
  .me {
    margin-top: auto;
    padding: 12px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.12);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .identity {
    display: flex;
    align-items: center;
    gap: 10px;
    align-self: stretch;
  }
  .names {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .photo {
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    object-fit: cover;
  }
  /* Stand-in avatar when there is no Slack photo, or it fails to load */
  .initials {
    display: grid;
    place-items: center;
    background: #fff;
    color: var(--bleu-profond);
    font-weight: 700;
    font-size: 13px;
  }
  .who {
    font-weight: 700;
    font-size: 13px;
  }
  .mail {
    font-size: 12px;
  }
  /* Same buttons as the admin space's side column */
  .me a,
  .me button {
    margin-top: 6px;
    align-self: stretch;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--bleu-clair);
    border-radius: 22px;
    box-sizing: border-box;
    background: transparent;
    color: #fff;
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    text-decoration: none;
    cursor: pointer;
  }
  .me a:hover,
  .me button:hover {
    background: rgba(255, 255, 255, 0.12);
  }
  .me a:focus-visible,
  .me button:focus-visible,
  aside a:focus-visible {
    outline-color: #fff;
  }
</style>
