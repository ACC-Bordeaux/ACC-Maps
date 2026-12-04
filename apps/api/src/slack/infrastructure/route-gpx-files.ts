import { renameGpx } from '../../routes/domain/gpx-name.js';
import type { Db } from '../../db.js';
import type { FsGpxStorage } from '../../routes/infrastructure/fs-gpx-storage.js';
import type { AttachmentRequest, RouteGpxFiles, SlackAttachment } from '../application/ports.js';

interface Row {
  id: number;
  file_key: string;
}

/** Reads the GPX files of routes: content read from the disk, name chosen by the caller. */
export class SqliteRouteGpxFiles implements RouteGpxFiles {
  constructor(
    private readonly db: Db,
    private readonly storage: Pick<FsGpxStorage, 'read'>,
  ) {}

  async forRoutes(requests: AttachmentRequest[]) {
    const attachments: SlackAttachment[] = [];
    const missing: number[] = [];
    if (requests.length === 0) return { attachments, missing };
    const routeIds = requests.map((r) => r.routeId);
    const rows = this.db
      .prepare(`SELECT id, file_key FROM routes WHERE id IN (${routeIds.map(() => '?').join(',')})`)
      .all(...routeIds) as Row[];
    const keys = new Map(rows.map((r) => [r.id, r.file_key]));
    for (const { routeId, filename } of requests) {
      try {
        const key = keys.get(routeId);
        if (!key) throw new Error('unknown route');
        const content = await this.storage.read(key);
        attachments.push({ filename, content: withInternalName(content, filename) });
      } catch {
        missing.push(routeId); // gone from the disk (see the GPX files check): announce without it
      }
    }
    return { attachments, missing };
  }
}

/** The GPX named like its file (what Garmin shows); the original bytes when it cannot be rewritten. */
function withInternalName(content: Buffer, filename: string): Buffer {
  try {
    return renameGpx(content, filename.replace(/\.gpx$/i, ''));
  } catch {
    return content;
  }
}
