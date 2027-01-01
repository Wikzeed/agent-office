import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('../../hooks/agent-office-hook.mjs', import.meta.url));

/** Ejecuta el hook real contra un servidor de prueba y devuelve lo que salió del proceso. */
async function runHook(input: object) {
  const bodies: string[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      bodies.push(body);
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const child = spawn(process.execPath, [HOOK], {
    env: { PATH: process.env.PATH, AGENT_OFFICE_PORT: String((server.address() as AddressInfo).port) },
  });
  let output = '';
  child.stdout.on('data', (c) => (output += c));
  child.stderr.on('data', (c) => (output += c));
  child.stdin.end(JSON.stringify(input));
  const code = await new Promise((r) => child.on('close', r));
  server.close();
  return { code, output, bodies };
}

test('el hook solo envía la lista blanca: ni prompts, ni entradas o salidas, ni mensajes', async () => {
  for (const hook_event_name of ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop']) {
    const { code, output, bodies } = await runHook({
      session_id: 'sesion-de-prueba',
      hook_event_name,
      cwd: '/tmp/proyecto',
      transcript_path: '/tmp/transcript.jsonl',
      tool_name: 'Bash',
      prompt: 'SECRETO',
      tool_input: { command: 'SECRETO' },
      tool_response: { stdout: 'SECRETO' },
      message: 'SECRETO',
      otro_campo: 'SECRETO',
    });
    assert.equal(code, 0);
    assert.equal(output, '', 'el hook no escribe nada');
    assert.equal(bodies.length, 1, hook_event_name);
    assert.ok(!bodies[0].includes('SECRETO'), `${hook_event_name} filtra contenido`);
    assert.deepEqual(Object.keys(JSON.parse(bodies[0])).sort(), [
      'cwd', 'event', 'project', 'session_id', 'tool_name', 'transcript_path', 'ts',
    ]);
  }
});
