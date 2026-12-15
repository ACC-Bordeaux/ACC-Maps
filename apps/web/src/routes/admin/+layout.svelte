<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import logo from '../../lib/assets/logo-acc.png';
  import { authClient, initialsOf } from '../../lib/auth-client.js';
  import { pwaInstall } from '../../lib/pwa-install.svelte.js';
  let { children, data } = $props();

  // Mobile: the signed-in user block hides behind the avatar of the top bar
  let menuOpen = $state(false);
  // The Slack photo replaces the initials; fall back to them if it does not load
  let photoFailed = $state(false);
  const photo = $derived(data.user.image && !photoFailed ? data.user.image : null);
  const initials = $derived(initialsOf(data.user.name));
  $effect(() => {
    void page.url.pathname;
    menuOpen = false;
  });

  /** iOS: explains the Share sheet, since Safari offers no install dialog */
  let iosHelp = $state(false);

  async function install() {
    if (pwaInstall.canPrompt) {
      menuOpen = false;
      await pwaInstall.install();
    } else {
      iosHelp = !iosHelp;
    }
  }

  async function logout() {
    await authClient.signOut();
    await goto(resolve('/login'));
  }

  const items = [
    {
      href: '/admin/planification' as const,
      label: 'Planification',
      short: 'Planification',
      icon: 'M5.5 5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3.5 10h17M8 3v4M16 3v4',
    },
    {
      href: '/admin/routes' as const,
      label: 'Parcours',
      short: 'Parcours',
      icon: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
    },
    {
      href: '/admin/slack' as const,
      label: 'Paramétrage Slack',
      short: 'Slack',
      icon: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12',
    },
  ];
</script>

<div class="shell">
  <aside>
    <div class="brand">
      <img class="logo" src={logo} alt="ACC Bordeaux" width="800" height="428" />
      <span class="space">ESPACE ADMIN</span>
    </div>
    <a class="member-pill" href={resolve('/sorties')}>Espace adhérents</a>
    <button
      type="button"
      class="avatar"
      aria-label="Compte : {data.user.name}"
      aria-expanded={menuOpen}
      aria-controls="user-menu"
      onclick={() => (menuOpen = !menuOpen)}
    >
      {#if photo}
        <img src={photo} alt="" referrerpolicy="no-referrer" onerror={() => (photoFailed = true)} />
      {:else}
        {initials}
      {/if}
    </button>
    <nav aria-label="Backoffice">
      {#each items as it (it.href)}
        {@const current = page.url.pathname === it.href}
        <a href={resolve(it.href)} aria-current={current ? 'page' : undefined} class:current>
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
            <path d={it.icon} />
          </svg>
          <span class="lbl-full">{it.label}</span>
          <span class="lbl-short" aria-hidden="true">{it.short}</span>
        </a>
      {/each}
    </nav>
    <div class="user" id="user-menu" class:open={menuOpen}>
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
          <span class="photo initials" aria-hidden="true">{initials}</span>
        {/if}
        <div class="names">
          <span class="who">{data.user.name}</span>
          <span class="mail">{data.user.email}</span>
        </div>
      </div>
      <a class="member-link" href={resolve('/sorties')}>Espace adhérents</a>
      {#if pwaInstall.available}
        <button
          type="button"
          onclick={install}
          aria-expanded={pwaInstall.canPrompt ? undefined : iosHelp}
        >
          Installer l'application
        </button>
        {#if iosHelp && !pwaInstall.canPrompt}
          <p class="hint">Touchez le bouton Partager de Safari, puis « Sur l'écran d'accueil ».</p>
        {/if}
      {/if}
      <button type="button" onclick={logout}>Se déconnecter</button>
    </div>
  </aside>
  <main>{@render children()}</main>
</div>

<style>
  .shell {
    display: flex;
    flex-wrap: wrap;
    min-height: 100vh;
  }
  aside {
    /* Fixed width, the same as the member space's side column */
    flex: 0 0 232px;
    width: 232px;
    background: var(--bleu-profond);
    color: #fff;
    padding: 22px 16px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }
  .brand {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 8px;
  }
  /* Never stretched by the flex column: keep the file's own aspect ratio */
  .logo {
    display: block;
    height: 44px;
    width: auto;
    align-self: flex-start;
    object-fit: contain;
  }
  .space {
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
    text-decoration: none;
    font-size: 15px;
  }
  nav a.current {
    background: #fff;
    color: var(--bleu-profond);
    font-weight: 700;
  }
  .user {
    margin-top: auto;
    padding: 12px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.12);
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow-wrap: anywhere;
  }
  .identity {
    display: flex;
    align-items: center;
    gap: 10px;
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
  .member-link {
    margin-top: 6px;
    align-self: stretch;
    justify-content: center;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 22px;
    border: 1px solid var(--bleu-clair);
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    color: #fff;
    font-size: 13px;
    font-weight: 700;
    text-decoration: none;
  }
  .member-link:hover {
    background: rgba(255, 255, 255, 0.12);
  }
  .hint {
    margin: 4px 0 0;
    font-size: 12px;
    line-height: 1.4;
  }
  .user button {
    margin-top: 6px;
    align-self: stretch;
    justify-content: center;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 22px;
    border: 1px solid var(--bleu-clair);
    background: transparent;
    color: #fff;
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }
  main {
    flex: 999 1 560px;
    min-width: 0;
    padding: 28px 32px 40px;
    box-sizing: border-box;
  }
  .avatar,
  .member-pill,
  .lbl-short {
    display: none;
  }
  /* Desktop: fixed-height shell; the sidebar (with the signed-in user block) stays put and only the right pane scrolls */
  @media (min-width: 801px) {
    .shell {
      height: 100vh;
      height: 100dvh;
      flex-wrap: nowrap;
    }
    aside,
    main {
      height: 100%;
      overflow-y: auto;
    }
    main {
      overscroll-behavior: contain;
    }
  }
  /* Mobile: navy top bar (brand + avatar), tab bar fixed at the bottom */
  @media (max-width: 800px) {
    .shell {
      display: block;
    }
    /* The blue bar with the signed-in user stays at the top of the screen */
    aside {
      max-width: none;
      width: auto;
      position: sticky;
      top: 0;
      z-index: 20;
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: calc(14px + env(safe-area-inset-top, 0px)) 16px 14px;
    }
    .brand {
      flex-direction: row;
      align-items: center;
      gap: 10px;
      padding: 0;
    }
    .logo {
      height: 30px;
    }
    /* Same place as "Espace admin" in the member header: left of the avatar */
    .member-pill {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      margin-left: auto;
      padding: 0 16px;
      border: 1.5px solid var(--bleu-clair);
      border-radius: 22px;
      color: #fff;
      font-weight: 700;
      font-size: 14px;
      text-decoration: none;
      white-space: nowrap;
    }
    .member-pill:hover {
      background: rgba(255, 255, 255, 0.12);
    }
    /* Narrow phones: the "ESPACE ADMIN" label makes room for the button */
    @media (max-width: 480px) {
      .space {
        display: none;
      }
    }
    /* The pill replaces the menu entry */
    .member-link {
      display: none;
    }
    .avatar {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border-radius: 22px;
      border: 0;
      background: #fff;
      color: var(--bleu-profond);
      font: inherit;
      font-weight: 700;
      font-size: 14px;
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
    .user {
      display: none;
      position: absolute;
      top: calc(100% - 4px);
      right: 12px;
      z-index: 20;
      margin: 0;
      min-width: 220px;
      background: var(--bleu-profond);
      border: 1px solid var(--bleu-clair);
      box-shadow: 0 8px 24px rgb(4 7 60 / 0.3);
    }
    .user.open {
      display: flex;
    }
    nav {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 15;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0;
      padding: 8px 8px calc(8px + env(safe-area-inset-bottom, 0px));
      background: #fff;
      border-top: 1px solid var(--bleu-clair);
    }
    nav a {
      flex-direction: column;
      justify-content: center;
      gap: 3px;
      min-height: 44px;
      padding: 6px;
      color: var(--bleu-profond);
      font-size: 12px;
      text-align: center;
    }
    nav a.current {
      background: none;
    }
    nav a.current svg {
      stroke-width: 2.4;
    }
    .lbl-full {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .lbl-short {
      display: inline;
    }
    main {
      padding: 16px 12px calc(88px + env(safe-area-inset-bottom, 0px));
    }
  }
</style>
