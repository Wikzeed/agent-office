import { existsSync } from 'node:fs';
import {
  EVENTS, HOOK_SCRIPT, TOOL_EVENTS, applyChange, isOurs, readSettings, serialize,
  type HookGroup,
} from './hooks-common.js';

const { text, data } = readSettings();
const next = structuredClone(data);
next.hooks ??= {};

// Ruta absoluta al node actual: los hooks no siempre heredan el PATH de tu shell (nvm, fnm, etc.).
// Si node viene de Homebrew, usamos el symlink estable (…/bin/node) en vez de la ruta
// versionada del Cellar, que se rompe con cada `brew upgrade node`.
function stableNode(): string {
  const exec = process.execPath;
  const linked = exec.replace(/\/Cellar\/node(@\d+)?\/[^/]+\/bin\/node$/, '/bin/node');
  return linked !== exec && existsSync(linked) ? linked : exec;
}
const command = `"${stableNode()}" "${HOOK_SCRIPT}"`;

for (const event of EVENTS) {
  const groups: HookGroup[] = (next.hooks[event] ??= []);
  if (groups.some((g) => g.hooks?.some(isOurs))) continue; // idempotente
  const hooks = [{ type: 'command', command, timeout: 1 }];
  const group: HookGroup = TOOL_EVENTS.has(event) ? { matcher: '*', hooks } : { hooks };
  groups.push(group);
}

await applyChange(text, serialize(next, text));
