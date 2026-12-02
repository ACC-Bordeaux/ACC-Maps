<script lang="ts">
  import type { Direction, Relief } from '@accmaps/shared';
  import { DIRECTION_LABELS, RELIEF_LABELS } from '@accmaps/shared';
  import { formatKm, formatMeters } from './format.js';

  /** The four values computed from the GPX file (nothing to type in). */
  let {
    distanceM,
    elevationGainM,
    relief,
    outboundDirection,
  }: {
    distanceM: number;
    elevationGainM: number | null;
    relief: Relief | null;
    outboundDirection: Direction;
  } = $props();
</script>

<dl class="stats">
  <div>
    <dt>Distance</dt>
    <dd>{formatKm(distanceM)}</dd>
  </div>
  <div>
    <dt>Dénivelé +</dt>
    <dd>{formatMeters(elevationGainM)}</dd>
  </div>
  <div>
    <dt>Relief</dt>
    <dd>{relief ? RELIEF_LABELS[relief] : '—'}</dd>
  </div>
  <div>
    <dt>Sens de l'aller</dt>
    <dd>{DIRECTION_LABELS[outboundDirection]}</dd>
  </div>
</dl>

<style>
  .stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 10px;
    margin: 0;
  }
  .stats div {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--voile);
  }
  dt {
    font-size: 12px;
  }
  dd {
    margin: 2px 0 0;
    font-weight: 700;
    font-size: 18px;
  }
</style>
