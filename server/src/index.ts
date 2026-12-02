import { chmodSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createApp } from './app.js';
import { config } from './config.js';
import { dbPath, listSessions, rebuildProjectDirs, repriceAll } from './db.js';
import { execRunner } from './launcher.js';
import { costOf } from './pricing.js';
import { allViews, publish } from './routes.js';
import { allowedOrigins, newToken } from './security.js';
import { broadcast } from './sse.js';
import { computeState, type State } from './state.js';
import { backfillCwd, readUsage, scheduleUsageRead } from './transcript.js';

const HOST = '127.0.0.1';
const DEV_PORT = Number(process.env.AGENT_OFFICE_DEV_PORT ?? 5173);
const TOKEN_EVENTS = new Set(['Stop', 'PostToolUse', 'SessionEnd', 'SessionStart']);

// Al arrancar: precios actuales, tokens y carpetas de sesiones antiguas.
repriceAll(costOf);
let backfilled = 0;
for (const s of listSessions()) {
  try {
    readUsage(s);
    if (backfillCwd(s)) backfilled++;
  } catch {}
}
rebuildProjectDirs();

// Token secreto por arranque. En desarrollo, Vite lo lee de este archivo (0600, en data/, ignorado por git).
const token = newToken();
const tokenFile = join(dirname(dbPath), '.runtime-token');
writeFileSync(tokenFile, token, { mode: 0o600 });
chmodSync(tokenFile, 0o600);

const lastState = new Map<string, State>();

const app = createApp({
  token,
  origins: allowedOrigins(config.port, DEV_PORT),
  runner: execRunner,
  onEvent: (e) => {
    if (TOKEN_EVENTS.has(e.event)) scheduleUsageRead(e.session_id, publish);
  },
  onRemove: (ids) => ids.forEach((id) => lastState.delete(id)),
});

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
  if (backfilled) console.log(`  · carpeta recuperada del transcript para ${backfilled} sesión/es antiguas`);
});
