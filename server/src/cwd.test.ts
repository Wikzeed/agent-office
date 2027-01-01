import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ~/.claude y base de datos temporales (se fijan antes de importar).
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'agent-office-cwd-')));
process.env.CLAUDE_CONFIG_DIR = join(TMP, '.claude');
process.env.AGENT_OFFICE_DB = join(TMP, 'test.db');
const PROJECTS = join(TMP, '.claude', 'projects', 'p');
mkdirSync(PROJECTS, { recursive: true });
after(() => rmSync(TMP, { recursive: true, force: true }));

const { getSession, listProjectDirs, recordEvent } = await import('./db.js');
const { createApp } = await import('./app.js');
const { backfillCwd, firstCwd } = await import('./transcript.js');

const START = join(TMP, 'mi-app');
const SUB = join(START, 'server');
mkdirSync(SUB, { recursive: true });

const transcript = (sid: string, cwds: string[]) => {
  const f = join(PROJECTS, `${sid}.jsonl`);
  writeFileSync(f, cwds.map((cwd) => JSON.stringify({ type: 'user', cwd, message: { content: 'SECRETO' } })).join('\n') + '\n');
  return f;
};

const app = createApp({ token: 'x'.repeat(64), origins: new Set(), runner: async () => {}, distDir: null });
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
after(() => server.close());
const port = (server.address() as AddressInfo).port;
const post = (body: object) =>
  fetch(`http://127.0.0.1:${port}/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('la sesión queda anclada a la carpeta donde empezó, aunque Claude haga cd', async () => {
  const sid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const t = transcript(sid, [START, SUB]);
  // el primer evento que ve el servidor ya viene desde la subcarpeta
  await post({ session_id: sid, project: 'server', event: 'PreToolUse', tool_name: 'Bash', ts: Date.now(), transcript_path: t, cwd: SUB });
  await post({ session_id: sid, project: 'server', event: 'Stop', ts: Date.now(), transcript_path: t, cwd: SUB });
  const s = getSession(sid)!;
  assert.equal(s.cwd, START);
  assert.equal(s.project, 'mi-app');
});

test('sin transcript: el primer cwd visto no se sobrescribe', async () => {
  const sid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  await post({ session_id: sid, project: 'mi-app', event: 'SessionStart', ts: Date.now(), cwd: START });
  await post({ session_id: sid, project: 'server', event: 'PostToolUse', tool_name: 'Edit', ts: Date.now(), cwd: SUB });
  assert.equal(getSession(sid)!.cwd, START);
  assert.equal(getSession(sid)!.project, 'mi-app');
});

test('las subcarpetas no aparecen como proyectos en "+ Nuevo agente"', () => {
  assert.deepEqual(listProjectDirs().map((p) => p.cwd), [START]);
});

test('backfill de sesiones antiguas: toma el primer cwd y renombra el proyecto', () => {
  const sid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const t = transcript(sid, [START, SUB]);
  recordEvent({ session_id: sid, project: 'server', event: 'Stop', tool_name: null, ts: Date.now(), transcript_path: t, cwd: null });
  assert.equal(backfillCwd(getSession(sid)!), true);
  assert.equal(getSession(sid)!.cwd, START);
  assert.equal(getSession(sid)!.project, 'mi-app');
});

test('un transcript fuera de ~/.claude/projects no se lee', async () => {
  const sid = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const outside = join(TMP, 'fuera.jsonl');
  writeFileSync(outside, JSON.stringify({ cwd: '/etc' }) + '\n');
  await post({ session_id: sid, project: 'mi-app', event: 'SessionStart', ts: Date.now(), transcript_path: outside, cwd: START });
  assert.equal(getSession(sid)!.cwd, START);
});

test('un cwd del transcript con caracteres de control no se usa', () => {
  const t = transcript('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', [join(TMP, 'a\x15b'), START]);
  assert.equal(firstCwd(t), START);
});
