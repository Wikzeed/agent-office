import { STATE_META, type Project, type Session } from './types';

const DAY = 24 * 3600_000;

/** Agrupa sesiones por proyecto. El estado del escritorio es el más urgente de sus sesiones. */
export function groupProjects(sessions: Session[], now: number, showAll: boolean): Project[] {
  const by = new Map<string, Session[]>();
  for (const s of sessions) {
    if (!showAll && s.state === 'offline' && now - s.last_event_at > DAY) continue;
    by.set(s.project, [...(by.get(s.project) ?? []), s]);
  }
  return [...by.entries()]
    .map(([name, list]) => {
      list.sort((a, b) => STATE_META[b.state].rank - STATE_META[a.state].rank || b.last_event_at - a.last_event_at);
      return {
        name,
        sessions: list,
        state: list[0].state,
        cost: list.reduce((a, s) => a + s.cost_usd, 0),
        lastEventAt: Math.max(...list.map((s) => s.last_event_at)),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name)); // orden estable: los escritorios no saltan de lugar
}
