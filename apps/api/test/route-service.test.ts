import { describe, expect, it } from 'vitest';
import type { Route } from '@accmaps/shared';
import type { GpxStorage, NewRoute, RouteRepository } from '../src/routes/application/ports.js';
import { createRouteService } from '../src/routes/application/route-service.js';
import { DuplicateRouteError, GpxError, RouteNotFoundError } from '../src/routes/domain/errors.js';

/** Use cases tested without HTTP, SQLite or disk: in-memory fakes only. */
function setup(opts: { failCreate?: boolean } = {}) {
  const rows: Array<NewRoute & { id: number }> = [];
  const files = new Map<string, Buffer>();
  const repo: RouteRepository = {
    nextNumber: () => rows.length + 1,
    findByHash(sha) {
      const r = rows.find((x) => x.fileSha256 === sha);
      return r && { id: r.id, name: r.meta.name };
    },
    list: () => [],
    get: (id) => rows.find((r) => r.id === id) as unknown as Route | undefined,
    create(data) {
      if (opts.failCreate) throw new Error('database unavailable');
      const row = { ...data, id: rows.length + 1 };
      rows.push(row);
      return row as unknown as Route;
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
  return { service: createRouteService({ repo, storage }), rows, files };
}

const gpx = (extra = 0) => {
  const pts = Array.from({ length: 30 }, (_, i) => {
    const lat = (44.8 + i * 0.003 + extra * 0.1).toFixed(5);
    return `<trkpt lat="${lat}" lon="-0.58"><ele>${10 + (i % 5)}</ele></trkpt>`;
  }).join('');
  return Buffer.from(`<gpx><trk><trkseg>${pts}</trkseg></trk></gpx>`);
};
const meta = { name: 'Test', discipline: 'road' as const, slots: [] };

describe('RouteService', () => {
  it('analyse suggests the next name and stores nothing', () => {
    const { service, files } = setup();
    const a = service.analyse({ content: gpx(), fileName: 'a_gravel_x.gpx' });
    expect(a.suggestions).toMatchObject({ name: 'Parcours 001', discipline: 'gravel' });
    expect(files.size).toBe(0);
  });

  it('create stores the file then saves, with a thumbnail of at most 60 points', async () => {
    const { service, rows, files } = setup();
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    expect(rows).toHaveLength(1);
    expect(files.size).toBe(1);
    expect(rows[0]!.fileKey).toBe([...files.keys()][0]);
    expect(rows[0]!.thumb.length).toBeLessThanOrEqual(60);
  });

  it('create rejects a duplicate without writing anything', async () => {
    const { service, files } = setup();
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    await expect(
      service.create({ content: gpx(), fileName: 'b.gpx' }, meta),
    ).rejects.toBeInstanceOf(DuplicateRouteError);
    expect(files.size).toBe(1);
  });

  it('create removes the file when saving fails', async () => {
    const { service, files } = setup({ failCreate: true });
    await expect(service.create({ content: gpx(), fileName: 'a.gpx' }, meta)).rejects.toThrow(
      'database unavailable',
    );
    expect(files.size).toBe(0);
  });

  it('create propagates GpxError before any storage', async () => {
    const { service, files } = setup();
    await expect(
      service.create({ content: Buffer.from('<gpx/>'), fileName: 'a.gpx' }, meta),
    ).rejects.toBeInstanceOf(GpxError);
    expect(files.size).toBe(0);
  });

  it('get throws RouteNotFoundError', () => {
    expect(() => setup().service.get(42)).toThrow(RouteNotFoundError);
  });
});
