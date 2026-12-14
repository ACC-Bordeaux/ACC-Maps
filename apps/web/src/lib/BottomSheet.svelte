<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    open,
    title,
    onclose,
    children,
    footer,
  }: {
    open: boolean;
    title: string;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
  } = $props();

  let dialog: HTMLDialogElement;

  // A native modal <dialog>: focus trap, Escape and inert background come for free
  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="sheet-title"
  {onclose}
  onclick={(e) => {
    if (e.target === dialog) onclose(); // click on the dimmed backdrop
  }}
>
  <div class="sheet">
    <div class="handle" aria-hidden="true"></div>
    <div class="head">
      <h2 id="sheet-title">{title}</h2>
      <button type="button" class="close" aria-label="Fermer" onclick={onclose}>
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
    <div class="body">{@render children()}</div>
    {#if footer}<div class="foot">{@render footer()}</div>{/if}
  </div>
</dialog>

<style>
  dialog {
    border: 0;
    padding: 0;
    margin: auto 0 0;
    width: 100%;
    max-width: 100%;
    max-height: 92dvh;
    background: transparent;
    color: var(--bleu-profond);
  }
  dialog::backdrop {
    background: rgba(4, 7, 60, 0.55);
  }
  .sheet {
    display: flex;
    flex-direction: column;
    max-height: 92dvh;
    margin: 0 auto;
    max-width: 640px;
    background: #fff;
    border-radius: 20px 20px 0 0;
  }
  .handle {
    width: 40px;
    height: 4px;
    border-radius: 2px;
    background: var(--bleu-clair);
    margin: 10px auto 0;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 16px 12px;
    border-bottom: 1px solid var(--voile);
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  .close {
    width: 44px;
    height: 44px;
    border-radius: 22px;
    border: 0;
    background: var(--voile);
    color: inherit;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .body {
    overflow-y: auto;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }
  .foot {
    display: flex;
    gap: 12px;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--voile);
  }
</style>
