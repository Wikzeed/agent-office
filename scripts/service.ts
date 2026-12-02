// Servicio de macOS (LaunchAgent) para que el servidor corra sin una terminal abierta.
//   npm run service:install    → escribe el plist (muestra el contenido y pide confirmación) y lo carga
//   npm run service:uninstall  → lo detiene y borra el plist (los logs se conservan)
//   npm run service:restart    → recompila el frontend y reinicia (úsalo tras un git pull)
//   npm run service:status     → estado de launchd y del servidor
//   npm run service:logs       → sigue el log en vivo
//   npm run service:plist      → muestra el plist que se instalaría (no escribe nada)
// Todo se ejecuta con execFile y argumentos separados (sin shell).
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { config } from '../server/src/config.js';
import { stableNode } from './hooks-common.js';

const run = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LABEL = 'local.agent-office.server';
const PLIST = join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const LOG_DIR = join(homedir(), 'Library', 'Logs', 'agent-office');
const LOG = join(LOG_DIR, 'server.log');
const DOMAIN = `gui/${process.getuid!()}`;
const TARGET = `${DOMAIN}/${LABEL}`;
const args = process.argv.slice(3);

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function plist(): string {
  // Un solo proceso (node con el loader de tsx), sin el CLI de tsx: así launchd vigila al
  // servidor mismo y nunca queda un hijo huérfano ocupando el puerto.
  const program = [stableNode(), '--import', 'tsx', 'src/index.ts'];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${program.map((a) => `    <string>${xml(a)}</string>`).join('\n')}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(join(ROOT, 'server'))}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(LOG)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(LOG)}</string>
</dict>
</plist>
`;
}

async function loaded(): Promise<{ state: string; pid: string | null } | null> {
  try {
    const { stdout } = await run('launchctl', ['print', TARGET]);
    return { state: stdout.match(/^\s*state = (.+)$/m)?.[1] ?? '?', pid: stdout.match(/^\s*pid = (\d+)$/m)?.[1] ?? null };
  } catch {
    return null;
  }
}

const portOpen = () =>
  new Promise<boolean>((resolve) => {
    const s = connect(config.port, '127.0.0.1');
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });

async function health(timeoutMs = 0): Promise<{ api: number } | null> {
  const until = Date.now() + timeoutMs;
  do {
    try {
      const r = await fetch(`http://127.0.0.1:${config.port}/api/health`);
      if (r.ok) return (await r.json()) as { api: number };
    } catch {}
    if (Date.now() < until) await new Promise((r) => setTimeout(r, 500));
  } while (Date.now() < until);
  return null;
}

/** bootout es asíncrono: esperamos a que launchd suelte el servicio antes de volver a cargarlo. */
async function unload() {
  if (!(await loaded())) return;
  await run('launchctl', ['bootout', TARGET]).catch(() => {});
  for (let i = 0; i < 40 && (await loaded()); i++) await new Promise((r) => setTimeout(r, 250));
}

async function load() {
  try {
    await run('launchctl', ['bootstrap', DOMAIN, PLIST]);
  } catch {
    await new Promise((r) => setTimeout(r, 1500)); // un reintento por si launchd seguía ocupado
    await run('launchctl', ['bootstrap', DOMAIN, PLIST]);
  }
}

async function build() {
  console.log('Compilando el frontend…');
  await run('npm', ['run', 'build'], { cwd: ROOT });
}

async function confirm(question: string) {
  if (args.includes('--yes')) return true;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
  rl.close();
  return ['y', 'yes', 's', 'si', 'sí'].includes(a);
}

async function waitUp() {
  const h = await health(15_000);
  if (h) console.log(`✓ Servidor arriba en http://127.0.0.1:${config.port} (API ${h.api}).`);
  else console.log(`✗ El servidor no respondió. Revisa el log: ${LOG}`);
  return !!h;
}

const commands: Record<string, () => Promise<unknown>> = {
  async install() {
    if (process.platform !== 'darwin') throw new Error('El servicio solo existe para macOS.');
    if (!(await loaded()) && (await portOpen())) {
      console.log(
        `El puerto ${config.port} ya está en uso (¿tienes "npm start" corriendo en una terminal?).\n` +
          'Detenlo con Ctrl+C y vuelve a correr este comando.',
      );
      process.exitCode = 1;
      return;
    }
    const content = plist();
    const same = existsSync(PLIST) && readFileSync(PLIST, 'utf8') === content;
    console.log(`Se ${same ? 'reutiliza' : 'escribirá'}: ${PLIST}\n\n${content}`);
    console.log(`Logs: ${LOG}\nArranca al iniciar sesión y se reinicia si se cae.\n`);
    if (!(await confirm('¿Instalar el servicio?'))) return console.log('Cancelado. No se escribió nada.');
    await build();
    mkdirSync(LOG_DIR, { recursive: true });
    mkdirSync(dirname(PLIST), { recursive: true });
    await unload();
    writeFileSync(PLIST, content);
    await load();
    await waitUp();
  },

  async uninstall() {
    if (!existsSync(PLIST) && !(await loaded())) return console.log('El servicio no está instalado.');
    if (!(await confirm(`¿Detener el servicio y borrar ${PLIST}?`))) return console.log('Cancelado.');
    await unload();
    rmSync(PLIST, { force: true });
    console.log(`Servicio desinstalado. Los logs quedan en ${LOG_DIR}.`);
  },

  async restart() {
    if (!(await loaded())) return console.log('El servicio no está instalado: usa npm run service:install.');
    await build();
    await run('launchctl', ['kickstart', '-k', TARGET]);
    console.log('Reiniciado. Recarga la página del dashboard.');
    await waitUp();
  },

  async status() {
    const l = await loaded();
    console.log(`launchd:  ${l ? `${l.state}${l.pid ? ` (pid ${l.pid})` : ''}` : 'no instalado'}`);
    console.log(`plist:    ${existsSync(PLIST) ? PLIST : '(no existe)'}`);
    const h = await health();
    console.log(`servidor: ${h ? `respondiendo en http://127.0.0.1:${config.port} (API ${h.api})` : 'no responde'}`);
    console.log(`logs:     ${LOG}`);
  },

  async plist() {
    process.stdout.write(plist());
  },

  async logs() {
    if (!existsSync(LOG)) return console.log(`Todavía no hay log en ${LOG}.`);
    spawn('tail', ['-n', '50', '-f', LOG], { stdio: 'inherit' });
  },
};

const cmd = process.argv[2] ?? '';
if (!commands[cmd]) {
  console.log(`Uso: tsx scripts/service.ts <${Object.keys(commands).join('|')}> [--yes]`);
  process.exitCode = 1;
} else {
  await commands[cmd]().catch((e) => {
    console.error(`Error: ${(e as Error).message}`);
    process.exitCode = 1;
  });
}
