import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './config.js';

const dataDir = join(ROOT, 'data');
mkdirSync(dataDir, { recursive: true });

export const db = new Database(join(dataDir, 'agent-office.db'));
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

export interface HookEvent {
  session_id: string;
  project: string;
  event: string;
  tool_name: string | null;
  ts: number;
  transcript_path: string | null;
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
}

const insertEventStmt = db.prepare(
  `INSERT INTO events (session_id, project, event, tool_name, ts)
   VALUES (@session_id, @project, @event, @tool_name, @ts)`,
);

const ensureSessionStmt = db.prepare(
  `INSERT INTO sessions (session_id, project, transcript_path, started_at, last_event_at)
   VALUES (@session_id, @project, @transcript_path, @ts, @ts)
   ON CONFLICT(session_id) DO NOTHING`,
);

const getSessionStmt = db.prepare(`SELECT * FROM sessions WHERE session_id = ?`);

const updateSessionStmt = db.prepare(
  `UPDATE sessions SET
     project = @project,
     transcript_path = COALESCE(@transcript_path, transcript_path),
     last_event_at = @last_event_at,
     last_event = @last_event,
     last_tool = @last_tool,
     tool_in_progress = @tool_in_progress,
     waiting = @waiting,
     ended_at = @ended_at
   WHERE session_id = @session_id`,
);

/** Registra el evento y actualiza la fila de la sesión. Devuelve la sesión actualizada. */
export const recordEvent = db.transaction((e: HookEvent): SessionRow => {
  insertEventStmt.run(e);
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
    case 'PostToolUse':
      last_tool = e.tool_name ?? last_tool;
      tool_in_progress = null;
      break;
    case 'Notification':
      waiting = 1;
      break;
    case 'Stop':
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
