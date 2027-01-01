// Lectura incremental del transcript JSONL de cada sesión.
// Privacidad: de cada línea solo se extraen message.id, message.model y message.usage.
// Nada del contenido (prompts, respuestas, herramientas) se guarda ni se registra.
import { closeSync, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { backfillSessionCwd, getSession, saveUsage, type MessageUsage, type SessionRow } from './db.js';
import { costOf } from './pricing.js';
import { hasControlChars } from './security.js';

const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
let projectsDir: string | null = null;
try {
  projectsDir = realpathSync(join(CLAUDE_DIR, 'projects'));
} catch {}

/** Solo leemos .jsonl dentro de ~/.claude/projects, aunque alguien nos mande otra ruta. */
function safePath(p: string | null): string | null {
  if (!p || !projectsDir || !p.endsWith('.jsonl')) return null;
  try {
    const real = realpathSync(p);
    return real.startsWith(projectsDir + sep) ? real : null;
  } catch {
    return null;
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : 0);

function extract(line: string): MessageUsage | null {
  // Filtro barato antes de parsear: la mayoría de las líneas no traen usage.
  if (!line.includes('"usage"')) return null;
  let o: any;
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  const m = o?.message;
  const u = m?.usage;
  if (o?.type !== 'assistant' || !u || typeof u !== 'object') return null;
  const id = typeof m.id === 'string' ? m.id : typeof o.requestId === 'string' ? o.requestId : null;
  if (!id) return null;

  const model = typeof m.model === 'string' && !m.model.startsWith('<') ? m.model : null;
  const totalWrite = num(u.cache_creation_input_tokens);
  const w1h = num(u.cache_creation?.ephemeral_1h_input_tokens);
  const w5m = u.cache_creation ? num(u.cache_creation.ephemeral_5m_input_tokens) : totalWrite;
  const usage = {
    model,
    input_tokens: num(u.input_tokens),
    output_tokens: num(u.output_tokens),
    cache_read: num(u.cache_read_input_tokens),
    cache_write_5m: w5m + Math.max(0, totalWrite - w5m - w1h), // lo no desglosado se cobra como 5m
    cache_write_1h: w1h,
  };
  return { message_id: id, ...usage, cost_usd: costOf(usage) };
}

/** Lee lo nuevo desde el último offset. Devuelve true si cambiaron los totales. */
export function readUsage(s: SessionRow): boolean {
  const path = safePath(s.transcript_path);
  if (!path) return false;

  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    let offset = s.transcript_offset;
    if (size < offset) offset = 0; // el archivo se reescribió: volvemos a empezar (sin duplicar, por la PK)
    if (size === offset) return false;

    const buf = Buffer.allocUnsafe(size - offset);
    const read = readSync(fd, buf, 0, buf.length, offset);
    const lastNl = buf.lastIndexOf(0x0a, read - 1);
    if (lastNl < 0) return false; // todavía no hay una línea completa

    const messages: MessageUsage[] = [];
    let model: string | null = null;
    let start = 0;
    while (start <= lastNl) {
      const end = buf.indexOf(0x0a, start);
      const msg = extract(buf.toString('utf8', start, end));
      if (msg) {
        messages.push(msg);
        model = msg.model ?? model;
      }
      start = end + 1;
    }
    saveUsage(s.session_id, messages, offset + lastNl + 1, model);
    return messages.length > 0;
  } finally {
    closeSync(fd);
  }
}

const timers = new Map<string, NodeJS.Timeout>();

/** Agenda una lectura con debounce de 2 s por sesión. */
export function scheduleUsageRead(sessionId: string, onChange: (s: SessionRow) => void, delayMs = 2000) {
  clearTimeout(timers.get(sessionId));
  timers.set(
    sessionId,
    setTimeout(() => {
      timers.delete(sessionId);
      const s = getSession(sessionId);
      if (!s) return;
      try {
        if (readUsage(s)) onChange(getSession(sessionId)!);
      } catch (err) {
        console.warn(`No se pudo leer el transcript de ${s.project}: ${(err as Error).message}`);
      }
    }, delayMs),
  );
}

/**
 * Carpeta donde EMPEZÓ la sesión: el primer cwd del transcript. Es desde donde hay que hacer
 * `claude --resume` (el cwd de los hooks cambia si Claude hace cd durante la sesión).
 * Solo se lee ese campo, de las primeras líneas.
 */
export function firstCwd(transcriptPath: string | null): string | null {
  const path = safePath(transcriptPath);
  if (!path) return null;
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.allocUnsafe(Math.min(fstatSync(fd).size, 1 << 20));
    const read = readSync(fd, buf, 0, buf.length, 0);
    for (const line of buf.toString('utf8', 0, read).split('\n')) {
      if (!line.includes('"cwd"')) continue;
      try {
        const cwd = JSON.parse(line).cwd;
        if (typeof cwd === 'string' && cwd.startsWith('/') && !hasControlChars(cwd)) return cwd;
      } catch {}
    }
    return null;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Sesiones registradas antes de guardar el cwd: lo recuperamos del transcript. */
export function backfillCwd(s: SessionRow): boolean {
  if (s.cwd) return false;
  const cwd = firstCwd(s.transcript_path);
  if (!cwd) return false;
  backfillSessionCwd(s, cwd);
  return true;
}
