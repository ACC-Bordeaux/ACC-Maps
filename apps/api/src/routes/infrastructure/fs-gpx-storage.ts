import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { GpxStorage } from '../application/ports.js';
import { GpxFileMissingError } from '../domain/errors.js';

/** Stores GPX files on disk, one `<uuid>.gpx` file per route. */
export class FsGpxStorage implements GpxStorage {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = resolve(dir);
  }

  async save(content: Buffer): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const key = `${randomUUID()}.gpx`; // the original file name never ends up in a path
    await writeFile(resolve(this.dir, key), content, { flag: 'wx' });
    return key;
  }

  async read(key: string): Promise<Buffer> {
    try {
      return await readFile(resolve(this.dir, key));
    } catch (err) {
      if ((err as { code?: string }).code === 'ENOENT') throw new GpxFileMissingError();
      throw err;
    }
  }

  async remove(key: string): Promise<void> {
    await unlink(resolve(this.dir, key));
  }
}
