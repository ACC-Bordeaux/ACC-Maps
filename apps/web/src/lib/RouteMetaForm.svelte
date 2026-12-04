<script lang="ts">
  import type { Discipline, Slot } from '@accmaps/shared';
  import { DISCIPLINE_LABELS, SLOTS, SLOT_LABELS } from '@accmaps/shared';
  import { ENABLED_DISCIPLINES } from './disciplines.js';

  /** The information a mapper enters for members: name, discipline and suitable ride slots. */
  let {
    name = $bindable(),
    discipline = $bindable(),
    slots = $bindable(),
    suggested = [],
    hint = '',
    nameMissing = false,
    disabled = false,
    lockedDiscipline,
  }: {
    name: string;
    discipline: Discipline;
    slots: Slot[];
    /** Slots suggested from the distance (announced to screen readers) */
    suggested?: Slot[];
    /** Text shown next to the slots legend, e.g. "(suggéré d'après la distance, modifiable)" */
    hint?: string;
    nameMissing?: boolean;
    disabled?: boolean;
    /** Fixes the discipline (e.g. a route created for one discipline's calendar): the other choices are off. */
    lockedDiscipline?: Discipline;
  } = $props();
</script>

<fieldset {disabled}>
  <div class="field">
    <label for="name">Nom du parcours</label>
    <input
      id="name"
      bind:value={name}
      maxlength="120"
      aria-invalid={nameMissing}
      aria-describedby={nameMissing ? 'name-err' : undefined}
      class:dashed={nameMissing}
    />
    {#if nameMissing}<span id="name-err" class="error">Le nom est obligatoire.</span>{/if}
  </div>

  <fieldset class="choices">
    <legend>Pratique</legend>
    <div class="row disciplines">
      {#each ENABLED_DISCIPLINES as d (d)}
        <label
          class="chip"
          class:on={discipline === d}
          class:off={lockedDiscipline && d !== lockedDiscipline}
        >
          <input
            type="radio"
            name="discipline"
            value={d}
            bind:group={discipline}
            disabled={lockedDiscipline !== undefined}
          />
          {DISCIPLINE_LABELS[d]}
        </label>
      {/each}
    </div>
    {#if lockedDiscipline}
      <span class="muted">
        Imposée par le calendrier de planification en cours ({DISCIPLINE_LABELS[lockedDiscipline]}).
      </span>
    {/if}
  </fieldset>

  <fieldset class="choices">
    <legend>
      Convient pour {#if hint}<span class="muted">{hint}</span>{/if}
    </legend>
    <div class="row">
      {#each SLOTS as c (c)}
        <label class="chip slot slot-{c}" class:on={slots.includes(c)}>
          <input type="checkbox" value={c} bind:group={slots} />
          {SLOT_LABELS[c]}{#if suggested.includes(c)}<span class="sr-only"> (suggéré)</span>{/if}
        </label>
      {/each}
    </div>
    {#if !disabled && slots.length === 0}
      <span class="muted">Aucun créneau : le parcours sera « hors catégorie ».</span>
    {/if}
  </fieldset>
</fieldset>

<style>
  .chip.off {
    opacity: 0.4;
    cursor: not-allowed;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  fieldset.choices {
    gap: 8px;
  }
  legend {
    font-size: 13px;
    font-weight: 700;
    margin-bottom: 8px;
    padding: 0;
  }
  legend .muted {
    font-weight: 400;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field label {
    font-size: 13px;
    font-weight: 700;
  }
  input#name {
    height: 44px;
    box-sizing: border-box;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    padding: 0 12px;
    font: inherit;
    font-size: 15px;
    color: inherit;
  }
  input#name.dashed {
    border: 1.5px dashed var(--bleu-profond);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    box-sizing: border-box;
    padding: 0 14px;
    border-radius: 20px;
    border: 1px solid var(--bleu-clair);
    font-size: 14px;
    cursor: pointer;
  }
  .chip.on {
    border: 2px solid var(--bleu-profond);
    padding: 0 13px;
    font-weight: 700;
  }
  .chip:has(:focus-visible) {
    outline: 3px solid var(--bleu-clair);
    outline-offset: 2px;
  }
  /* Mobile: Pratique on three columns, slots on two; the slot chips keep their colour code */
  @media (max-width: 800px) {
    .row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .row.disciplines {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .chip {
      min-height: 44px;
      justify-content: center;
    }
    .row:not(.disciplines) .chip {
      justify-content: flex-start;
    }
    .chip.slot::before {
      content: '';
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--slot-border);
      flex-shrink: 0;
    }
    .chip.slot.on {
      background: var(--slot-bg);
      color: var(--slot-fg);
      border-color: var(--slot-border);
      border-width: 1.5px;
      padding: 0 14px;
    }
    .chip.slot.on::before {
      display: none;
    }
    input#name {
      font-size: 16px;
    }
  }
</style>
