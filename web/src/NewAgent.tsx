import { useEffect, useRef, useState } from 'react';
import { listProjects, newAgent, type ProjectOption } from './api';

/** "+ Nuevo agente": abre Claude en un proyecto conocido elegido de la lista. */
export function NewAgent() {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ProjectOption[] | null>(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setMsg(null);
    listProjects()
      .then((list) => {
        setOptions(list);
        setChoice((c) => (list.some((p) => p.id === c) ? c : list[0]?.id ?? ''));
      })
      .catch((e) => setMsg({ ok: false, text: e.message }));
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const launch = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await newAgent(choice);
      setMsg({ ok: true, text: 'Terminal abierta.' });
      setTimeout(() => setOpen(false), 900);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="new-agent" ref={ref}>
      <button className="btn-primary" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog">
        + Nuevo agente
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Nuevo agente">
          <label htmlFor="new-agent-project">Abrir Claude en</label>
          {options === null && !msg && <p className="muted">Cargando proyectos…</p>}
          {options?.length === 0 && <p className="muted">Todavía no hay proyectos con carpeta registrada.</p>}
          {options && options.length > 0 && (
            <>
              <select id="new-agent-project" value={choice} onChange={(e) => setChoice(e.target.value)} autoFocus>
                {options.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <div className="popover-actions">
                <button onClick={() => setOpen(false)} disabled={busy}>Cancelar</button>
                <button className="btn-primary" onClick={launch} disabled={busy || !choice}>
                  {busy ? 'Abriendo…' : 'Abrir'}
                </button>
              </div>
            </>
          )}
          {msg && <p className={msg.ok ? 'ok' : 'error'} role="status">{msg.text}</p>}
        </div>
      )}
    </div>
  );
}
