import { describe, expect, it } from 'vitest';
import type { Route } from '@accmaps/shared';
import type { GpxStorage, NewRoute, RouteRepository } from '../src/routes/application/ports.js';
import { createRouteService } from '../src/routes/application/route-service.js';
import {
  DuplicateRouteError,
  GpxError,
  GpxFileMissingError,
  GpxMismatchError,
  GpxPresentError,
  RouteNotFoundError,
} from '../src/routes/domain/errors.js';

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
    listPage: () => ({ routes: [], total: 0 }),
    listPublic: () => [],
    listWithoutTerrain: () => [],
    setTerrain: () => undefined,
    get: (id) => rows.find((r) => r.id === id) as unknown as Route | undefined,
    create(data) {
      if (opts.failCreate) throw new Error('database unavailable');
      const row = { ...data, id: rows.length + 1 };
      rows.push(row);
      return row as unknown as Route;
    },
    update(id, meta) {
      const row = rows.find((r) => r.id === id);
      if (!row) return undefined;
      row.meta = meta;
      return { ...row, ...meta } as unknown as Route;
    },
    remove(id) {
      const i = rows.findIndex((r) => r.id === id);
      return i < 0 ? undefined : rows.splice(i, 1)[0]!.fileKey;
    },
    getFile(id) {
      const row = rows.find((r) => r.id === id);
      return row && { fileKey: row.fileKey, fileName: row.fileName, fileSha256: row.fileSha256 };
    },
  };
  let n = 0;
  const storage: GpxStorage = {
    async save(content) {
      const key = `k${++n}.gpx`;
      files.set(key, content);
      return key;
    },
    async read(key) {
      const content = files.get(key);
      if (!content) throw new GpxFileMissingError();
      return content;
    },
    async remove(key) {
      files.delete(key);
    },
    async exists(key) {
      return files.has(key);
    },
    async write(key, content) {
      files.set(key, content);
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

  it('update changes the information only, never the file or the track', async () => {
    const { service, rows, files } = setup();
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    const before = { key: rows[0]!.fileKey, track: rows[0]!.analysis.track };
    service.update(1, { name: 'Renamed', discipline: 'mtb', slots: ['sat_long'] });
    expect(rows[0]!.meta).toEqual({ name: 'Renamed', discipline: 'mtb', slots: ['sat_long'] });
    expect(rows[0]!.fileKey).toBe(before.key);
    expect(rows[0]!.analysis.track).toBe(before.track);
    expect(files.size).toBe(1);
  });

  it('update throws RouteNotFoundError for an unknown route', () => {
    expect(() => setup().service.update(42, meta)).toThrow(RouteNotFoundError);
  });

  it('delete removes the route and its file', async () => {
    const { service, rows, files } = setup();
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    await service.delete(1);
    expect(rows).toHaveLength(0);
    expect(files.size).toBe(0);
  });

  it('delete still succeeds when the file cannot be removed', async () => {
    const t = setup();
    await t.service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    t.files.clear();
    await expect(t.service.delete(1)).resolves.toBeUndefined();
    expect(t.rows).toHaveLength(0);
  });

  it('delete throws RouteNotFoundError for an unknown route', async () => {
    await expect(setup().service.delete(42)).rejects.toBeInstanceOf(RouteNotFoundError);
  });

  it('getGpx returns the original bytes and name', async () => {
    const { service } = setup();
    const content = gpx();
    await service.create({ content, fileName: 'my ride.gpx' }, meta);
    const out = await service.getGpx(1);
    expect(out.fileName).toBe('my ride.gpx');
    expect(out.content.equals(content)).toBe(true);
  });

  it('getGpx throws when the route or its file is missing', async () => {
    const { service, files } = setup();
    await expect(service.getGpx(42)).rejects.toBeInstanceOf(RouteNotFoundError);
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    files.clear();
    await expect(service.getGpx(1)).rejects.toBeInstanceOf(GpxFileMissingError);
  });

  it('detail says whether the GPX file is still there', async () => {
    const { service, files } = setup();
    await service.create({ content: gpx(), fileName: 'a.gpx' }, meta);
    expect((await service.detail(1)).gpxMissing).toBe(false);
    files.clear();
    expect((await service.detail(1)).gpxMissing).toBe(true);
    await expect(service.detail(42)).rejects.toBeInstanceOf(RouteNotFoundError);
  });

  it('restoreGpx puts the same file back, and only that file', async () => {
    const { service, files } = setup();
    const content = gpx();
    await service.create({ content, fileName: 'a.gpx' }, meta);
    await expect(service.restoreGpx(1, content)).rejects.toBeInstanceOf(GpxPresentError);
    files.clear();
    await expect(service.restoreGpx(1, gpx(1))).rejects.toBeInstanceOf(GpxMismatchError);
    expect((await service.detail(1)).gpxMissing).toBe(true);
    await service.restoreGpx(1, content);
    expect((await service.detail(1)).gpxMissing).toBe(false);
    expect((await service.getGpx(1)).content.equals(content)).toBe(true);
    await expect(service.restoreGpx(42, content)).rejects.toBeInstanceOf(RouteNotFoundError);
  });

  it('get throws RouteNotFoundError', () => {
    expect(() => setup().service.get(42)).toThrow(RouteNotFoundError);
  });
});
