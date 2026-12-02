import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Base de datos temporal: se fija antes de importar db.ts (que la abre al cargarse).
const TMP = mkdtempSync(join(tmpdir(), 'agent-office-test-'));
process.env.AGENT_OFFICE_DB = join(TMP, 'test.db');
after(() => rmSync(TMP, { recursive: true, force: true }));
const { recordEvent, removeProject, listSessions, db } = await import('./db.js');

const ev = (session_id: string, project: string, event: string, ts = Date.now()) =>
  recordEvent({ session_id, project, event, tool_name: null, ts, transcript_path: null, cwd: null });

test('quitar un proyecto borra sus sesiones, eventos y tokens, y no toca otros', () => {
  ev('a1', 'alpha', 'SessionStart');
  ev('a2', 'alpha', 'SessionStart');
  ev('b1', 'beta', 'SessionStart');
  db.prepare(`INSERT INTO transcript_messages VALUES ('a1','m1',NULL,1,1,1,1,1,0.1)`).run();

  assert.deepEqual(removeProject('alpha').sort(), ['a1', 'a2']);
  assert.deepEqual(listSessions().map((s) => s.project), ['beta']);
  assert.equal((db.prepare(`SELECT COUNT(*) c FROM events WHERE session_id IN ('a1','a2')`).get() as { c: number }).c, 0);
  assert.equal((db.prepare(`SELECT COUNT(*) c FROM transcript_messages WHERE session_id = 'a1'`).get() as { c: number }).c, 0);
});

test('los eventos de una sesión quitada se ignoran (no la recrean)', () => {
  assert.equal(ev('a1', 'alpha', 'PreToolUse'), null);
  assert.equal(ev('a1', 'alpha', 'Stop'), null);
  assert.equal(listSessions().some((s) => s.project === 'alpha'), false);
});

test('una sesión nueva en la misma carpeta vuelve a aparecer', () => {
  const s = ev('a3', 'alpha', 'SessionStart');
  assert.equal(s?.project, 'alpha');
  assert.equal(listSessions().filter((x) => x.project === 'alpha').length, 1);
});

test('retomar una sesión quitada (SessionStart) la trae de vuelta', () => {
  assert.equal(ev('a1', 'alpha', 'SessionStart')?.session_id, 'a1');
  assert.notEqual(ev('a1', 'alpha', 'Stop'), null);
});

test('quitar un proyecto inexistente no hace nada', () => {
  assert.deepEqual(removeProject('no-existe'), []);
});
