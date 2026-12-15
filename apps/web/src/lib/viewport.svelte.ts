import { MediaQuery } from 'svelte/reactivity';

/**
 * The desktop layout (side column, wide pages) starts at 1024 px; below it the mobile layout stays as is.
 * Pages render the same components and keep the same state and URL: only the layout changes.
 */
export const desktop = new MediaQuery('min-width: 1024px');

/** The admin space switches to its mobile layout (top bar, tab bar, cards) at 800 px. */
export const adminMobile = new MediaQuery('max-width: 800px');
