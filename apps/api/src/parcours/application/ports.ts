import type { GpxAnalysis, Parcours, ParcoursSummary } from '@accmaps/shared';
import type { ParcoursMeta } from '@accmaps/shared';

/** Ports : ce dont les cas d'usage ont besoin, implémentés par la couche infrastructure. */

export interface NewParcours {
  meta: ParcoursMeta;
  fileName: string;
  fileKey: string;
  fileSha256: string;
  fileSize: number;
  analysis: GpxAnalysis;
  /** Miniature du tracé pour la liste */
  thumb: GpxAnalysis['track'];
}

export interface ParcoursRepository {
  /** Numéro que recevra le prochain parcours (sert à proposer « Parcours 007 ») */
  nextNumber(): number;
  findByHash(sha256: string): { id: number; name: string } | undefined;
  list(): ParcoursSummary[];
  get(id: number): Parcours | undefined;
  create(data: NewParcours): Parcours;
}

export interface GpxStorage {
  /** Enregistre le fichier tel quel et renvoie sa clé de stockage (générée, jamais issue de l'utilisateur). */
  save(content: Buffer): Promise<string>;
  remove(key: string): Promise<void>;
}
