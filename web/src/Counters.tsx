import { fmtUsd } from './format';
import { NewAgent } from './NewAgent';
import { COST_NOTE, STATE_META, STATE_ORDER, type Session } from './types';

interface Props {
  sessions: Session[];
  connected: boolean;
  hideOffline: boolean;
  onHideOffline: (v: boolean) => void;
}

export function Counters({ sessions, connected, hideOffline, onHideOffline }: Props) {
  const count = (st: string) => sessions.filter((s) => s.state === st).length;
  const cost = sessions.reduce((a, s) => a + s.cost_usd, 0);

  return (
    <header className="topbar">
      <h1>Agent Office</h1>
      <div className="tiles">
        {STATE_ORDER.map((st) => {
          const m = STATE_META[st];
          return (
            <div
              key={st}
              className={`tile tile-${st}${st === 'offline' && hideOffline ? ' tile-hidden' : ''}`}
              aria-label={`${m.label}: ${count(st)}`}
            >
              <div className="tile-label">
                <span className="dot" style={{ background: m.color }}>{st === 'idle' ? '' : m.glyph}</span>
                {m.label}
              </div>
              <div className="tile-value">{count(st)}</div>
              {st === 'offline' && hideOffline && <div className="tile-note">ocultos en la oficina</div>}
            </div>
          );
        })}
        <div className="tile tile-cost" title={COST_NOTE}>
          <div className="tile-label">Costo equivalente API <span className="info" aria-hidden>ⓘ</span></div>
          <div className="tile-value">{fmtUsd(cost)}</div>
          <div className="tile-note">No se cobra en el plan Pro</div>
        </div>
      </div>
      <NewAgent />
      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={hideOffline}
          onChange={(e) => onHideOffline(e.target.checked)}
        />
        <span className="switch-track" aria-hidden />
        Ocultar offline
      </label>
      <div className={`conn ${connected ? 'on' : 'off'}`} title={connected ? 'Conectado al servidor (SSE)' : 'Reconectando…'}>
        {connected ? '● en vivo' : '○ reconectando…'}
      </div>
    </header>
  );
}
