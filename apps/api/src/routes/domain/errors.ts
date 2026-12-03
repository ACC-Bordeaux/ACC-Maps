/** Business errors: they know nothing about HTTP, SQL or the disk. Messages are user-facing (French). */

/** The file is not a usable GPX. */
export class GpxError extends Error {}

/** A route with exactly the same file is already in the library. */
export class DuplicateRouteError extends Error {
  constructor(readonly existing: { id: number; name: string }) {
    super(`Ce fichier est déjà au catalogue (« ${existing.name} »).`);
  }
}

export class RouteNotFoundError extends Error {
  constructor() {
    super('Parcours introuvable.');
  }
}

/** The route exists in the database but its GPX file is missing from the disk. */
export class GpxFileMissingError extends Error {
  constructor() {
    super('Fichier GPX introuvable.');
  }
}

/** The route is scheduled in a group ride: take it off the planning before deleting it. */
export class RouteInUseError extends Error {
  constructor() {
    super(
      'Ce parcours est programmé dans une sortie : retirez-le de la planification avant de le supprimer.',
    );
  }
}
