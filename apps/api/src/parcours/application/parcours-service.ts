import { createHash } from 'node:crypto';
import type { GpxAnalysis, Parcours, ParcoursMeta, ParcoursSummary } from '@accmaps/shared';
import { analyseGpx, simplify } from '../domain/gpx.js';
import { DuplicateParcoursError, ParcoursNotFoundError } from '../domain/errors.js';
import type { GpxStorage, ParcoursRepository } from './ports.js';

export interface GpxFile {
  content: Buffer;
  fileName: string;
}

export interface ParcoursService {
  /** Lit le GPX et renvoie les valeurs calculées + suggestions, sans rien enregistrer. */
  analyse(file: GpxFile): GpxAnalysis;
  create(file: GpxFile, meta: ParcoursMeta): Promise<Parcours>;
  list(): ParcoursSummary[];
  get(id: number): Parcours;
}

const THUMB_POINTS = 60;
const MAX_FILE_NAME = 255;

export function createParcoursService(deps: {
  repo: ParcoursRepository;
  storage: GpxStorage;
}): ParcoursService {
  const { repo, storage } = deps;

  const analyse = (file: GpxFile, defaultName: string) =>
    analyseGpx(file.content.toString('utf8'), file.fileName, defaultName);

  return {
    analyse: (file) => analyse(file, `Parcours ${String(repo.nextNumber()).padStart(3, '0')}`),

    async create(file, meta) {
      const analysis = analyse(file, '');

      const fileSha256 = createHash('sha256').update(file.content).digest('hex');
      const existing = repo.findByHash(fileSha256);
      if (existing) throw new DuplicateParcoursError(existing);

      const fileKey = await storage.save(file.content);
      try {
        return repo.create({
          meta,
          fileName: file.fileName.slice(0, MAX_FILE_NAME),
          fileKey,
          fileSha256,
          fileSize: file.content.length,
          analysis,
          thumb: simplify(analysis.track, THUMB_POINTS),
        });
      } catch (err) {
        await storage.remove(fileKey).catch(() => undefined); // pas de fichier orphelin si la base refuse
        throw err;
      }
    },

    list: () => repo.list(),

    get(id) {
      const parcours = repo.get(id);
      if (!parcours) throw new ParcoursNotFoundError();
      return parcours;
    },
  };
}
