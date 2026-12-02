import { useEffect, useState } from 'react';
import { EXPECTED_API, health } from './api';
import type { Session } from './types';

/** Sesiones en vivo vía SSE. EventSource reconecta solo y el servidor reenvía el snapshot. */
export function useSessions() {
  const [sessions, setSessions] = useState<Map<string, Session>>(new Map());
  const [connected, setConnected] = useState(false);
  // Aviso cuando el servidor se reinició (token nuevo) o es de una versión anterior.
  const [notice, setNotice] = useState<'restarted' | 'outdated' | null>(null);

  useEffect(() => {
    let boot: string | null = null;
    const check = async () => {
      const h = await health();
      if (!h || h.api < EXPECTED_API) return setNotice('outdated');
      if (boot && h.boot !== boot) setNotice('restarted');
      boot ??= h.boot;
    };
    const es = new EventSource('/stream');
    es.onopen = () => {
      setConnected(true);
      void check(); // al conectar y en cada reconexión
    };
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

  return { sessions: [...sessions.values()], connected, notice };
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
