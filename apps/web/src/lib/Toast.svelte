<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * Message shown at the top of the screen (desktop and phone): green with a check when an action
   * went through, orange with a warning sign for a warning or an error. It floats, so that showing
   * or hiding it never moves the page.
   */
  let {
    kind,
    onclose,
    children,
  }: {
    kind: 'ok' | 'warn';
    /** Shows a "Fermer" button when given */
    onclose?: () => void;
    children: Snippet;
  } = $props();

  // Closes itself after 10 seconds (the timer restarts whenever a new toast is mounted)
  $effect(() => {
    if (!onclose) return;
    const close = onclose;
    const timer = setTimeout(close, 10_000);
    return () => clearTimeout(timer);
  });
</script>

<p class="toast" class:ok={kind === 'ok'} role={kind === 'ok' ? 'status' : 'alert'}>
  {#if kind === 'ok'}
    <svg class="icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#1F7A43" />
      <path
        d="M7 12.5l3.2 3.2L17 8.8"
        fill="none"
        stroke="#fff"
        stroke-width="2.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  {:else}
    <svg class="icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <path
        d="M12 3 22 20H2Z"
        fill="#C04F0A"
        stroke="#C04F0A"
        stroke-width="2"
        stroke-linejoin="round"
      />
      <path d="M12 9.5v5" stroke="#fff" stroke-width="2" stroke-linecap="round" />
      <circle cx="12" cy="17.2" r="1.2" fill="#fff" />
    </svg>
  {/if}
  <span class="msg">{@render children()}</span>
  {#if onclose}
    <button type="button" class="close" aria-label="Fermer" onclick={onclose}>
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  {/if}
</p>

<style>
  .toast {
    position: fixed;
    top: calc(16px + env(safe-area-inset-top, 0px));
    left: 50%;
    transform: translateX(-50%);
    z-index: 30;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 16px;
    width: max-content;
    max-width: min(640px, calc(100vw - 32px));
    margin: 0;
    padding: 12px 16px;
    border-radius: 16px;
    background: #fdf0e6;
    border: 2px solid #c04f0a;
    color: #7a3106;
    font-size: 16px;
    font-weight: 700;
    line-height: 1.35;
    box-shadow: 0 6px 20px rgb(4 7 60 / 0.2);
  }
  .toast.ok {
    background: #e8f5ec;
    border-color: #1f7a43;
    color: #14532d;
  }
  .icon {
    flex-shrink: 0;
  }
  .msg {
    flex: 1;
    min-width: 0;
  }
  .close {
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    margin: -8px -8px -8px 0;
    border: 0;
    border-radius: 22px;
    background: none;
    color: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .close:hover {
    background: rgb(4 7 60 / 0.08);
  }
  @media (max-width: 800px) {
    .toast {
      left: 16px;
      right: 16px;
      transform: none;
      width: auto;
      max-width: none;
      gap: 12px;
    }
  }
</style>
