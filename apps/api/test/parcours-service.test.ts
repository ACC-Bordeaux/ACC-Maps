import { describe, expect, it } from 'vitest';
import type { Parcours } from '@accmaps/shared';
import type {
  GpxStorage,
  NewParcours,
  ParcoursRepository,
} from '../src/parcours/application/ports.js';
import { createParcoursService } from '../src/parcours/application/parcours-service.js';
import {
  DuplicateParcoursError,
  GpxError,
  ParcoursNotFoundError,
} from '../src/parcours/domain/errors.js';

/** Cas d'usage testés sans HTTP, sans SQLite ni disque : uniquement des doublures en mémoire. */
function setup(opts: { failCreate?: boolean } = {}) {
  const rows: Array<NewParcours & { id: number }> = [];
  const files = new Map<string, Buffer>();
  const repo: ParcoursRepository = {
    nextNumber: () => rows.length + 1,
    findByHash(sha) {
      const r = rows.find((x) => x.fileSha256 === sha);
      return r && { id: r.id, name: r.meta.name };
    },
    list: () => [],
    get: (id) => rows.find((r) => r.id === id) as unknown as Parcours | undefined,
    create(data) {
      if (opts.failCreate) throw new Error('base indisponible');
      const row = { ...data, id: rows.length + 1 };
      rows.push(row);
      return row as unknown as Parcours;
    },
  };
  let n = 0;
  const storage: GpxStorage = {
    async save(content) {
      const key = `k${++n}.gpx`;
      files.set(key, content);
      return key;
    },
    async remove(key) {
      files.delete(key);
    },
  };
  return { service: createParcoursService({ repo, storage }), rows, files };
}

const gpx = (extra = 0) => {
  const pts = Array.from({ length: 30 }, (_, i) => {
    const lat = (44.8 + i * 0.003 + extra * 0.1).toFixed(5);
    return `<trkpt lat="${lat}" lon="-0.58"><ele>${10 + (i % 5)}</ele></trkpt>`;
  }).join('');
  return Buffer.from(`<gpx><trk><trkseg>${pts}</trkseg></trk></gpx>`);
};
const meta = { name: 'Test', pratique: 'route' as const, creneaux: [] };

describe('ParcoursService', () => {
  it('analyse propose le nom suivant et ne stocke rien', () => {
    const { service, files } = setup();
    const a = service.analyse({ content: gpx(), fileName: 'a_gravel_x.gpx' });
    expect(a.suggestions).toMatchObject({ name: 'Parcours 001', pratique: 'gravel' });
    expect(files.size).toBe(0);
  });

  it('create stocke le fichier puis enregistre, avec miniature ≤ 60 points', async () => {
    const { service, rows, files } = setup();
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    expect(rows).toHaveLength(1);
    expect(files.size).toBe(1);
    expect(rows[0]!.fileKey).toBe([...files.keys()][0]);
    expect(rows[0]!.thumb.length).toBeLessThanOrEqual(60);
  });

  it('create refuse un doublon sans rien écrire', async () => {
    const { service, files } = setup();
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    await expect(
      service.create({ content: gpx(), fileName: 'b.gpx' }, meta),
    ).rejects.toBeInstanceOf(DuplicateParcoursError);
    expect(files.size).toBe(1);
  });

  it('create supprime le fichier si l’enregistrement échoue', async () => {
    const { service, files } = setup({ failCreate: true });
    await expect(service.create({ content: gpx(), fileName: 'a.gpx' }, meta)).rejects.toThrow(
      'base indisponible',
    );
    expect(files.size).toBe(0);
  });

  it('create propage GpxError avant tout stockage', async () => {
    const { service, files } = setup();
    await expect(
      service.create({ content: Buffer.from('<gpx/>'), fileName: 'a.gpx' }, meta),
    ).rejects.toBeInstanceOf(GpxError);
    expect(files.size).toBe(0);
  });

  it('get lève ParcoursNotFoundError', () => {
    expect(() => setup().service.get(42)).toThrow(ParcoursNotFoundError);
  });
});
