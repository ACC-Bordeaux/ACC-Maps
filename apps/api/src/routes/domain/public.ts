import type { PublicRouteSummary, RouteSummary } from '@accmaps/shared';

/**
 * A route as members see it. Explicit on purpose: the stored file name and anything added to the admin
 * types later stay out of the member API until someone decides to expose it.
 */
export const toPublicSummary = (
  r: RouteSummary,
  outboundDirection: PublicRouteSummary['outboundDirection'],
): PublicRouteSummary => ({
  id: r.id,
  name: r.name,
  discipline: r.discipline,
  slots: r.slots,
  distanceM: r.distanceM,
  elevationGainM: r.elevationGainM,
  relief: r.relief,
  outboundDirection,
  thumb: r.thumb,
  createdAt: r.createdAt,
});
