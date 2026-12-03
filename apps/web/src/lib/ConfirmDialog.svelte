<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * Modal confirmation built on the native <dialog>: the browser traps focus inside, closes on Escape,
   * dims the page and restores focus to the button that opened it. Escape and a click outside are
   * ignored while `busy` (an action is running).
   */
  let {
    open = $bindable(false),
    title,
    confirmLabel,
    busyLabel = 'Veuillez patienter…',
    busy = false,
    confirmDisabled = false,
    danger = false,
    onconfirm,
    children,
  }: {
    open: boolean;
    title: string;
    confirmLabel: string;
    busyLabel?: string;
    busy?: boolean;
    /** Disables the confirm button (a form in the dialog is not valid yet) */
    confirmDisabled?: boolean;
    /** Red confirm button, for an irreversible action */
    danger?: boolean;
    onconfirm: () => void;
    children: Snippet;
  } = $props();

  const uid = $props.id();
  let dialog = $state<HTMLDialogElement | null>(null);

  // Keep the native dialog in sync with `open`
  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<!-- A click on the backdrop targets the <dialog> itself; keyboard users have Escape and the Cancel button -->
<dialog
  bind:this={dialog}
  aria-labelledby="{uid}-title"
  onclose={() => (open = false)}
  oncancel={(e) => {
    if (busy) e.preventDefault();
  }}
  onclick={(e) => {
    if (e.target === dialog && !busy) open = false;
  }}
>
  <div class="panel">
    <h2 id="{uid}-title">{title}</h2>
    <div class="body">{@render children()}</div>
    <div class="actions">
      <button type="button" class="btn ghost" onclick={() => (open = false)} disabled={busy}>
        Annuler
      </button>
      <button
        type="button"
        class="btn"
        class:destructive={danger}
        onclick={onconfirm}
        disabled={busy || confirmDisabled}
      >
        {busy ? busyLabel : confirmLabel}
      </button>
    </div>
  </div>
</dialog>

<style>
  dialog {
    border: 2px solid var(--bleu-profond);
    border-radius: 16px;
    padding: 0;
    width: min(580px, calc(100vw - 32px));
    color: var(--bleu-profond);
    background: #fff;
    overscroll-behavior: contain;
  }
  dialog::backdrop {
    background: rgb(4 7 60 / 0.6);
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 22px;
  }
  h2 {
    margin: 0;
    font-size: 18px;
    overflow-wrap: anywhere;
  }
  .body {
    font-size: 14px;
    line-height: 1.35;
  }
  /* Irreversible action: red, the one place where the charter allows it */
  .destructive {
    background: #b3261e;
    border-color: #b3261e;
    color: #fff;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
  /* Phone: the title and the buttons stay in view, only the body scrolls */
  @media (max-width: 800px) {
    dialog[open] {
      display: flex;
      max-height: calc(100dvh - 32px);
    }
    .panel {
      flex: 1;
      min-height: 0;
      box-sizing: border-box;
      width: 100%;
    }
    .body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
    }
    .actions {
      flex-shrink: 0;
      padding-top: 14px;
      border-top: 1px solid var(--voile);
    }
  }
</style>
