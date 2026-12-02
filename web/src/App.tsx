import { useCallback, useEffect, useMemo, useState } from 'react';
import { Counters } from './Counters';
import { DetailPanel } from './DetailPanel';
import { Office } from './Office';
import { groupProjects } from './projects';
import { useNow, usePersistentBool, useSessions } from './useSessions';

export function App() {
  const { sessions, connected, notice } = useSessions();
  const now = useNow(60_000); // solo para el filtro de 24 h
  const [showAll, setShowAll] = useState(false);
  const [hideOffline, setHideOffline] = usePersistentBool('agentOffice.hideOffline', false);
  // El proyecto seleccionado vive en la URL (#p=nombre): se puede enlazar y sobrevive a recargas.
  const [selected, setSelected] = useState<string | null>(() =>
    new URLSearchParams(location.hash.slice(1)).get('p'),
  );
  useEffect(() => {
    history.replaceState(null, '', selected ? `#p=${encodeURIComponent(selected)}` : location.pathname);
  }, [selected]);

  // 1) filtro de 24 h → lo que cuentan los contadores (el contador Offline sigue siendo real)
  const counted = useMemo(
    () => groupProjects(sessions, now, showAll).flatMap((p) => p.sessions),
    [sessions, now, showAll],
  );
  // 2) "Ocultar offline" → lo que se dibuja en la oficina
  const projects = useMemo(
    () => groupProjects(hideOffline ? counted.filter((s) => s.state !== 'offline') : counted, now, true),
    [counted, hideOffline, now],
  );
  const current = projects.find((p) => p.name === selected) ?? null;
  const close = useCallback(() => setSelected(null), []);
  const olderHidden = sessions.length - counted.length;

  return (
    <div className="app">
      {notice && (
        <div className="banner" role="alert">
          {notice === 'outdated'
            ? 'El servidor está desactualizado: reinícialo (Ctrl+C y npm start) y recarga la página.'
            : 'El servidor se reinició. Recarga la página para seguir usando los botones.'}
          {notice === 'restarted' && <button onClick={() => location.reload()}>Recargar</button>}
        </div>
      )}
      <Counters sessions={counted} connected={connected} hideOffline={hideOffline} onHideOffline={setHideOffline} />
      <main className={current ? 'with-panel' : ''}>
        <Office projects={projects} selected={selected} onSelect={setSelected} />
        {current && <DetailPanel project={current} onClose={close} onRemoved={close} />}
      </main>
      <footer className="footer">
        {hideOffline ? (
          <span>Proyectos offline ocultos. Desactiva “Ocultar offline” arriba para verlos.</span>
        ) : (
          <label>
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            Mostrar proyectos offline de hace más de 24 h{olderHidden > 0 && !showAll ? ` (${olderHidden} ocultas)` : ''}
          </label>
        )}
      </footer>
    </div>
  );
}
