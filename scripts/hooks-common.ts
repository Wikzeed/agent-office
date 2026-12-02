import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createTwoFilesPatch } from 'diff';

export const SETTINGS = process.env.CLAUDE_SETTINGS_PATH ?? join(homedir(), '.claude', 'settings.json');
export const MARKER = 'agent-office-hook.mjs';
export const HOOK_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'hooks', MARKER);
export const EVENTS = [
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'Notification', 'Stop', 'SessionEnd',
] as const;
export const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse']);

export interface HookCommand { type: string; command?: string; timeout?: number; [k: string]: unknown }
export interface HookGroup { matcher?: string; hooks: HookCommand[]; [k: string]: unknown }
export type Settings = { hooks?: Record<string, HookGroup[]>; [k: string]: unknown };

/**
 * Ruta absoluta a node. Si viene de Homebrew, usa el symlink estable (…/bin/node) en vez de la
 * ruta versionada del Cellar, que se rompe con cada `brew upgrade node`.
 */
export function stableNode(): string {
  const exec = process.execPath;
  const linked = exec.replace(/\/Cellar\/node(@\d+)?\/[^/]+\/bin\/node$/, '/bin/node');
  return linked !== exec && existsSync(linked) ? linked : exec;
}

export const isOurs = (h: HookCommand) => typeof h.command === 'string' && h.command.includes(MARKER);

export function readSettings(): { text: string; data: Settings } {
  if (!existsSync(SETTINGS)) return { text: '', data: {} };
  const text = readFileSync(SETTINGS, 'utf8');
  return { text, data: text.trim() ? JSON.parse(text) : {} };
}

/** Serializa respetando el estilo del original (indentación y salto de línea final). */
export function serialize(s: Settings, original: string): string {
  const indent = original.match(/^\{\r?\n([ \t]+)"/)?.[1] ?? 2;
  const body = JSON.stringify(s, null, indent);
  return original === '' || original.endsWith('\n') ? body + '\n' : body;
}

export function printDiff(before: string, after: string) {
  const patch = createTwoFilesPatch(SETTINGS, SETTINGS + ' (nuevo)', before, after, '', '', { context: 3 });
  for (const line of patch.split('\n').slice(2)) {
    if (line.startsWith('+')) console.log(`\x1b[32m${line}\x1b[0m`);
    else if (line.startsWith('-')) console.log(`\x1b[31m${line}\x1b[0m`);
    else if (line.startsWith('@@')) console.log(`\x1b[36m${line}\x1b[0m`);
    else console.log(line);
  }
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Muestra el diff, pide confirmación (salvo --yes), hace backup y escribe. */
export async function applyChange(before: string, after: string) {
  if (before === after) {
    console.log('No hay cambios que aplicar: settings.json ya está en el estado deseado.');
    return;
  }
  printDiff(before, after);
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) {
    console.log('\n(--dry-run) No se escribió nada.');
    return;
  }
  if (!args.includes('--yes')) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question(`\n¿Aplicar estos cambios a ${SETTINGS}? [y/N] `)).trim().toLowerCase();
    rl.close();
    if (answer !== 'y' && answer !== 'yes' && answer !== 's' && answer !== 'si' && answer !== 'sí') {
      console.log('Cancelado. No se escribió nada.');
      return;
    }
  }
  if (existsSync(SETTINGS)) {
    const backup = `${SETTINGS}.bak-${stamp()}`;
    copyFileSync(SETTINGS, backup);
    console.log(`Backup: ${backup}`);
  }
  writeFileSync(SETTINGS, after);
  console.log(`Listo: ${SETTINGS} actualizado.`);
}
