import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { DISCIPLINES, SLOTS } from '@accmaps/shared';
import type { SessionGuard } from '../../auth/http.js';
import type { RouteService } from '../application/route-service.js';
import {
  DuplicateRouteError,
  GpxError,
  GpxFileMissingError,
  GpxMismatchError,
  GpxPresentError,
  RouteInUseError,
  RouteNotFoundError,
} from '../domain/errors.js';

export const MAX_GPX_BYTES = 10 * 1024 * 1024;

const metaSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est obligatoire.').max(120, 'Nom trop long (120 max).'),
  discipline: z.enum(DISCIPLINES),
  slots: z
    .array(z.enum(SLOTS))
    .max(SLOTS.length)
    .transform((c) => [...new Set(c)]),
});

/** Transport error (malformed request); business errors are translated further down. */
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

/** Reads a multipart upload: one `file` (required) and text fields. */
async function readUpload(req: FastifyRequest): Promise<Upload> {
  if (!req.isMultipart()) throw new HttpError(415, 'Envoi multipart/form-data attendu.');
  let content: Buffer | undefined;
  let fileName = 'route.gpx';
  const fields: Record<string, string> = {};
  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || content) {
          part.file.resume();
          continue;
        }
        content = await part.toBuffer(); // throws when the size limit is exceeded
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

/** Parses the `:id` path parameter; anything that is not a positive integer is simply "not found". */
function parseId(req: FastifyRequest): number {
  const id = z.coerce
    .number()
    .int()
    .positive()
    .safeParse((req.params as { id: string }).id);
  if (!id.success) throw new RouteNotFoundError();
  return id.data;
}

/** Replaces path separators, quotes and control characters (no regex on control characters: lint-clean). */
function sanitiseFileName(name: string): string {
  return [...name]
    .map((c) => {
      const code = c.charCodeAt(0);
      return code < 32 || code === 127 || c === '/' || c === '\\' || c === '"' ? '_' : c;
    })
    .join('')
    .trim();
}

/**
 * Content-Disposition for the download. The stored name comes from the uploader, so it is sanitised:
 * an ASCII fallback for old clients plus an RFC 5987 UTF-8 name (accents survive).
 */
export function contentDisposition(fileName: string): string {
  const base = sanitiseFileName(fileName) || 'route.gpx';
  // NFC: macOS file names are decomposed (a + combining accent), which would download as "a%CC%80"
  const named = (/\.gpx$/i.test(base) ? base : `${base}.gpx`).normalize('NFC');
  const ascii = named
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._ -]/g, '_');
  const utf8 = encodeURIComponent(named).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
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

/** Validates an already-parsed JSON body (PATCH). */
function parseMetaBody(body: unknown) {
  const meta = metaSchema.safeParse(body);
  if (!meta.success) {
    throw new HttpError(400, meta.error.issues[0]?.message ?? 'Informations invalides.');
  }
  return meta.data;
}

/**
 * Endpoints of the route library (admin area): translates HTTP into service calls and business
 * errors into response codes. Error messages are user-facing, hence French.
 * Every endpoint requires a signed-in mapper (session guard).
 */
export async function routeEndpoints(
  app: FastifyInstance,
  opts: { service: RouteService; guard: SessionGuard },
) {
  const { service, guard } = opts;
  // All endpoints of this module are reserved for signed-in mappers (before the body is read)
  app.addHook('onRequest', guard);
  await app.register(multipart, { limits: { fileSize: MAX_GPX_BYTES, files: 1, fields: 5 } });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.message, ...err.extra });
    }
    if (err instanceof GpxError) {
      return reply.code(422).send({ error: err.message, code: 'invalid_gpx' });
    }
    if (err instanceof DuplicateRouteError) {
      return reply.code(409).send({
        error: err.message,
        code: 'duplicate',
        existingId: err.existing.id,
        existingName: err.existing.name,
      });
    }
    if (err instanceof RouteInUseError) {
      return reply.code(409).send({ error: err.message, code: 'route_in_use' });
    }
    if (err instanceof RouteNotFoundError) {
      return reply.code(404).send({ error: err.message });
    }
    if (err instanceof GpxMismatchError) {
      return reply.code(422).send({ error: err.message, code: 'gpx_mismatch' });
    }
    if (err instanceof GpxPresentError) {
      return reply.code(409).send({ error: err.message, code: 'gpx_present' });
    }
    if (err instanceof GpxFileMissingError) {
      return reply.code(404).send({ error: err.message, code: 'gpx_missing' });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message });
    }
    app.log.error(err);
    return reply.code(500).send({ error: 'Erreur interne.' });
  });

  app.post('/api/admin/routes/analyse', async (req) => {
    const { file } = await readUpload(req);
    return service.analyse(file);
  });

  app.get('/api/admin/routes', async () => ({ routes: service.list() }));

  app.get('/api/admin/routes/:id', async (req) => service.detail(parseId(req)));

  /** Edits the information entered by the mapper (JSON body). The track cannot be changed. */
  app.patch('/api/admin/routes/:id', async (req) =>
    service.update(parseId(req), parseMetaBody(req.body)),
  );

  app.delete('/api/admin/routes/:id', async (req, reply) => {
    await service.delete(parseId(req));
    return reply.code(204).send();
  });

  /** Downloads the original GPX file. */
  app.get('/api/admin/routes/:id/gpx', async (req, reply) => {
    const { content, fileName } = await service.getGpx(parseId(req));
    return reply
      .header('content-type', 'application/gpx+xml')
      .header('content-disposition', contentDisposition(fileName))
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff')
      .send(content);
  });

  /** Puts back the GPX file of a route whose file went missing (must be the file that was imported). */
  app.put('/api/admin/routes/:id/gpx', async (req, reply) => {
    const id = parseId(req);
    const { file } = await readUpload(req);
    await service.restoreGpx(id, file.content);
    return reply.code(204).send();
  });

  /** Creates a route: `meta` field (JSON) + `file`. */
  app.post('/api/admin/routes', async (req, reply) => {
    const { file, fields } = await readUpload(req);
    const meta = parseMeta(fields.meta);
    return reply.code(201).send(await service.create(file, meta));
  });
}
