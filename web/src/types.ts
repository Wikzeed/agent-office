export type State = 'working' | 'waiting' | 'idle' | 'offline';

export interface Session {
  session_id: string;
  project: string;
  started_at: number;
  last_event_at: number;
  last_event: string | null;
  last_tool: string | null;
  tool_in_progress: string | null;
  waiting: number;
  ended_at: number | null;
  model: string | null;
  tokens_in: number;
  tokens_out: number;
  cache_read: number;
  cache_write: number;
  cost_usd: number;
  state: State;
  active_ms: number;
  has_cwd: boolean;
}

export interface Project {
  name: string;
  sessions: Session[];
  state: State;
  cost: number;
  lastEventAt: number;
}

// Paleta de estado validada (dataviz/validate_palette.js, modo oscuro sobre #16181d):
// separación CVD y visión normal OK, todos >= 3:1. El estado nunca va solo en color:
// siempre acompaña un glifo y una etiqueta.
export const STATE_META: Record<State, { label: string; color: string; glyph: string; rank: number }> = {
  waiting: { label: 'Waiting', color: '#fbb315', glyph: '?', rank: 3 },
  working: { label: 'Working', color: '#0aac23', glyph: '▶', rank: 2 },
  idle: { label: 'Idle', color: '#9db4e0', glyph: '☕', rank: 1 },
  offline: { label: 'Offline', color: '#6b7280', glyph: '○', rank: 0 },
};

export const STATE_ORDER: State[] = ['working', 'waiting', 'idle', 'offline'];

export const COST_NOTE =
  'Estimación a tarifas de la API de Anthropic. En el plan Pro no se cobra por token: es una referencia de cuánto uso representa, no un cargo.';
