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
