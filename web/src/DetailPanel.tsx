import { useEffect } from 'react';
import { fmtAgo, fmtDuration, fmtFull, fmtTokens, fmtUsd } from './format';
import { useNow } from './useSessions';
import { COST_NOTE, STATE_META, type Project, type Session } from './types';

function Chip({ s }: { s: Session['state'] }) {
  const m = STATE_META[s];
  return (
    <span className="chip">
      <span className="dot" style={{ background: m.color }}>{s === 'idle' ? '' : m.glyph}</span>
      {m.label}
    </span>
  );
}

function Tokens({ s }: { s: Pick<Session, 'tokens_in' | 'tokens_out' | 'cache_read' | 'cache_write'> }) {
  return (
    <dl className="tokens">
      <div><dt>Entrada</dt><dd title={fmtFull(s.tokens_in)}>{fmtTokens(s.tokens_in)}</dd></div>
      <div><dt>Salida</dt><dd title={fmtFull(s.tokens_out)}>{fmtTokens(s.tokens_out)}</dd></div>
      <div><dt>Caché (lectura)</dt><dd title={fmtFull(s.cache_read)}>{fmtTokens(s.cache_read)}</dd></div>
      <div><dt>Caché (escritura)</dt><dd title={fmtFull(s.cache_write)}>{fmtTokens(s.cache_write)}</dd></div>
    </dl>
  );
}

export function DetailPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  const now = useNow(1000);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const sum = (k: 'tokens_in' | 'tokens_out' | 'cache_read' | 'cache_write') =>
    project.sessions.reduce((a, s) => a + s[k], 0);
  const totals = { tokens_in: sum('tokens_in'), tokens_out: sum('tokens_out'), cache_read: sum('cache_read'), cache_write: sum('cache_write') };
  const latest = project.sessions.reduce((a, s) => (s.last_event_at > a.last_event_at ? s : a));
  const active = (s: Session) => (s.ended_at ?? (s.state === 'offline' ? s.last_event_at : now)) - s.started_at;

  return (
    <aside className="panel" aria-label={`Detalle de ${project.name}`}>
      <div className="panel-head">
        <div>
          <h2>{project.name}</h2>
          <Chip s={project.state} />
        </div>
        <button className="close" onClick={onClose} aria-label="Cerrar">✕</button>
      </div>

      <section>
        <dl className="facts">
          <div><dt>Última herramienta</dt><dd>{latest.tool_in_progress ? <>{latest.tool_in_progress} <em>(en curso)</em></> : latest.last_tool ?? '—'}</dd></div>
          <div><dt>Tiempo activo</dt><dd>{fmtDuration(Math.max(...project.sessions.map(active)))}</dd></div>
          <div><dt>Última actividad</dt><dd>{fmtAgo(project.lastEventAt, now)}</dd></div>
          <div><dt>Sesiones</dt><dd>{project.sessions.length}</dd></div>
        </dl>
      </section>

      <section>
        <h3>Tokens</h3>
        <Tokens s={totals} />
      </section>

      <section className="cost">
        <h3>Costo equivalente API</h3>
        <div className="cost-value">{fmtUsd(project.cost)}</div>
        <p className="note">{COST_NOTE}</p>
      </section>

      {project.sessions.length > 0 && (
        <section>
          <h3>Sesiones</h3>
          <ul className="sessions">
            {project.sessions.map((s) => (
              <li key={s.session_id}>
                <div className="session-head">
                  <Chip s={s.state} />
                  <code title={s.session_id}>{s.session_id.slice(0, 8)}</code>
                  <span className="muted">{s.model ?? ''}</span>
                </div>
                <div className="session-meta">
                  <span>{s.tool_in_progress ? `${s.tool_in_progress} (en curso)` : s.last_tool ?? 'sin herramientas'}</span>
                  <span>· activo {fmtDuration(active(s))}</span>
                  <span>· {fmtAgo(s.last_event_at, now)}</span>
                </div>
                <div className="session-meta">
                  <span>{fmtTokens(s.tokens_in)} in · {fmtTokens(s.tokens_out)} out · {fmtTokens(s.cache_read + s.cache_write)} caché</span>
                  <span>· {fmtUsd(s.cost_usd)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
