import { Router } from 'express';
import { basename } from 'node:path';
import { getSession, recordEvent, listSessions, type HookEvent, type SessionRow } from './db.js';
import { firstCwd } from './transcript.js';
import { hasControlChars, stripControlChars } from './security.js';
import { broadcast, sseHandler } from './sse.js';
import { toView } from './state.js';

const EVENTS = new Set([
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'Notification', 'Stop', 'SessionEnd',
]);

const isStr = (v: unknown, max = 4096): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;

/** Ruta absoluta plausible (no se ejecuta nada con ella aquí; solo se guarda en la base local). */
export const isAbsoluteDir = (v: unknown): v is string =>
  isStr(v) && v.startsWith('/') && !hasControlChars(v);

/** Valida y reconstruye el evento campo por campo: cualquier otra cosa del body se descarta. */
export function parseEvent(body: any): HookEvent | null {
  if (!body || typeof body !== 'object') return null;
  if (!isStr(body.session_id, 200) || !isStr(body.event, 64) || !EVENTS.has(body.event)) return null;
  return {
    session_id: body.session_id,
    // project y tool_name terminan en el log: sin secuencias que manipulen la terminal
    project: (isStr(body.project, 256) && stripControlChars(body.project)) || 'unknown',
    event: body.event,
    tool_name: (isStr(body.tool_name, 200) && stripControlChars(body.tool_name)) || null,
    ts: Number.isFinite(body.ts) ? Math.trunc(body.ts) : Date.now(),
    transcript_path: isStr(body.transcript_path) && body.transcript_path.endsWith('.jsonl')
      ? body.transcript_path
      : null,
    cwd: isAbsoluteDir(body.cwd) ? body.cwd : null,
  };
}

const time = (ts: number) => new Date(ts).toLocaleTimeString('es', { hour12: false });

export const publish = (s: SessionRow) => broadcast('session:update', toView(s));
export const allViews = () => listSessions().map((s) => toView(s));

export function createRouter(hooks: { onEvent?: (e: HookEvent, s: SessionRow) => void } = {}) {
  const r = Router();

  r.post('/events', (req, res) => {
    const e = parseEvent(req.body);
    if (!e) return res.status(400).json({ ok: false });
    // La sesión queda anclada a la carpeta donde empezó (desde ahí se hace --resume).
    const known = getSession(e.session_id);
    if (known?.cwd) {
      e.cwd = known.cwd;
      e.project = known.project;
    } else {
      const start = firstCwd(e.transcript_path) ?? e.cwd;
      if (start) {
        e.cwd = start;
        e.project = basename(start);
      }
    }
    const session = recordEvent(e);
    if (!session) {
      // sesión quitada de la oficina: respondemos ok para que el hook no note nada
      console.log(`[${time(e.ts)}] ${e.project.padEnd(20)} ${e.event.padEnd(17)} (ignorado: quitado de la oficina)`);
      return res.json({ ok: true });
    }
    const v = toView(session);
    console.log(
      `[${time(e.ts)}] ${e.project.padEnd(20)} ${e.event.padEnd(17)} ${(e.tool_name ?? '').padEnd(14)} → ${v.state}`,
    );
    broadcast('session:update', v);
    hooks.onEvent?.(e, session);
    res.json({ ok: true });
  });

  r.get('/api/sessions', (_req, res) => res.json(allViews()));

  r.get('/stream', (req, res) => sseHandler(req, res, allViews));

  return r;
}
