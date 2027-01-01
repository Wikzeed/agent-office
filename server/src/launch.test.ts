import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Base temporal: se fija antes de importar db.ts.
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'agent-office-launch-')));
process.env.AGENT_OFFICE_DB = join(TMP, 'test.db');
const { recordEvent, projectIdOf } = await import('./db.js');
const { createApp, injectToken } = await import('./app.js');
const { allowedOrigins } = await import('./security.js');
const { buildScript, launchArgs, resolveDir } = await import('./launcher.js');
const { parseEvent } = await import('./routes.js');

const TOKEN = 'a'.repeat(64);
const PORT_ORIGIN = 'http://127.0.0.1:4317';
const calls: { file: string; args: string[] }[] = [];

const PROJ = join(TMP, 'mi proyecto');
const GONE = join(TMP, 'borrado');
mkdirSync(PROJ);
mkdirSync(GONE);
const OFFLINE = '11111111-1111-4111-8111-111111111111';
const ACTIVE = '22222222-2222-4222-8222-222222222222';
const GONE_SID = '33333333-3333-4333-8333-333333333333';

const ev = (session_id: string, event: string, cwd: string, project = 'mi proyecto') =>
  recordEvent({ session_id, project, event, tool_name: null, ts: Date.now(), transcript_path: null, cwd });
ev(OFFLINE, 'SessionStart', PROJ);
ev(OFFLINE, 'SessionEnd', PROJ);
ev(ACTIVE, 'SessionStart', PROJ);
ev(GONE_SID, 'SessionStart', GONE, 'borrado');
ev(GONE_SID, 'SessionEnd', GONE, 'borrado');
rmSync(GONE, { recursive: true });

let server: http.Server;
let port = 0;

before(async () => {
  const app = createApp({
    token: TOKEN,
    origins: allowedOrigins(4317, 5173),
    platform: 'darwin',
    distDir: null,
    runner: async (file, args) => void calls.push({ file, args }),
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  port = (server.address() as AddressInfo).port;
});
after(() => {
  server.close();
  rmSync(TMP, { recursive: true, force: true });
});

/** node:http permite falsificar Host y Origin (fetch no). */
function req(method: string, path: string, opts: { headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: opts.headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode!, body }));
    });
    r.on('error', reject);
    if (opts.body) r.write(opts.body);
    r.end();
  });
}

const good = (extra: Record<string, string> = {}) => ({
  host: '127.0.0.1:4317',
  origin: PORT_ORIGIN,
  'sec-fetch-site': 'same-origin',
  'content-type': 'application/json',
  'x-agent-office-token': TOKEN,
  ...extra,
});
const resume = (headers: Record<string, string>, body: unknown = { sessionId: OFFLINE }) =>
  req('POST', '/api/launch/resume', { headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

// ---------- caso válido ----------

test('pedido válido: ejecuta osascript con argumentos separados y la carpeta de la base', async () => {
  calls.length = 0;
  const r = await resume(good());
  assert.equal(r.status, 200, r.body);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'osascript');
  assert.deepEqual(calls[0].args, launchArgs(PROJ, OFFLINE));
  assert.deepEqual(calls[0].args.slice(2), [PROJ, OFFLINE]); // carpeta e id como argv, no dentro del script
  assert.ok(!calls[0].args[1].includes(PROJ), 'la ruta no se interpola en el código AppleScript');
});

test('nuevo agente: solo con el id opaco del proyecto', async () => {
  calls.length = 0;
  const r = await req('POST', '/api/launch/new', { headers: good(), body: JSON.stringify({ projectId: projectIdOf(PROJ) }) });
  assert.equal(r.status, 200, r.body);
  assert.deepEqual(calls[0].args, launchArgs(PROJ));
});

test('el Origin de Vite en desarrollo también es válido', async () => {
  calls.length = 0;
  assert.equal((await resume(good({ origin: 'http://localhost:5173' }))).status, 200);
});

// ---------- CSRF y DNS rebinding ----------

const rejected = async (name: string, headers: Record<string, string>, status: number, body?: unknown) => {
  calls.length = 0;
  const r = await resume(headers, body);
  assert.equal(r.status, status, `${name}: ${r.body}`);
  assert.equal(calls.length, 0, `${name}: no debe ejecutar nada`);
};

test('sin Origin → 403', async () => {
  const h = good();
  delete (h as Record<string, string>).origin;
  await rejected('sin origin', h, 403);
});
test('Origin de otro sitio → 403', () => rejected('origin externo', good({ origin: 'https://evil.example' }), 403));
test('Origin "null" (iframe sandbox / file://) → 403', () => rejected('origin null', good({ origin: 'null' }), 403));
test('Host falso (DNS rebinding) → 403', () => rejected('host', good({ host: 'evil.example:4317' }), 403));
test('Sec-Fetch-Site cross-site → 403', () => rejected('sec-fetch-site', good({ 'sec-fetch-site': 'cross-site' }), 403));
test('sin token → 403', async () => {
  const h = good();
  delete (h as Record<string, string>)['x-agent-office-token'];
  await rejected('sin token', h, 403);
});
test('token incorrecto o de un arranque anterior → 403', () =>
  rejected('token viejo', good({ 'x-agent-office-token': 'b'.repeat(64) }), 403));
test('token de distinto largo → 403 (sin lanzar error)', () =>
  rejected('token corto', good({ 'x-agent-office-token': 'abc' }), 403));
test('text/plain (CSRF con <form>) → 415', () =>
  rejected('text/plain', good({ 'content-type': 'text/plain' }), 415, JSON.stringify({ sessionId: OFFLINE })));
test('application/x-www-form-urlencoded → 415', () =>
  rejected('form', good({ 'content-type': 'application/x-www-form-urlencoded' }), 415, `sessionId=${OFFLINE}`));

test('DELETE de proyectos también exige el token', async () => {
  const h = good();
  delete (h as Record<string, string>)['x-agent-office-token'];
  const r = await req('DELETE', `/api/projects/${encodeURIComponent('mi proyecto')}`, { headers: h });
  assert.equal(r.status, 403);
});

// ---------- solo ids, nunca rutas ni comandos ----------

test('sessionId que no es UUID → 400', () => rejected('no uuid', good(), 400, { sessionId: '../../etc' }));
test('sessionId con comando → 400', () => rejected('inyección', good(), 400, { sessionId: `${OFFLINE}; rm -rf ~` }));
test('sessionId inexistente → 404', () => rejected('no existe', good(), 404, { sessionId: '99999999-9999-4999-8999-999999999999' }));
test('cwd o command en el body se ignoran: la carpeta sale de la base', async () => {
  calls.length = 0;
  const r = await resume(good(), { sessionId: OFFLINE, cwd: '/tmp/evil', command: 'rm -rf ~', dir: '/' });
  assert.equal(r.status, 200);
  assert.deepEqual(calls[0].args.slice(2), [PROJ, OFFLINE]);
});
test('projectId con una ruta → 400', async () => {
  calls.length = 0;
  const r = await req('POST', '/api/launch/new', { headers: good(), body: JSON.stringify({ projectId: '/Users' }) });
  assert.equal(r.status, 400);
  assert.equal(calls.length, 0);
});

// ---------- estado y carpeta ----------

test('sesión activa → 409 (no se duplica)', () => rejected('activa', good(), 409, { sessionId: ACTIVE }));
test('carpeta borrada → 410 y no se ejecuta nada', () => rejected('carpeta borrada', good(), 410, { sessionId: GONE_SID }));
test('fuera de macOS → 501', async () => {
  const app = createApp({ token: TOKEN, origins: allowedOrigins(4317), platform: 'linux', distDir: null, runner: async () => assert.fail() });
  const s = app.listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  const p = (s.address() as AddressInfo).port;
  const r = await fetch(`http://127.0.0.1:${p}/api/launch/resume`, {
    method: 'POST',
    headers: { origin: PORT_ORIGIN, 'content-type': 'application/json', 'x-agent-office-token': TOKEN },
    body: JSON.stringify({ sessionId: OFFLINE }),
  });
  s.close();
  assert.equal(r.status, 501);
});

// ---------- caracteres de control ----------

const CONTROL_NAMES = ['a\rb', 'a\nb', 'a\tb', 'a\x03b', 'a\x15b', 'a\x1bb', 'a\x7fb', 'a\u009bb'];

test('una carpeta con caracteres de control no se abre, ni a través de un enlace', async () => {
  for (const [i, name] of CONTROL_NAMES.entries()) {
    const dir = join(TMP, name);
    mkdirSync(dir);
    assert.equal(await resolveDir(dir), null, JSON.stringify(name));
    const link = join(TMP, `enlace-${i}`);
    symlinkSync(dir, link);
    assert.equal(await resolveDir(link), null, `enlace a ${JSON.stringify(name)}`);
  }
  assert.equal(await resolveDir(PROJ), PROJ); // los espacios siguen valiendo
});

test('retomar una sesión guardada con una carpeta así no ejecuta nada', async () => {
  const dir = join(TMP, 'x\x15y');
  mkdirSync(dir);
  const sid = '44444444-4444-4444-8444-444444444444';
  ev(sid, 'SessionStart', dir, 'x');
  ev(sid, 'SessionEnd', dir, 'x');
  await rejected('control', good(), 410, { sessionId: sid });
});

test('un evento con caracteres de control no guarda la carpeta y limpia los textos', () => {
  for (const name of CONTROL_NAMES) {
    const e = parseEvent({ session_id: 's', event: 'PreToolUse', project: name, tool_name: name, cwd: `/tmp/${name}` })!;
    assert.equal(e.cwd, null, JSON.stringify(name));
    assert.equal(e.project, 'ab');
    assert.equal(e.tool_name, 'ab');
  }
});

// ---------- fugas ----------

test('ni el token ni las rutas aparecen en la API ni en el SSE', async () => {
  const h = { host: '127.0.0.1:4317' };
  const sessions = (await req('GET', '/api/sessions', { headers: h })).body;
  const projects = (await req('GET', '/api/projects', { headers: h })).body;
  const sse = await new Promise<string>((resolve) => {
    const r = http.get({ host: '127.0.0.1', port, path: '/stream', headers: h }, (res) => {
      res.once('data', (c) => {
        resolve(String(c));
        r.destroy();
      });
    });
  });
  for (const [name, body] of [['sessions', sessions], ['projects', projects], ['sse', sse]]) {
    assert.ok(!body.includes(TOKEN), `${name} expone el token`);
    assert.ok(!body.includes(TMP), `${name} expone una ruta`);
  }
  assert.ok(JSON.parse(projects).every((p: object) => Object.keys(p).sort().join() === 'id,label,name'));
});

test('el token solo se inyecta en el HTML', () => {
  const html = injectToken('<html><head><title>x</title></head></html>', TOKEN);
  assert.match(html, new RegExp(`<meta name="agent-office-token" content="${TOKEN}" />`));
});

// ---------- inyección real a través de AppleScript (solo macOS) ----------

test('quoted form of: una carpeta y un id maliciosos no ejecutan nada', { skip: process.platform !== 'darwin' }, async () => {
  const evil = join(TMP, `a b'"; $(touch PWNED1) ;# \`touch PWNED2\``);
  mkdirSync(evil);
  const evilArg = `x'; touch PWNED3; echo '`;
  // AppleScript en modo prueba: devuelve la línea que mandaría a Terminal
  const { stdout } = await run('osascript', ['-e', buildScript(true), evil, evilArg]);
  const line = stdout.replace(/\n$/, '');

  // `claude` falso que imprime dónde corre y qué argumentos recibe
  const bin = join(TMP, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\npwd\nfor a in "$@"; do printf "%s\\n" "$a"; done\n');
  chmodSync(join(bin, 'claude'), 0o755);

  for (const shell of ['/bin/zsh', '/bin/bash', '/bin/sh']) {
    // simula a Terminal ejecutando la línea en la shell del usuario
    const { stdout: out } = await run(shell, ['-c', line], { cwd: TMP, env: { PATH: `${bin}:/usr/bin:/bin` } });
    assert.deepEqual(out.split('\n').slice(0, 3), [evil, '--resume', evilArg], `${shell}: ${out}`);
  }
  for (const f of ['PWNED1', 'PWNED2', 'PWNED3']) {
    assert.ok(!existsSync(join(TMP, f)) && !existsSync(join(evil, f)), `se ejecutó ${f}`);
  }
});
