import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { GpxStorage } from '../application/ports.js';

/** Stocke les GPX sur disque, un fichier `<uuid>.gpx` par parcours. */
export class FsGpxStorage implements GpxStorage {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = resolve(dir);
  }

  async save(content: Buffer): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const key = `${randomUUID()}.gpx`; // le nom d'origine n'entre jamais dans un chemin
    await writeFile(resolve(this.dir, key), content, { flag: 'wx' });
    return key;
  }

  async remove(key: string): Promise<void> {
    await unlink(resolve(this.dir, key));
  }
}
