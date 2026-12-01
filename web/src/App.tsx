import { useCallback, useEffect, useMemo, useState } from 'react';
import { Counters } from './Counters';
import { DetailPanel } from './DetailPanel';
import { Office } from './Office';
import { groupProjects } from './projects';
import { useNow, useSessions } from './useSessions';

export function App() {
  const { sessions, connected } = useSessions();
  const now = useNow(60_000); // solo para el filtro de 24 h
  const [showAll, setShowAll] = useState(false);
  // El proyecto seleccionado vive en la URL (#p=nombre): se puede enlazar y sobrevive a recargas.
  const [selected, setSelected] = useState<string | null>(() =>
    new URLSearchParams(location.hash.slice(1)).get('p'),
  );
  useEffect(() => {
    history.replaceState(null, '', selected ? `#p=${encodeURIComponent(selected)}` : location.pathname);
  }, [selected]);

  const projects = useMemo(() => groupProjects(sessions, now, showAll), [sessions, now, showAll]);
  const visibleSessions = useMemo(() => projects.flatMap((p) => p.sessions), [projects]);
  const current = projects.find((p) => p.name === selected) ?? null;
  const close = useCallback(() => setSelected(null), []);
  const hidden = sessions.length - visibleSessions.length;

  return (
    <div className="app">
      <Counters sessions={visibleSessions} connected={connected} />
      <main className={current ? 'with-panel' : ''}>
        <Office projects={projects} selected={selected} onSelect={setSelected} />
        {current && <DetailPanel project={current} onClose={close} />}
      </main>
      <footer className="footer">
        <label>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Mostrar proyectos offline de hace más de 24 h{hidden > 0 && !showAll ? ` (${hidden} ocultas)` : ''}
        </label>
      </footer>
    </div>
  );
}
