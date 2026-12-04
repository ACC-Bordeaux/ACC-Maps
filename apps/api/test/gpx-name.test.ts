import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyseGpx } from '../src/routes/domain/gpx.js';
import { renameGpx } from '../src/routes/domain/gpx-name.js';

const names = (xml: string) => [...xml.matchAll(/<name>([^<]*)<\/name>/g)].map((m) => m[1]);
const pts = (xml: string) => (xml.match(/<trkpt /g) ?? []).length;

describe('renameGpx', () => {
  const trk = (inner: string) =>
    `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">${inner}</gpx>`;
  const seg = '<trkseg><trkpt lat="44.8" lon="-0.6"><ele>10</ele></trkpt></trkseg>';

  it('replaces the metadata and track names', () => {
    const out = renameGpx(
      trk(`<metadata><name>Vieux</name></metadata><trk><name>Vieux</name>${seg}</trk>`),
      'ACC_05122026_long',
    ).toString();
    expect(names(out)).toEqual(['ACC_05122026_long', 'ACC_05122026_long']);
    expect(out).toContain('lat="44.8"');
  });

  it('adds the names a file lacks, metadata first', () => {
    const out = renameGpx(trk(`<trk>${seg}</trk>`), 'ACC_05122026_court').toString();
    expect(names(out)).toEqual(['ACC_05122026_court', 'ACC_05122026_court']);
    expect(out.indexOf('<metadata>')).toBeLessThan(out.indexOf('<trk>'));
  });

  it('names routes (<rte>) too and escapes special characters', () => {
    const out = renameGpx(
      trk('<rte><rtept lat="1" lon="2"></rtept></rte>'),
      'A & B <1>',
    ).toString();
    expect(names(out)).toEqual(['A &amp; B &lt;1&gt;', 'A &amp; B &lt;1&gt;']);
  });

  it('rejects what is not a GPX file', () => {
    expect(() => renameGpx('<html></html>', 'x')).toThrow();
  });

  it('keeps every point of a real club file and the file stays readable by the importer', () => {
    const dir = join(import.meta.dirname, '../../../data-dev/gpx');
    const file = readdirSync(dir).find((f) => f.endsWith('.gpx'));
    if (!file) return; // no dev data in this checkout
    const xml = readFileSync(join(dir, file), 'utf8');
    const out = renameGpx(xml, 'ACC_06122026_long').toString();
    expect(pts(out)).toBe(pts(xml));
    expect(names(out).every((n) => n === 'ACC_06122026_long')).toBe(true);
    const before = analyseGpx(xml, 'a.gpx', 'x');
    const after = analyseGpx(out, 'a.gpx', 'x');
    expect(after.distanceM).toBeCloseTo(before.distanceM, 3);
    expect(after.pointCount).toBe(before.pointCount);
  });
});
