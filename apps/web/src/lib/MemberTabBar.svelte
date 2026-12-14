<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';

  const onProgram = $derived(page.url.pathname.startsWith(resolve('/sorties')));
</script>

<!-- The two sections of the member area, always within thumb's reach -->
<nav aria-label="Navigation principale">
  <a href={resolve('/sorties')} class:on={onProgram} aria-current={onProgram ? 'page' : undefined}>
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
  <a
    href={resolve('/parcours')}
    class:on={!onProgram}
    aria-current={!onProgram ? 'page' : undefined}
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
</nav>

<style>
  nav {
    position: fixed;
    inset: auto 0 0;
    z-index: 1000;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    background: #fff;
    border-top: 1px solid var(--bleu-clair);
    padding: 8px 8px calc(8px + env(safe-area-inset-bottom));
  }
  a {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    min-height: 44px;
    padding: 6px;
    color: var(--bleu-profond);
    font-size: 12px;
    text-decoration: none;
  }
  a.on {
    font-weight: 700;
  }
</style>
