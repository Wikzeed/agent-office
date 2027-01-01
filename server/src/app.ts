import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { ROOT } from './config.js';
import { getProjectDir, getSession, listProjectDirs, removeProject, type HookEvent } from './db.js';
import { PROJECT_ID, UUID, launchArgs, resolveDir, type Runner } from './launcher.js';
import { createRouter } from './routes.js';
import { ANTI_FRAMING_HEADERS, LOCAL_HOST, guard } from './security.js';
import { broadcast } from './sse.js';
import { computeState } from './state.js';

/** Versión de la API: la página avisa si el servidor que le responde es más viejo. */
export const API_VERSION = 2;

export interface AppOptions {
  token: string;
  origins: Set<string>;
  runner: Runner;
  platform?: NodeJS.Platform;
  onEvent?: (e: HookEvent) => void;
  onRemove?: (ids: string[]) => void;
  distDir?: string | null;
  bootId?: string;
}

export function createApp(opts: AppOptions) {
  const platform = opts.platform ?? process.platform;
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.set(ANTI_FRAMING_HEADERS);
    next();
  });

  // Solo pedidos dirigidos a localhost: bloquea DNS rebinding en todas las rutas.
  app.use((req, res, next) => (LOCAL_HOST.test(req.headers.host ?? '') ? next() : res.status(403).end()));
  app.use(express.json({ limit: '16kb' }));
  app.use(createRouter({ onEvent: opts.onEvent }));

  // bootId cambia en cada arranque (no es el token): la página lo usa para saber que debe recargar.
  const bootId = opts.bootId ?? Math.random().toString(36).slice(2);
  app.get('/api/health', (_req, res) => res.set('Cache-Control', 'no-store').json({ api: API_VERSION, boot: bootId }));

  /** Lista para "+ Nuevo agente": solo id opaco y nombre, nunca la ruta. */
  app.get('/api/projects', (_req, res) => {
    const dirs = listProjectDirs();
    const count = new Map<string, number>();
    for (const d of dirs) count.set(d.name, (count.get(d.name) ?? 0) + 1);
    res.json(
      dirs.map((d) => ({
        id: d.id,
        name: d.name,
        // si hay dos carpetas con el mismo nombre, se distinguen por la carpeta padre (solo su nombre)
        label: (count.get(d.name) ?? 0) > 1 ? `${d.name} (${basename(dirname(d.cwd))})` : d.name,
      })),
    );
  });

  const protect = guard(opts.token, opts.origins);

  const launch = async (res: express.Response, cwd: string | null, sessionId?: string) => {
    if (platform !== 'darwin') return res.status(501).json({ ok: false, error: 'platform' });
    const dir = await resolveDir(cwd);
    if (!dir) return res.status(410).json({ ok: false, error: 'missing-dir' });
    try {
      await opts.runner('osascript', launchArgs(dir, sessionId));
      res.json({ ok: true });
    } catch (err) {
      console.warn(`No se pudo abrir Terminal: ${(err as Error).message}`);
      res.status(500).json({ ok: false, error: 'launch' });
    }
  };

  /** Retoma una sesión offline. Solo recibe el id; la carpeta sale de la base. */
  app.post('/api/launch/resume', protect, async (req, res) => {
    const id = req.body?.sessionId;
    if (typeof id !== 'string' || !UUID.test(id)) return res.status(400).json({ ok: false, error: 'id' });
    const s = getSession(id);
    if (!s) return res.status(404).json({ ok: false, error: 'not-found' });
    if (computeState(s) !== 'offline') return res.status(409).json({ ok: false, error: 'active' });
    await launch(res, s.cwd, s.session_id);
  });

  /** Abre un agente nuevo en un proyecto conocido. Solo recibe el id opaco del proyecto. */
  app.post('/api/launch/new', protect, async (req, res) => {
    const id = req.body?.projectId;
    if (typeof id !== 'string' || !PROJECT_ID.test(id)) return res.status(400).json({ ok: false, error: 'id' });
    const p = getProjectDir(id);
    if (!p) return res.status(404).json({ ok: false, error: 'not-found' });
    await launch(res, p.cwd);
  });

  /** Quitar de la oficina: también protegido, porque borra datos. */
  app.delete('/api/projects/:name', protect, (req, res) => {
    const name = String(req.params.name);
    const ids = removeProject(name);
    if (ids.length === 0) return res.status(404).json({ ok: false });
    console.log(`  · ${name}: quitado de la oficina (${ids.length} sesión/es)`);
    broadcast('project:removed', { project: name });
    opts.onRemove?.(ids);
    res.json({ ok: true, removed: ids.length });
  });

  // Frontend compilado: el index.html se sirve con el token inyectado (nunca por una API).
  const dist = opts.distDir === undefined ? join(ROOT, 'web', 'dist') : opts.distDir;
  if (dist) {
    // Se lee en cada pedido: si el frontend se recompila, no servimos un HTML con assets que ya no existen.
    const sendIndex: express.RequestHandler = (_req, res, next) => {
      const file = join(dist, 'index.html');
      if (!existsSync(file)) return next();
      res.set('Cache-Control', 'no-store').type('html').send(injectToken(readFileSync(file, 'utf8'), opts.token));
    };
    app.get('/', sendIndex);
    app.get('/index.html', sendIndex);
    app.use(express.static(dist, { index: false }));
  }

  return app;
}

export function injectToken(html: string, token: string) {
  return html.replace('</head>', `  <meta name="agent-office-token" content="${token}" />\n  </head>`);
}
