import { useEffect, useState } from 'react';
import type { Session } from './types';

/** Sesiones en vivo vía SSE. EventSource reconecta solo y el servidor reenvía el snapshot. */
export function useSessions() {
  const [sessions, setSessions] = useState<Map<string, Session>>(new Map());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const es = new EventSource('/stream');
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener('snapshot', (e) => {
      const list: Session[] = JSON.parse((e as MessageEvent).data);
      setSessions(new Map(list.map((s) => [s.session_id, s])));
    });
    es.addEventListener('project:removed', (e) => {
      const { project } = JSON.parse((e as MessageEvent).data) as { project: string };
      setSessions((m) => new Map([...m].filter(([, s]) => s.project !== project)));
    });
    es.addEventListener('session:update', (e) => {
      const s: Session = JSON.parse((e as MessageEvent).data);
      setSessions((m) => new Map(m).set(s.session_id, s));
    });
    return () => es.close();
  }, []);

  return { sessions: [...sessions.values()], connected };
}

/** Reloj que se actualiza cada `ms` para tiempos en vivo. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Booleano que se recuerda en localStorage (tolerante a modo privado o storage bloqueado). */
export function usePersistentBool(key: string, initial: boolean) {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? initial : v === 'true';
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, String(value));
    } catch {}
  }, [key, value]);
  return [value, setValue] as const;
}

/** Quita un proyecto de la oficina (borra sus sesiones del servidor). */
export async function removeProject(name: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(name)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
}
