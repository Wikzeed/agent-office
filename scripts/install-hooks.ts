import {
  EVENTS, HOOK_SCRIPT, TOOL_EVENTS, applyChange, isOurs, readSettings, serialize, stableNode,
  type HookGroup,
} from './hooks-common.js';

const { text, data } = readSettings();
const next = structuredClone(data);
next.hooks ??= {};

// Ruta absoluta al node actual: los hooks no siempre heredan el PATH de tu shell (nvm, fnm, etc.).
const command = `"${stableNode()}" "${HOOK_SCRIPT}"`;

for (const event of EVENTS) {
  const groups: HookGroup[] = (next.hooks[event] ??= []);
  if (groups.some((g) => g.hooks?.some(isOurs))) continue; // idempotente
  const hooks = [{ type: 'command', command, timeout: 1 }];
  const group: HookGroup = TOOL_EVENTS.has(event) ? { matcher: '*', hooks } : { hooks };
  groups.push(group);
}

await applyChange(text, serialize(next, text));
