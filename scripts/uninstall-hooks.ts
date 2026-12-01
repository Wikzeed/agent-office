import { applyChange, isOurs, readSettings, serialize } from './hooks-common.js';

const { text, data } = readSettings();
const next = structuredClone(data);

if (next.hooks) {
  for (const [event, groups] of Object.entries(next.hooks)) {
    const kept = groups
      .map((g) => (g.hooks?.some(isOurs) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) } : g))
      .filter((g) => !Array.isArray(g.hooks) || g.hooks.length > 0);
    if (kept.length) next.hooks[event] = kept;
    else delete next.hooks[event];
  }
  if (Object.keys(next.hooks).length === 0) delete next.hooks;
}

await applyChange(text, serialize(next, text));
