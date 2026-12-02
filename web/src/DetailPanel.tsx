import { useEffect, useState } from 'react';
import { fmtAgo, fmtDuration, fmtFull, fmtTokens, fmtUsd } from './format';
import { removeProject, resumeSession } from './api';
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

/** "Abrir terminal" para una sesión: solo offline (si está abierta, retomarla la duplicaría). */
function ResumeButton({ s, primary, onResult }: { s: Session; primary?: boolean; onResult: (ok: boolean, text: string) => void }) {
  const [busy, setBusy] = useState(false);
  if (s.state !== 'offline') {
    return <button className={primary ? 'btn-primary' : 'btn-small'} disabled title="La sesión sigue abierta en una terminal">Ya está abierta</button>;
  }
  if (!s.has_cwd) {
    return <button className={primary ? 'btn-primary' : 'btn-small'} disabled title="No hay carpeta registrada para esta sesión">Sin carpeta</button>;
  }
  const go = async () => {
    setBusy(true);
    try {
      await resumeSession(s.session_id);
      onResult(true, `Terminal abierta: retomando ${s.session_id.slice(0, 8)}.`);
    } catch (e) {
      onResult(false, (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className={primary ? 'btn-primary' : 'btn-small'} onClick={go} disabled={busy} title={`claude --resume ${s.session_id}`}>
      {busy ? 'Abriendo…' : 'Abrir terminal'}
    </button>
  );
}

export function DetailPanel({ project, onClose, onRemoved }: { project: Project; onClose: () => void; onRemoved: () => void }) {
  const now = useNow(1000);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [launchMsg, setLaunchMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const onResult = (ok: boolean, text: string) => setLaunchMsg({ ok, text });
  // al cambiar de proyecto, se cancela cualquier confirmación pendiente
  useEffect(() => {
    setConfirming(false);
    setError(null);
    setLaunchMsg(null);
  }, [project.name]);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await removeProject(project.name);
      onRemoved();
    } catch (e) {
      setError(`No se pudo quitar: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const active_ = project.sessions.filter((s) => s.state === 'working' || s.state === 'waiting').length;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirming) setConfirming(false); // Esc primero cancela la confirmación
      else onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, confirming]);

  const sum = (k: 'tokens_in' | 'tokens_out' | 'cache_read' | 'cache_write') =>
    project.sessions.reduce((a, s) => a + s[k], 0);
  const totals = { tokens_in: sum('tokens_in'), tokens_out: sum('tokens_out'), cache_read: sum('cache_read'), cache_write: sum('cache_write') };
  const latest = project.sessions.reduce((a, s) => (s.last_event_at > a.last_event_at ? s : a));
  // sesión a retomar con el botón principal: la offline más reciente; si no hay, la más reciente
  const offline = project.sessions.filter((x) => x.state === 'offline').sort((a, b) => b.last_event_at - a.last_event_at);
  const resumeTarget = offline.find((x) => x.has_cwd) ?? offline[0] ?? latest;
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

      <div className="panel-actions">
        <ResumeButton s={resumeTarget} primary onResult={onResult} />
        {resumeTarget.state !== 'offline' && (
          <span className="muted">Para trabajar en paralelo usa “+ Nuevo agente”.</span>
        )}
      </div>
      {launchMsg && <p className={launchMsg.ok ? 'ok' : 'error'} role="status">{launchMsg.text}</p>}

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
                  <span className="spacer" />
                  <ResumeButton s={s} onResult={onResult} />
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

      <section className="danger">
        {!confirming ? (
          <button className="btn-danger-outline" onClick={() => setConfirming(true)}>
            Quitar de la oficina
          </button>
        ) : (
          <div className="confirm" role="alertdialog" aria-labelledby="confirm-title" aria-describedby="confirm-desc">
            <p id="confirm-title"><strong>¿Quitar “{project.name}” de la oficina?</strong></p>
            <p id="confirm-desc">
              {project.sessions.length === 1 ? 'Se borra su sesión' : `Se borran sus ${project.sessions.length} sesiones`}, los
              eventos y el historial de tokens de la base de datos.
              {active_ === 1 && ' Hay una sesión activa: dejará de mostrarse.'}
              {active_ > 1 && ` Hay ${active_} sesiones activas: dejarán de mostrarse.`} Volverá a aparecer si abres una
              sesión nueva de Claude Code en esa carpeta.
            </p>
            <div className="confirm-actions">
              <button onClick={() => setConfirming(false)} disabled={busy} autoFocus>Cancelar</button>
              <button className="btn-danger" onClick={remove} disabled={busy}>
                {busy ? 'Quitando…' : 'Quitar'}
              </button>
            </div>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </aside>
  );
}
