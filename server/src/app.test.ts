import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TMP = mkdtempSync(join(tmpdir(), 'agent-office-app-'));
process.env.AGENT_OFFICE_DB = join(TMP, 'test.db');
after(() => rmSync(TMP, { recursive: true, force: true }));
const { createApp, API_VERSION } = await import('./app.js');

const TOKEN = 'e'.repeat(64);
const DIST = join(TMP, 'dist');
mkdirSync(DIST);
writeFileSync(join(DIST, 'index.html'), '<html><head><script src="/assets/v1.js"></script></head></html>');

const app = createApp({ token: TOKEN, origins: new Set(), runner: async () => {}, distDir: DIST, bootId: 'arranque-1' });
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test('/api/health da versión de API e id de arranque, nunca el token', async () => {
  const body = await (await fetch(`${base}/api/health`)).text();
  assert.deepEqual(JSON.parse(body), { api: API_VERSION, boot: 'arranque-1' });
  assert.ok(!body.includes(TOKEN));
});

test('index.html se lee en cada pedido (sirve el build nuevo, con el token)', async () => {
  assert.match(await (await fetch(`${base}/`)).text(), /v1\.js[\s\S]*agent-office-token/);
  writeFileSync(join(DIST, 'index.html'), '<html><head><script src="/assets/v2.js"></script></head></html>');
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /v2\.js/);
  assert.ok(html.includes(TOKEN));
});

test('una ruta inexistente responde 404 sin JSON (así la página detecta un servidor viejo)', async () => {
  const res = await fetch(`${base}/api/no-existe`, { method: 'DELETE' });
  assert.equal(res.status, 404);
  assert.ok(!(res.headers.get('content-type') ?? '').includes('application/json'));
});

test('ninguna respuesta se puede cargar dentro de un marco', async () => {
  for (const path of ['/', '/index.html', '/api/sessions', '/api/projects', '/no-existe']) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', path);
    // en el 404 Express pone su propia CSP; ahí basta X-Frame-Options
    if (res.ok) assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'", path);
    await res.arrayBuffer();
  }
});

test('un Host ajeno (DNS rebinding) recibe 403 también al leer, sin token ni datos', async () => {
  for (const path of ['/', '/index.html', '/api/health', '/api/sessions', '/api/projects', '/stream']) {
    const res = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      // node:http permite falsificar Host (fetch no)
      const req = http.get(`${base}${path}`, { headers: { host: 'evil.example' } }, (r) => {
        let body = '';
        r.on('data', (c) => {
          body += c;
          if (r.statusCode === 200) req.destroy(); // /stream no termina solo
        });
        r.on('close', () => resolve({ status: r.statusCode!, body }));
      });
      req.on('error', reject);
    });
    assert.equal(res.status, 403, path);
    assert.equal(res.body, '', path);
  }
});
