#!/usr/bin/env node
// Hook de Agent Office para Claude Code.
// Reglas de oro:
//   1. Nunca bloquear ni romper Claude Code: sin stdout, siempre exit 0, corte duro a los ~900 ms.
//   2. Solo metadatos: se arma una LISTA BLANCA de campos. Prompts, tool_input,
//      tool_response y mensajes jamás salen de este proceso. El cwd completo se envía
//      solo al servidor local (127.0.0.1), que lo guarda en su base para "Abrir terminal".
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Red de seguridad: pase lo que pase, salimos antes del timeout de 1 s del hook.
setTimeout(() => process.exit(0), 900).unref();

const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse']);

function port() {
  if (process.env.AGENT_OFFICE_PORT) return Number(process.env.AGENT_OFFICE_PORT);
  try {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const cfg = JSON.parse(readFileSync(join(root, 'config.local.json'), 'utf8'));
    if (Number.isInteger(cfg.port)) return cfg.port;
  } catch {}
  return 4317;
}

const str = (v) => (typeof v === 'string' && v.length > 0 && v.length < 4096 ? v : null);

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const input = JSON.parse(raw);

  const event = str(input.hook_event_name);
  const payload = {
    session_id: str(input.session_id),
    project: str(input.cwd) ? basename(input.cwd) : 'unknown',
    event,
    tool_name: TOOL_EVENTS.has(event) ? str(input.tool_name) : null,
    ts: Date.now(),
    transcript_path: str(input.transcript_path),
    cwd: str(input.cwd)?.startsWith('/') ? input.cwd : null,
  };
  if (!payload.session_id || !payload.event) return;

  await fetch(`http://127.0.0.1:${port()}/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(800),
  });
}

main()
  .catch(() => {})
  .finally(() => process.exit(0));
