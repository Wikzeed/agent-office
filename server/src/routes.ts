import { Router } from 'express';
import { recordEvent, listSessions, type HookEvent } from './db.js';
import { broadcast, sseHandler } from './sse.js';

const EVENTS = new Set([
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'Notification', 'Stop', 'SessionEnd',
]);

const isStr = (v: unknown, max = 4096): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;

/** Valida y reconstruye el evento campo por campo: cualquier otra cosa del body se descarta. */
export function parseEvent(body: any): HookEvent | null {
  if (!body || typeof body !== 'object') return null;
  if (!isStr(body.session_id, 200) || !isStr(body.event, 64) || !EVENTS.has(body.event)) return null;
  return {
    session_id: body.session_id,
    project: isStr(body.project, 256) ? body.project : 'unknown',
    event: body.event,
    tool_name: isStr(body.tool_name, 200) ? body.tool_name : null,
    ts: Number.isFinite(body.ts) ? Math.trunc(body.ts) : Date.now(),
    transcript_path: isStr(body.transcript_path) && body.transcript_path.endsWith('.jsonl')
      ? body.transcript_path
      : null,
  };
}

const time = (ts: number) => new Date(ts).toLocaleTimeString('es', { hour12: false });

export function createRouter(hooks: { onEvent?: (e: HookEvent) => void } = {}) {
  const r = Router();

  r.post('/events', (req, res) => {
    const e = parseEvent(req.body);
    if (!e) return res.status(400).json({ ok: false });
    const session = recordEvent(e);
    console.log(
      `[${time(e.ts)}] ${e.project.padEnd(20)} ${e.event.padEnd(17)} ${e.tool_name ?? ''}`.trimEnd(),
    );
    broadcast('session:update', session);
    hooks.onEvent?.(e);
    res.json({ ok: true });
  });

  r.get('/api/sessions', (_req, res) => res.json(listSessions()));
  r.get('/stream', (req, res) => sseHandler(req, res, listSessions));

  return r;
}
