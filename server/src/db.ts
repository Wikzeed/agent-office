import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT } from './config.js';

export const dbPath = process.env.AGENT_OFFICE_DB ?? join(ROOT, 'data', 'agent-office.db');
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT    NOT NULL,
  project     TEXT    NOT NULL,
  event       TEXT    NOT NULL,
  tool_name   TEXT,
  ts          INTEGER NOT NULL
);
-- Una fila por mensaje del asistente (deduplicado por message.id). Solo números y el modelo.
CREATE TABLE IF NOT EXISTS transcript_messages (
  session_id      TEXT    NOT NULL,
  message_id      TEXT    NOT NULL,
  model           TEXT,
  input_tokens    INTEGER NOT NULL,
  output_tokens   INTEGER NOT NULL,
  cache_read      INTEGER NOT NULL,
  cache_write_5m  INTEGER NOT NULL,
  cache_write_1h  INTEGER NOT NULL,
  cost_usd        REAL    NOT NULL,
  PRIMARY KEY (session_id, message_id)
);

-- Carpetas de proyecto conocidas. El id es un hash opaco del cwd: la API solo expone id y nombre.
CREATE TABLE IF NOT EXISTS projects (
  id         TEXT PRIMARY KEY,
  name       TEXT    NOT NULL,
  cwd        TEXT    NOT NULL UNIQUE,
  last_seen  INTEGER NOT NULL
);

-- Sesiones quitadas de la oficina: sus eventos se ignoran hasta un nuevo SessionStart.
CREATE TABLE IF NOT EXISTS removed_sessions (
  session_id  TEXT PRIMARY KEY,
  removed_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id, ts);

CREATE TABLE IF NOT EXISTS sessions (
  session_id        TEXT PRIMARY KEY,
  project           TEXT    NOT NULL,
  transcript_path   TEXT,
  started_at        INTEGER NOT NULL,
  last_event_at     INTEGER NOT NULL,
  last_event        TEXT,
  last_tool         TEXT,
  tool_in_progress  TEXT,
  waiting           INTEGER NOT NULL DEFAULT 0,
  ended_at          INTEGER,
  model             TEXT,
  tokens_in         INTEGER NOT NULL DEFAULT 0,
  tokens_out        INTEGER NOT NULL DEFAULT 0,
  cache_read        INTEGER NOT NULL DEFAULT 0,
  cache_write       INTEGER NOT NULL DEFAULT 0,
  cost_usd          REAL    NOT NULL DEFAULT 0,
  transcript_offset INTEGER NOT NULL DEFAULT 0
);
`);

// Migración: la columna cwd llegó después de la primera versión.
if (!(db.prepare(`PRAGMA table_info(sessions)`).all() as { name: string }[]).some((c) => c.name === 'cwd')) {
  db.exec(`ALTER TABLE sessions ADD COLUMN cwd TEXT`);
}

/** Id opaco y estable de una carpeta: nunca se expone la ruta. */
export const projectIdOf = (cwd: string) => createHash('sha256').update(cwd).digest('hex').slice(0, 16);

export interface HookEvent {
  session_id: string;
  project: string;
  event: string;
  tool_name: string | null;
  ts: number;
  transcript_path: string | null;
  cwd: string | null;
}

export interface SessionRow {
  session_id: string;
  project: string;
  transcript_path: string | null;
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
  transcript_offset: number;
  cwd: string | null;
}

const insertEventStmt = db.prepare(
  `INSERT INTO events (session_id, project, event, tool_name, ts)
   VALUES (@session_id, @project, @event, @tool_name, @ts)`,
);

const ensureSessionStmt = db.prepare(
  `INSERT INTO sessions (session_id, project, transcript_path, cwd, started_at, last_event_at)
   VALUES (@session_id, @project, @transcript_path, @cwd, @ts, @ts)
   ON CONFLICT(session_id) DO NOTHING`,
);

const getSessionStmt = db.prepare(`SELECT * FROM sessions WHERE session_id = ?`);

const updateSessionStmt = db.prepare(
  `UPDATE sessions SET
     project = CASE WHEN cwd IS NOT NULL THEN project ELSE @project END,
     transcript_path = COALESCE(@transcript_path, transcript_path),
     cwd = COALESCE(cwd, @cwd),
     last_event_at = @last_event_at,
     last_event = @last_event,
     last_tool = @last_tool,
     tool_in_progress = @tool_in_progress,
     waiting = @waiting,
     ended_at = @ended_at
   WHERE session_id = @session_id`,
);

const isRemovedStmt = db.prepare(`SELECT 1 FROM removed_sessions WHERE session_id = ?`);
const unremoveStmt = db.prepare(`DELETE FROM removed_sessions WHERE session_id = ?`);

/**
 * Registra el evento y actualiza la fila de la sesión. Devuelve la sesión actualizada,
 * o null si la sesión fue quitada de la oficina (solo un SessionStart la trae de vuelta).
 */
export const recordEvent = db.transaction((e: HookEvent): SessionRow | null => {
  if (isRemovedStmt.get(e.session_id)) {
    if (e.event !== 'SessionStart') return null;
    unremoveStmt.run(e.session_id);
  }
  insertEventStmt.run({ session_id: e.session_id, project: e.project, event: e.event, tool_name: e.tool_name, ts: e.ts });
  if (e.cwd) upsertProjectDir(basename(e.cwd), e.cwd, e.ts);
  ensureSessionStmt.run(e);
  const s = getSessionStmt.get(e.session_id) as SessionRow;

  let { last_tool, tool_in_progress, waiting, ended_at } = s;
  switch (e.event) {
    case 'SessionStart':
      ended_at = null;
      waiting = 0;
      tool_in_progress = null;
      break;
    case 'UserPromptSubmit':
      waiting = 0;
      break;
    case 'PreToolUse':
      waiting = 0;
      last_tool = e.tool_name ?? last_tool;
      tool_in_progress = e.tool_name;
      break;
    case 'PostToolUse': // si corrió la herramienta, ya respondiste el permiso
      waiting = 0;
      last_tool = e.tool_name ?? last_tool;
      tool_in_progress = null;
      break;
    case 'Notification':
      waiting = 1;
      break;
    case 'Stop':
      waiting = 0;
      tool_in_progress = null;
      break;
    case 'SessionEnd':
      tool_in_progress = null;
      waiting = 0;
      ended_at = e.ts;
      break;
  }

  updateSessionStmt.run({
    session_id: e.session_id,
    project: e.project,
    transcript_path: e.transcript_path,
    cwd: e.cwd,
    last_event_at: Math.max(s.last_event_at, e.ts),
    last_event: e.event,
    last_tool,
    tool_in_progress,
    waiting,
    ended_at,
  });
  return getSessionStmt.get(e.session_id) as SessionRow;
});

export function getSession(id: string): SessionRow | undefined {
  return getSessionStmt.get(id) as SessionRow | undefined;
}

export function listSessions(): SessionRow[] {
  return db.prepare(`SELECT * FROM sessions ORDER BY last_event_at DESC`).all() as SessionRow[];
}

export interface MessageUsage {
  message_id: string;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read: number;
  cache_write_5m: number;
  cache_write_1h: number;
  cost_usd: number;
}

const upsertMessageStmt = db.prepare(
  `INSERT OR REPLACE INTO transcript_messages
     (session_id, message_id, model, input_tokens, output_tokens, cache_read, cache_write_5m, cache_write_1h, cost_usd)
   VALUES (@session_id, @message_id, @model, @input_tokens, @output_tokens, @cache_read, @cache_write_5m, @cache_write_1h, @cost_usd)`,
);

const refreshTotalsStmt = db.prepare(
  `UPDATE sessions SET
     tokens_in   = COALESCE((SELECT SUM(input_tokens)   FROM transcript_messages WHERE session_id = @id), 0),
     tokens_out  = COALESCE((SELECT SUM(output_tokens)  FROM transcript_messages WHERE session_id = @id), 0),
     cache_read  = COALESCE((SELECT SUM(cache_read)     FROM transcript_messages WHERE session_id = @id), 0),
     cache_write = COALESCE((SELECT SUM(cache_write_5m + cache_write_1h) FROM transcript_messages WHERE session_id = @id), 0),
     cost_usd    = COALESCE((SELECT SUM(cost_usd)       FROM transcript_messages WHERE session_id = @id), 0),
     model       = COALESCE(@model, model),
     transcript_offset = @offset
   WHERE session_id = @id`,
);

/** Guarda los mensajes leídos y recalcula los totales de la sesión, en una sola transacción. */
export const saveUsage = db.transaction(
  (sessionId: string, messages: MessageUsage[], offset: number, model: string | null) => {
    for (const m of messages) upsertMessageStmt.run({ session_id: sessionId, ...m });
    refreshTotalsStmt.run({ id: sessionId, model, offset });
  },
);

/** Recalcula el costo de todos los mensajes (p. ej. si cambiaron los precios en la config). */
export function repriceAll(costOf: (m: MessageUsage) => number) {
  const rows = db.prepare(`SELECT * FROM transcript_messages`).all() as (MessageUsage & { session_id: string })[];
  const upd = db.prepare(`UPDATE transcript_messages SET cost_usd = ? WHERE session_id = ? AND message_id = ?`);
  const sessions = new Set<string>();
  db.transaction(() => {
    for (const r of rows) {
      upd.run(costOf(r), r.session_id, r.message_id);
      sessions.add(r.session_id);
    }
    for (const id of sessions) {
      const s = getSession(id);
      if (s) refreshTotalsStmt.run({ id, model: null, offset: s.transcript_offset });
    }
  })();
}

/** Quita un proyecto: borra sus sesiones, eventos y tokens, y marca las sesiones como quitadas. */
export const removeProject = db.transaction((project: string): string[] => {
  const ids = db.prepare(`SELECT session_id FROM sessions WHERE project = ?`).pluck().all(project) as string[];
  const mark = db.prepare(`INSERT OR REPLACE INTO removed_sessions (session_id, removed_at) VALUES (?, ?)`);
  const delEvents = db.prepare(`DELETE FROM events WHERE session_id = ?`);
  const delMessages = db.prepare(`DELETE FROM transcript_messages WHERE session_id = ?`);
  const now = Date.now();
  for (const id of ids) {
    mark.run(id, now);
    delEvents.run(id);
    delMessages.run(id);
  }
  db.prepare(`DELETE FROM sessions WHERE project = ?`).run(project);
  db.prepare(`DELETE FROM projects WHERE name = ?`).run(project);
  return ids;
});

const upsertProjectStmt = db.prepare(
  `INSERT INTO projects (id, name, cwd, last_seen) VALUES (@id, @name, @cwd, @ts)
   ON CONFLICT(cwd) DO UPDATE SET name = excluded.name, last_seen = MAX(last_seen, excluded.last_seen)`,
);

export function upsertProjectDir(name: string, cwd: string, ts: number) {
  upsertProjectStmt.run({ id: projectIdOf(cwd), name, cwd, ts });
}

/** Completa el cwd de una sesión antigua (leído de su transcript). */
export function backfillSessionCwd(s: SessionRow, cwd: string) {
  // el proyecto pasa a nombrarse por la carpeta de inicio (corrige escritorios tipo "server" o "src")
  db.prepare(`UPDATE sessions SET cwd = ?, project = ? WHERE session_id = ? AND cwd IS NULL`).run(cwd, basename(cwd), s.session_id);
  upsertProjectDir(basename(cwd), cwd, s.last_event_at);
}

/** Reconstruye la lista de carpetas desde las sesiones (descarta subcarpetas registradas por error). */
export const rebuildProjectDirs = db.transaction(() => {
  const rows = db.prepare(`SELECT cwd, MAX(last_event_at) AS ts FROM sessions WHERE cwd IS NOT NULL GROUP BY cwd`).all() as { cwd: string; ts: number }[];
  db.prepare(`DELETE FROM projects`).run();
  for (const r of rows) upsertProjectDir(basename(r.cwd), r.cwd, r.ts);
});

export interface ProjectDir {
  id: string;
  name: string;
  cwd: string;
  last_seen: number;
}

export function listProjectDirs(): ProjectDir[] {
  return db.prepare(`SELECT * FROM projects ORDER BY last_seen DESC`).all() as ProjectDir[];
}

export function getProjectDir(id: string): ProjectDir | undefined {
  return db.prepare(`SELECT * FROM projects WHERE id = ?`).get(id) as ProjectDir | undefined;
}
