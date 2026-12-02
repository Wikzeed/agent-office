import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SessionRow } from './db.js';
import { computeState, toView } from './state.js';

const NOW = 1_800_000_000_000;
const base: SessionRow = {
  session_id: 's', project: 'p', transcript_path: '/x.jsonl', started_at: NOW - 3_600_000,
  last_event_at: NOW, last_event: 'Stop', last_tool: null, tool_in_progress: null, waiting: 0,
  ended_at: null, model: null, tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0,
  cost_usd: 0, transcript_offset: 0, cwd: '/tmp/p',
};
const s = (o: Partial<SessionRow>) => ({ ...base, ...o });

test('working: actividad en los últimos 30 s', () => {
  assert.equal(computeState(s({ last_event_at: NOW - 29_000 }), NOW), 'working');
});
test('working: herramienta en curso aunque lleve más de 30 s', () => {
  assert.equal(computeState(s({ last_event_at: NOW - 120_000, tool_in_progress: 'Bash' }), NOW), 'working');
});
test('idle: sin actividad pasados 30 s', () => {
  assert.equal(computeState(s({ last_event_at: NOW - 31_000 }), NOW), 'idle');
});
test('waiting tiene prioridad sobre working', () => {
  assert.equal(computeState(s({ waiting: 1, tool_in_progress: 'Bash' }), NOW), 'waiting');
});
test('offline: SessionEnd', () => {
  assert.equal(computeState(s({ ended_at: NOW - 1000 }), NOW), 'offline');
});
test('offline: 10 minutos sin eventos, aunque estuviera esperando', () => {
  assert.equal(computeState(s({ last_event_at: NOW - 600_001, waiting: 1 }), NOW), 'offline');
});
test('la vista no expone rutas locales y calcula el tiempo activo', () => {
  const v = toView(s({ ended_at: NOW - 600_000 }), NOW);
  assert.equal('transcript_path' in v, false);
  assert.equal('cwd' in v, false);
  assert.equal(v.has_cwd, true);
  assert.equal(v.active_ms, 3_000_000);
});
