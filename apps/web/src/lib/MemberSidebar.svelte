<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { isStaffRole, SLOT_LABELS } from '@accmaps/shared';
  import logo from './assets/logo-acc.png';
  import { authClient } from './auth-client.js';
  import { ENABLED_DISCIPLINES } from './disciplines.js';
  import { formatLongDate } from './format.js';
  import SlotTag from './SlotTag.svelte';
  import { loadWeekRides, weekRides } from './week-rides.svelte.js';

  let { user }: { user: { name: string; email?: string; role?: unknown; image?: string | null } } =
    $props();

  const discipline = ENABLED_DISCIPLINES[0] ?? 'road';
  const staff = $derived(isStaffRole(user.role));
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
    <img src={logo} alt="" height="39" />
    <span>ESPACE ADHÉRENTS</span>
  </a>

  <nav aria-label="Navigation principale">
    <a
      href={resolve('/parcours')}
      class:on={onLibrary}
      aria-current={onLibrary ? 'page' : undefined}
    >
      <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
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
    <a
      href={resolve('/sorties')}
      class:on={onProgram}
      aria-current={onProgram ? 'page' : undefined}
    >
      <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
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
    <strong>{user.name}</strong>
    <span>{staff ? "Équipe d'administration" : 'Connecté avec Slack'}</span>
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
    padding: 24px 12px 20px;
    background: var(--bleu-profond);
    color: #fff;
    display: flex;
    flex-direction: column;
    gap: 20px;
    overflow-y: auto;
  }
  .brand {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 0 12px;
    color: inherit;
    text-decoration: none;
  }
  /* Fixed height, width follows the file: the logo is never stretched */
  .brand img {
    height: 39px;
    width: auto;
    object-fit: contain;
    align-self: flex-start;
  }
  .brand span {
    font-weight: 700;
    font-size: 12px;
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
    gap: 12px;
    min-height: 48px;
    padding: 0 16px;
    border-radius: 14px;
    color: #fff;
    font-size: 17px;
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
    margin: 0 0 10px 12px;
    color: var(--bleu-clair);
    font-size: 13px;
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
    padding: 12px 14px;
    border-radius: 14px;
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
    font-size: 16px;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 0;
  }
  .me {
    margin-top: auto;
    padding: 14px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.12);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .me strong {
    font-size: 16px;
  }
  .me a,
  .me button {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: transparent;
    color: #fff;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .me a:focus-visible,
  .me button:focus-visible,
  aside a:focus-visible {
    outline-color: #fff;
  }
</style>
