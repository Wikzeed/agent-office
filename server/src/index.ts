import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, config } from './config.js';
import { listSessions, repriceAll } from './db.js';
import { costOf } from './pricing.js';
import { allViews, createRouter, publish } from './routes.js';
import { broadcast } from './sse.js';
import { computeState, type State } from './state.js';
import { readUsage, scheduleUsageRead } from './transcript.js';

const HOST = '127.0.0.1';
const TOKEN_EVENTS = new Set(['Stop', 'PostToolUse', 'SessionEnd', 'SessionStart']);

// Al arrancar: aplicar los precios actuales de la config y ponerse al día con los transcripts.
repriceAll(costOf);
for (const s of listSessions()) {
  try {
    readUsage(s);
  } catch {}
}

const lastState = new Map<string, State>();

const app = express();
app.disable('x-powered-by');

// Solo atendemos pedidos dirigidos a localhost: bloquea ataques de DNS rebinding desde páginas web.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
app.use((req, res, next) => (LOCAL_HOST.test(req.headers.host ?? '') ? next() : res.status(403).end()));
app.use(express.json({ limit: '16kb' }));
app.use(
  createRouter({
    onEvent: (e) => {
      if (TOKEN_EVENTS.has(e.event)) scheduleUsageRead(e.session_id, publish);
    },
    onRemove: (ids) => ids.forEach((id) => lastState.delete(id)),
  }),
);

// Frontend compilado (npm run build). En desarrollo lo sirve Vite con proxy.
const dist = join(ROOT, 'web', 'dist');
if (existsSync(dist)) app.use(express.static(dist));

// Los estados también cambian por el paso del tiempo (Working → Idle → Offline).
setInterval(() => {
  const now = Date.now();
  for (const s of listSessions()) {
    const st = computeState(s, now);
    const prev = lastState.get(s.session_id);
    lastState.set(s.session_id, st);
    if (prev && prev !== st) {
      console.log(`  · ${s.project}: ${prev} → ${st}`);
      publish(s);
    }
  }
  broadcast('tick', { now });
}, 5000).unref();

app.listen(config.port, HOST, () => {
  const counts = allViews().reduce<Record<string, number>>((a, v) => ((a[v.state] = (a[v.state] ?? 0) + 1), a), {});
  console.log(`Agent Office escuchando en http://${HOST}:${config.port}`, counts);
});
