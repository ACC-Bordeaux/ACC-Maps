/** Business errors: they know nothing about HTTP or SQL. Messages are user-facing (French). */

/** Bad date, period or slot (e.g. a Tuesday for a Wednesday ride, a shift that is not whole weeks). */
export class InvalidGroupRideError extends Error {}

/** The route to assign is not in the library. */
export class GroupRideRouteNotFoundError extends Error {
  constructor() {
    super('Parcours introuvable.');
  }
}

/** The route belongs to another discipline than the calendar it is added to. */
export class RouteDisciplineMismatchError extends Error {
  constructor() {
    super('Ce parcours ne correspond pas à la pratique de ce calendrier.');
  }
}

/** A past group ride is history: it can no longer be changed. */
export class PastGroupRideError extends Error {
  constructor() {
    super('Cette sortie est passée : elle ne peut plus être modifiée.');
  }
}

/** Nothing is scheduled in this slot. */
export class GroupRideSlotEmptyError extends Error {
  constructor() {
    super('Aucun parcours dans ce créneau.');
  }
}

/** The date is beyond the planning horizon (current week + 12 months). */
export class BeyondPlanningHorizonError extends Error {
  constructor(limit: string) {
    super(`La planification est limitée à 12 mois : dernière date planifiable le ${limit}.`);
  }
}
