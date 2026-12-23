import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getEnv } from './server/config/env.ts';
import { adminRouter } from './server/routes/admin.ts';
import { developerRouter } from './server/routes/developer.ts';
import { publicRouter } from './server/routes/public.ts';
import { v1Router } from './server/routes/v1.ts';

const app = express();
const env = getEnv();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));

// Cabeceras básicas de seguridad HTTP
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// CORS restringido (sin wildcard "*" en endpoints autenticados)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && env.corsAllowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Rutas backend
app.use('/api/developer', developerRouter);
app.use('/api', publicRouter);
app.use('/api/admin', adminRouter);
app.use('/v1', v1Router);

// Manejador JSON 404 para APIs desconocidas
app.use(['/api', '/v1'], (_req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: 'Endpoint no encontrado.' } });
});

async function startServer() {
  const isProd = env.nodeEnv === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Manejador de errores seguro (no expone trazas internas)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[server error]', err instanceof Error ? err.message : err);
    if (!res.headersSent) {
      res.status(500).json({ error: { code: 'internal_error', message: 'Error interno del servidor.' } });
    }
  });

  app.listen(env.port, '0.0.0.0', () => {
    console.log(`Kimi IA Core server listening on http://localhost:${env.port}`);
  });
}

startServer().catch((err) => {
  console.error('No se pudo iniciar Kimi IA Core:', err);
  process.exit(1);
});
