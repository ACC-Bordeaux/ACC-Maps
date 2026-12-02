export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  db: 'ok' | 'error';
}

export * from './parcours.js';
