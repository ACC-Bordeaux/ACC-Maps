<script lang="ts">
  import type { Slot } from '@accmaps/shared';
  import { SLOT_LABELS } from '@accmaps/shared';

  let { slot, label }: { slot: Slot; label?: string } = $props();
</script>

<span class="tag slot slot-{slot}">{label ?? SLOT_LABELS[slot]}</span>

<style>
  .tag {
    display: inline-block;
    margin: 0 4px 2px 0;
    font-size: 12px;
    font-weight: 700;
    padding: 1.5px 8px;
    border-radius: 10px;
    background: var(--slot-bg);
    color: var(--slot-fg);
    border: 1.5px var(--slot-line, solid) var(--slot-border);
    white-space: nowrap;
  }
</style>
