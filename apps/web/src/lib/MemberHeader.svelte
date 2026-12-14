<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { isStaffRole } from '@accmaps/shared';
  import logo from './assets/logo-acc.png';
  import { authClient, initialsOf } from './auth-client.js';

  let {
    user,
    back,
  }: {
    user: { name: string; role?: unknown; image?: string | null };
    /** Shows a back button: the previous page, or this path when there is no history */
    back?: '/parcours';
  } = $props();

  let menuOpen = $state(false);
  /** The Slack photo, until it fails to load (then the initials) */
  let photoFailed = $state(false);
  const staff = $derived(isStaffRole(user.role));

  function goBack() {
    if (history.length > 1) history.back();
    else void goto(resolve(back ?? '/parcours'));
  }

  async function logout() {
    await authClient.signOut();
    await goto(resolve('/connexion'));
  }
</script>

<header>
  <div class="left">
    {#if back}
      <button type="button" class="back-btn" aria-label="Retour" onclick={goBack}>
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>
    {/if}
    <a class="brand" href={resolve('/parcours')} aria-label="ACC Bordeaux — Parcours, accueil">
      <img src={logo} alt="" height="44" width="82" />
      <span>PARCOURS</span>
    </a>
  </div>
  <div class="account">
    <button
      type="button"
      class="avatar"
      aria-label="Compte : {user.name}"
      aria-expanded={menuOpen}
      aria-controls="member-menu"
      onclick={() => (menuOpen = !menuOpen)}
    >
      {#if user.image && !photoFailed}
        <img
          src={user.image}
          alt=""
          referrerpolicy="no-referrer"
          onerror={() => (photoFailed = true)}
        />
      {:else}
        {initialsOf(user.name)}
      {/if}
    </button>
    {#if menuOpen}
      <div class="menu" id="member-menu">
        <span class="who">{user.name}</span>
        {#if staff}<a href={resolve('/admin')}>Espace admin</a>{/if}
        <button type="button" onclick={logout}>Se déconnecter</button>
      </div>
    {/if}
  </div>
</header>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    background: var(--bleu-profond);
    color: #fff;
  }
  .left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .back-btn {
    width: 44px;
    height: 44px;
    margin-left: -8px;
    border: 0;
    background: transparent;
    color: inherit;
    display: grid;
    place-items: center;
    cursor: pointer;
    border-radius: 22px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 14px;
    color: inherit;
    text-decoration: none;
    min-height: 44px;
  }
  /* Fixed height, width follows the file: the logo is never stretched */
  .brand img {
    height: 44px;
    width: auto;
    object-fit: contain;
  }
  .brand span {
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 1.5px;
  }
  .account {
    position: relative;
  }
  .avatar {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 0;
    background: #fff;
    color: var(--bleu-profond);
    font: inherit;
    font-weight: 700;
    font-size: 16px;
    cursor: pointer;
    overflow: hidden;
    padding: 0;
  }
  .avatar img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .menu {
    position: absolute;
    right: 0;
    top: 52px;
    z-index: 20;
    min-width: 220px;
    padding: 8px;
    border-radius: 16px;
    background: #fff;
    color: var(--bleu-profond);
    box-shadow: 0 8px 24px rgba(4, 7, 60, 0.18);
    display: flex;
    flex-direction: column;
  }
  .who {
    padding: 8px 12px;
    font-weight: 700;
    font-size: 14px;
  }
  .menu a,
  .menu button {
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 15px;
    text-align: left;
    display: flex;
    align-items: center;
    border-radius: 12px;
    text-decoration: none;
    cursor: pointer;
  }
  .menu a:hover,
  .menu button:hover {
    background: var(--voile);
  }
</style>
