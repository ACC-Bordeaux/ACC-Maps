<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { authClient } from '../../lib/auth-client.js';
  let { children, data } = $props();

  async function logout() {
    await authClient.signOut();
    await goto(resolve('/login'));
  }

  const items = [
    {
      href: '/admin/planification' as const,
      label: 'Planification',
      icon: 'M5.5 5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3.5 10h17M8 3v4M16 3v4',
    },
    {
      href: '/admin/routes' as const,
      label: 'Parcours',
      icon: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
    },
    {
      href: '/admin/routes/new' as const,
      label: 'Ajouter un parcours',
      icon: 'M12 5v14M5 12h14',
    },
  ];
</script>

<div class="shell">
  <aside>
    <div class="brand">
      <span class="club">ACC BORDEAUX</span>
      <span class="space">ESPACE ADMIN</span>
    </div>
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
          {it.label}
        </a>
      {/each}
    </nav>
    <div class="user">
      <span class="who">{data.user.name}</span>
      <span class="mail">{data.user.email}</span>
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
    flex: 1 1 232px;
    max-width: 260px;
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
  .club {
    font-weight: 700;
    font-size: 20px;
    letter-spacing: 0.5px;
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
  .who {
    font-weight: 700;
    font-size: 13px;
  }
  .mail {
    font-size: 12px;
  }
  .user button {
    margin-top: 6px;
    align-self: flex-start;
    min-height: 36px;
    padding: 0 14px;
    border-radius: 20px;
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
  @media (max-width: 800px) {
    aside {
      max-width: none;
    }
    main {
      padding: 20px 16px 32px;
    }
  }
</style>
