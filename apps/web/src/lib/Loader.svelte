<script lang="ts">
  /**
   * « Parcours loop » loader (mock-up `docs/acc-parcours-chargement`). The block fades in after ~250 ms so
   * fast loads never flash it. `sombre` is for deep-blue backgrounds, `clair` for the light ones.
   */
  let {
    label,
    hint,
    variant = 'clair',
    fill = true,
  }: {
    label: string;
    hint?: string;
    variant?: 'sombre' | 'clair';
    /** Centre the block in the free space of its container (a flex column or a block with a height). */
    fill?: boolean;
  } = $props();

  const LOOP =
    'M52 33L73 44L81 49L91 60L96 82L102 96L126 99L134 111L143 127L159 136L174 152L182 171L187 180L204 188L223 180L241 180L259 186L266 170L264 155L271 134L274 127L258 110L247 100L236 83L240 56L232 34L230 17L207 21L185 24L168 22L150 14L132 14L117 15L99 16L81 18L64 19L48 25L46 26Z';
</script>

<div class="loader" class:fill class:sombre={variant === 'sombre'} role="status" aria-live="polite">
  <svg viewBox="0 0 320 200" width="144" height="90" aria-hidden="true">
    <path class="track" d={LOOP} fill="none" stroke-linejoin="round" />
    <path
      class="ride"
      d={LOOP}
      pathLength="100"
      fill="none"
      stroke-linejoin="round"
      stroke-linecap="round"
      stroke-dasharray="18 82"
    />
  </svg>
  <span class="label">{label}</span>
  {#if hint}<span class="hint">{hint}</span>{/if}
</div>

<style>
  .loader {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 48px 12px;
    text-align: center;
    color: var(--bleu-profond);
    animation: appear 0.4s ease-out 250ms both;
  }
  .loader.fill {
    flex: 1;
    min-height: 40vh;
  }
  .track {
    stroke: var(--bleu-clair);
    stroke-opacity: 0.45;
    stroke-width: 7;
  }
  .ride {
    stroke: var(--bleu-profond);
    stroke-width: 8;
    animation: ride 2.4s linear infinite;
  }
  .sombre {
    color: var(--blanc);
  }
  .sombre .track {
    stroke: var(--blanc);
    stroke-opacity: 0.14;
    stroke-width: 4;
  }
  .sombre .ride {
    stroke: var(--bleu-clair);
    stroke-width: 5;
  }
  .label {
    font-weight: 700;
    font-size: 16px;
  }
  .hint {
    font-size: 13px;
    line-height: 1.3;
    max-width: 260px;
  }
  @keyframes ride {
    from {
      stroke-dashoffset: 100;
    }
    to {
      stroke-dashoffset: 0;
    }
  }
  @keyframes appear {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .loader {
      animation: none;
    }
    .ride {
      animation: none;
    }
  }
</style>
