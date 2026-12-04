import type { Discipline } from '@accmaps/shared';

/**
 * Disciplines offered in the interface. The MVP handles road only: gravel and MTB stay in the API
 * contract (`DISCIPLINES` in `@accmaps/shared`) but are hidden here. Add them back to enable them.
 */
export const ENABLED_DISCIPLINES: readonly Discipline[] = ['road'];
