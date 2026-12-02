import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CRENEAUX, PRATIQUES } from '@accmaps/shared';
import type { SessionGuard } from '../../auth/http.js';
import type { ParcoursService } from '../application/parcours-service.js';
import { DuplicateParcoursError, GpxError, ParcoursNotFoundError } from '../domain/errors.js';

export const MAX_GPX_BYTES = 10 * 1024 * 1024;

const metaSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire.').max(120, 'Nom trop long (120 max).'),
  pratique: z.enum(PRATIQUES),
  creneaux: z
    .array(z.enum(CRENEAUX))
    .max(CRENEAUX.length)
    .transform((c) => [...new Set(c)]),
});

/** Erreur de transport (requête mal formée) ; les erreurs métier sont traduites plus bas. */
class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

interface Upload {
  file: { content: Buffer; fileName: string };
  fields: Record<string, string>;
}

/** Lit un envoi multipart : un fichier `file` (obligatoire) et des champs texte. */
async function readUpload(req: FastifyRequest): Promise<Upload> {
  if (!req.isMultipart()) throw new HttpError(415, 'Envoi multipart/form-data attendu.');
  let content: Buffer | undefined;
  let fileName = 'parcours.gpx';
  const fields: Record<string, string> = {};
  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || content) {
          part.file.resume();
          continue;
        }
        content = await part.toBuffer(); // lève si la limite de taille est dépassée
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
  if (!content || content.length === 0) throw new HttpError(400, 'Aucun fichier GPX reçu.');
  return { file: { content, fileName }, fields };
}

function parseMeta(raw: string | undefined) {
  let json: unknown;
  try {
    json = JSON.parse(raw ?? '');
  } catch {
    throw new HttpError(400, 'Champ meta (JSON) manquant ou illisible.');
  }
  const meta = metaSchema.safeParse(json);
  if (!meta.success) {
    throw new HttpError(400, meta.error.issues[0]?.message ?? 'Informations invalides.');
  }
  return meta.data;
}

/**
 * Routes de la bibliothèque de parcours (espace admin) : traduit HTTP en appels au service et
 * les erreurs métier en codes de réponse.
 * Pas d'authentification pour l'instant : à protéger avec la connexion mappeur avant toute exposition publique.
 */
export async function parcoursRoutes(
  app: FastifyInstance,
  opts: { service: ParcoursService; guard: SessionGuard },
) {
  const { service, guard } = opts;
  // Toutes les routes de ce module sont réservées aux mappeurs connectés (avant la lecture du corps)
  app.addHook('onRequest', guard);
  await app.register(multipart, { limits: { fileSize: MAX_GPX_BYTES, files: 1, fields: 5 } });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.message, ...err.extra });
    }
    if (err instanceof GpxError) {
      return reply.code(422).send({ error: err.message, code: 'invalid_gpx' });
    }
    if (err instanceof DuplicateParcoursError) {
      return reply
        .code(409)
        .send({ error: err.message, code: 'duplicate', existingId: err.existing.id });
    }
    if (err instanceof ParcoursNotFoundError) {
      return reply.code(404).send({ error: err.message });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message });
    }
    app.log.error(err);
    return reply.code(500).send({ error: 'Erreur interne.' });
  });

  app.post('/api/admin/parcours/analyse', async (req) => {
    const { file } = await readUpload(req);
    return service.analyse(file);
  });

  app.get('/api/admin/parcours', async () => ({ parcours: service.list() }));

  app.get('/api/admin/parcours/:id', async (req) => {
    const id = z.coerce
      .number()
      .int()
      .positive()
      .safeParse((req.params as { id: string }).id);
    if (!id.success) throw new ParcoursNotFoundError();
    return service.get(id.data);
  });

  /** Crée un parcours : champ `meta` (JSON) + fichier `file`. */
  app.post('/api/admin/parcours', async (req, reply) => {
    const { file, fields } = await readUpload(req);
    const meta = parseMeta(fields.meta);
    return reply.code(201).send(await service.create(file, meta));
  });
}
