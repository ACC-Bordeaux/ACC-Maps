import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import type { Creneau, LatLon, Parcours, ParcoursSummary, Pratique, Relief } from '@accmaps/shared';
import { CRENEAUX, PRATIQUES } from '@accmaps/shared';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { analyseGpx, GpxError, simplify } from './gpx.js';

export const MAX_GPX_BYTES = 10 * 1024 * 1024;

const metaSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire.').max(120, 'Nom trop long (120 max).'),
  pratique: z.enum(PRATIQUES),
  creneaux: z
    .array(z.enum(CRENEAUX))
    .max(CRENEAUX.length)
    .transform((c) => [...new Set(c)]),
});

interface Upload {
  buffer: Buffer;
  fileName: string;
  fields: Record<string, string>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Lit un envoi multipart : un fichier `file` (obligatoire) et des champs texte. */
async function readUpload(req: FastifyRequest): Promise<Upload> {
  if (!req.isMultipart()) throw new HttpError(415, 'Envoi multipart/form-data attendu.');
  let buffer: Buffer | undefined;
  let fileName = 'parcours.gpx';
  const fields: Record<string, string> = {};
  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || buffer) {
          part.file.resume();
          continue;
        }
        buffer = await part.toBuffer(); // lève si la limite de taille est dépassée
        fileName = part.filename || fileName;
      } else if (typeof part.value === 'string') {
        fields[part.fieldname] = part.value;
      }
    }
  } catch (err) {
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new HttpError(413, 'Fichier trop volumineux (10 Mo maximum).', { code: 'too_large' });
    }
    throw err;
  }
  if (!buffer || buffer.length === 0) throw new HttpError(400, 'Aucun fichier GPX reçu.');
  return { buffer, fileName, fields };
}

function analyse(upload: Upload, defaultName: string) {
  try {
    return analyseGpx(upload.buffer.toString('utf8'), upload.fileName, defaultName);
  } catch (err) {
    if (err instanceof GpxError) throw new HttpError(422, err.message, { code: 'invalid_gpx' });
    throw err;
  }
}

function nextName(db: Db): string {
  const row = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'parcours'").get() as
    { seq: number } | undefined;
  return `Parcours ${String((row?.seq ?? 0) + 1).padStart(3, '0')}`;
}

interface Row {
  id: number;
  name: string;
  pratique: Pratique;
  creneaux: string;
  file_name: string;
  distance_m: number;
  elevation_gain_m: number | null;
  elevation_min_m: number | null;
  elevation_max_m: number | null;
  relief: Relief | null;
  outbound_direction: Parcours['outboundDirection'];
  is_loop: number;
  point_count: number;
  track: string;
  thumb: string;
  profile: string;
  created_at: string;
  updated_at: string;
}

const toSummary = (r: Row): ParcoursSummary => ({
  id: r.id,
  name: r.name,
  pratique: r.pratique,
  creneaux: JSON.parse(r.creneaux) as Creneau[],
  fileName: r.file_name,
  distanceM: r.distance_m,
  elevationGainM: r.elevation_gain_m,
  relief: r.relief,
  thumb: JSON.parse(r.thumb) as LatLon[],
  createdAt: r.created_at,
});

const toParcours = (r: Row): Parcours => ({
  ...toSummary(r),
  elevationMinM: r.elevation_min_m,
  elevationMaxM: r.elevation_max_m,
  outboundDirection: r.outbound_direction,
  isLoop: r.is_loop === 1,
  pointCount: r.point_count,
  track: JSON.parse(r.track) as LatLon[],
  profile: JSON.parse(r.profile) as Parcours['profile'],
  updatedAt: r.updated_at,
});

const LIST_COLUMNS =
  'id, name, pratique, creneaux, file_name, distance_m, elevation_gain_m, relief, thumb, created_at';

/**
 * Routes de la bibliothèque de parcours (espace admin).
 * Pas d'authentification pour l'instant : à protéger avec la connexion mappeur avant toute exposition publique.
 */
export async function parcoursRoutes(app: FastifyInstance, opts: { config: Config; db: Db }) {
  const { config, db } = opts;
  const gpxDir = resolve(config.GPX_DIR);
  await mkdir(gpxDir, { recursive: true });
  await app.register(multipart, { limits: { fileSize: MAX_GPX_BYTES, files: 1, fields: 5 } });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.message, ...err.extra });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message });
    }
    app.log.error(err);
    return reply.code(500).send({ error: 'Erreur interne.' });
  });

  /** Lit le GPX et renvoie les valeurs calculées + suggestions, sans rien enregistrer. */
  app.post('/api/admin/parcours/analyse', async (req) => {
    const upload = await readUpload(req);
    return analyse(upload, nextName(db));
  });

  app.get('/api/admin/parcours', async () => {
    const rows = db
      .prepare(`SELECT ${LIST_COLUMNS} FROM parcours ORDER BY created_at DESC, id DESC`)
      .all() as Row[];
    return { parcours: rows.map(toSummary) };
  });

  app.get('/api/admin/parcours/:id', async (req) => {
    const id = z.coerce
      .number()
      .int()
      .positive()
      .safeParse((req.params as { id: string }).id);
    const row = id.success
      ? (db.prepare('SELECT * FROM parcours WHERE id = ?').get(id.data) as Row | undefined)
      : undefined;
    if (!row) throw new HttpError(404, 'Parcours introuvable.');
    return toParcours(row);
  });

  /** Crée un parcours : champ `meta` (JSON) + fichier `file`. Le GPX est stocké tel quel sur disque. */
  app.post('/api/admin/parcours', async (req, reply) => {
    const upload = await readUpload(req);

    let metaJson: unknown;
    try {
      metaJson = JSON.parse(upload.fields.meta ?? '');
    } catch {
      throw new HttpError(400, 'Champ meta (JSON) manquant ou illisible.');
    }
    const meta = metaSchema.safeParse(metaJson);
    if (!meta.success) {
      throw new HttpError(400, meta.error.issues[0]?.message ?? 'Informations invalides.');
    }

    const a = analyse(upload, '');
    const sha = createHash('sha256').update(upload.buffer).digest('hex');
    const dup = db.prepare('SELECT id, name FROM parcours WHERE file_sha256 = ?').get(sha) as
      { id: number; name: string } | undefined;
    if (dup) {
      throw new HttpError(409, `Ce fichier est déjà au catalogue (« ${dup.name} »).`, {
        code: 'duplicate',
        existingId: dup.id,
      });
    }

    // Nom sur disque généré : le nom d'origine n'entre jamais dans un chemin
    const fileKey = `${randomUUID()}.gpx`;
    const path = resolve(gpxDir, fileKey);
    await writeFile(path, upload.buffer, { flag: 'wx' });
    try {
      const info = db
        .prepare(
          `INSERT INTO parcours (name, pratique, creneaux, file_name, file_key, file_sha256, file_size,
             distance_m, elevation_gain_m, elevation_min_m, elevation_max_m, relief, outbound_direction,
             is_loop, point_count, track, thumb, profile)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          meta.data.name,
          meta.data.pratique,
          JSON.stringify(meta.data.creneaux),
          upload.fileName.slice(0, 255),
          fileKey,
          sha,
          upload.buffer.length,
          a.distanceM,
          a.elevationGainM,
          a.elevationMinM,
          a.elevationMaxM,
          a.relief,
          a.outboundDirection,
          a.isLoop ? 1 : 0,
          a.pointCount,
          JSON.stringify(a.track),
          JSON.stringify(simplify(a.track, 60)),
          JSON.stringify(a.profile),
        );
      const row = db
        .prepare('SELECT * FROM parcours WHERE id = ?')
        .get(info.lastInsertRowid) as Row;
      return reply.code(201).send(toParcours(row));
    } catch (err) {
      await unlink(path).catch(() => undefined); // pas de fichier orphelin si la base refuse
      throw err;
    }
  });
}
