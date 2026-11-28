import { createClient } from '@supabase/supabase-js';
import cors from 'cors';
import express from 'express';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import { authenticate, requireRole } from './auth.js';
import { purchaseOrderRoutes } from './po-routes.js';
import { callProcessor, pdfForm } from './processor.js';

const app = express();
const port = Number(process.env.PORT || 3001);
const { DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = process.env;
const localDemo = process.env.LOCAL_DEMO === '1';
if (localDemo && process.env.NODE_ENV === 'production') {
  throw new Error('Local demo mode requires a development environment');
}
const demo = localDemo ? await (await import('./local-demo.js')).createLocalDemo() : null;
const pool = demo?.pool || (DATABASE_URL ? new pg.Pool({
  connectionString: DATABASE_URL,
  connectionTimeoutMillis: 5000,
  query_timeout: 5000,
}) : null);
const supabase = demo?.supabase || (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null);

pool?.on?.('error', (error) => {
  console.error(new Date().toISOString(), 'Idle database connection failed', error.code || error.name);
});

app.disable('x-powered-by');
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173' }));

if (demo) {
  app.use((request, response, next) => {
    if (!['localhost', '127.0.0.1'].includes(request.hostname)) return response.sendStatus(403);
    next();
  });
  app.post('/api/demo/session', express.json({ limit: '2kb' }), (request, response) => {
    const session = demo.login(request.body?.email, request.body?.password);
    response.set('Cache-Control', 'no-store');
    return session ? response.json(session) : response.status(401).json({ error: 'Invalid demo credentials.' });
  });
  app.delete('/api/demo/session', (request, response) => {
    demo.logout(/^Bearer (\S+)$/.exec(request.get('authorization') || '')?.[1]);
    response.sendStatus(204);
  });
  app.get('/api/demo/pdf/:id', async (request, response) => {
    const bytes = await demo.download(request.params.id);
    if (!bytes) return response.sendStatus(404);
    response.set('Cache-Control', 'no-store').attachment('purchase-order.pdf').send(bytes);
  });
}

app.get('/api/config', (_request, response) => response.json({
  ...(demo ? { localDemo: true } : {}),
  supabaseUrl: demo ? '' : SUPABASE_URL || '',
  publishableKey: demo ? '' : SUPABASE_PUBLISHABLE_KEY || '',
}));

app.get('/api/ping', (_request, response) => response.json({ status: 'ok' }));

app.get('/health', async (_request, response) => {
  try {
    if (!pool) throw new Error('DATABASE_URL is missing');
    await pool.query('select 1');
    response.json({ status: 'ok' });
  } catch (error) {
    console.error(new Date().toISOString(), 'Database health check failed', error.code || error.name);
    response.status(503).json({ status: 'unavailable' });
  }
});

function requireSession(request, response, next) {
  if (!supabase || !pool) {
    return response.status(503).json({ error: 'Sign-in service is unavailable.' });
  }
  response.set('Cache-Control', 'no-store');
  return authenticate(supabase, pool)(request, response, next);
}

app.get('/api/me', requireSession, (request, response) => response.json(request.user));

function storageFor(request) {
  if (demo) return demo.storage;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return null;
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    accessToken: async () => request.accessToken,
  }).storage;
}
app.use('/api/pos', purchaseOrderRoutes({ pool, storageFor, requireSession }));

app.post('/api/extraction-preview', requireSession, requireRole('creator'),
  express.raw({ type: 'application/pdf', limit: '5mb' }),
  async (request, response) => {
    if (!Buffer.isBuffer(request.body) || !request.body.length) {
      return response.status(400).json({ error: 'Send a PDF with Content-Type application/pdf.' });
    }
    try {
      const result = await callProcessor('/extract', pdfForm(request.body, request.query.gemini === 'true'));
      return response.status(result.status).json(result.data);
    } catch (error) {
      console.error(new Date().toISOString(), 'PDF processing failed', error.name);
      return response.status(503).json({ error: 'PDF processing is unavailable. Try again shortly.' });
    }
  },
);

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(fileURLToPath(new URL('../../frontend/dist/', import.meta.url))));
}

app.use((error, _request, response, _next) => {
  if (error.status === 413) {
    return response.status(413).json({ error: 'Upload a PDF of 5 MB or less.' });
  }
  console.error(new Date().toISOString(), 'API request failed', error.code || error.name);
  response.status(500).json({ error: 'Something went wrong. Please try again.' });
});

app.listen(port, demo ? '127.0.0.1' : '0.0.0.0', () => console.log(`Express listening on port ${port}`));
