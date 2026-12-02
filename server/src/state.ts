import { config } from './config.js';
import type { SessionRow } from './db.js';

export type State = 'working' | 'waiting' | 'idle' | 'offline';

export function computeState(s: SessionRow, now = Date.now()): State {
  if (s.ended_at != null) return 'offline';
  if (now - s.last_event_at > config.offlineAfterMinutes * 60_000) return 'offline';
  if (s.waiting) return 'waiting';
  if (s.tool_in_progress) return 'working';
  if (now - s.last_event_at <= config.workingWindowSeconds * 1000) return 'working';
  return 'idle';
}

export type SessionView = Omit<SessionRow, 'transcript_path' | 'transcript_offset' | 'cwd'> & {
  state: State;
  active_ms: number;
  has_cwd: boolean; // si se puede abrir una terminal; la ruta nunca sale del servidor
};

/** Lo que se expone a la API/SSE: sin rutas locales ni detalles internos. */
export function toView(s: SessionRow, now = Date.now()): SessionView {
  const { transcript_path: _p, transcript_offset: _o, cwd, ...rest } = s;
  const state = computeState(s, now);
  const end = s.ended_at ?? (state === 'offline' ? s.last_event_at : now);
  return { ...rest, state, active_ms: Math.max(0, end - s.started_at), has_cwd: !!cwd };
}
