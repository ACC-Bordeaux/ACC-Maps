/** Erreurs métier : ne connaissent ni HTTP, ni SQL, ni le disque. */

/** Le fichier n'est pas un GPX exploitable. */
export class GpxError extends Error {}

/** Un parcours avec exactement le même fichier est déjà au catalogue. */
export class DuplicateParcoursError extends Error {
  constructor(readonly existing: { id: number; name: string }) {
    super(`Ce fichier est déjà au catalogue (« ${existing.name} »).`);
  }
}

export class ParcoursNotFoundError extends Error {
  constructor() {
    super('Parcours introuvable.');
  }
}
