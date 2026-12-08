import express from 'express';
import { createFeature1Router } from './feature1Routes.ts';
import { createFeature2to7Router } from './feature2to7Routes.ts';
import { appLogger } from '../lib/logger.ts';

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Minimal request-safe logging middleware (never logs body, headers, or PII)
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api/')) {
        appLogger.info('http_request', {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
        });
      }
    });
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api', createFeature1Router());
  app.use('/api', createFeature2to7Router());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}
