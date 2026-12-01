import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Desk, DeskLabel } from './Desk';
import { Lounge } from './Lounge';
import { diamond, iso } from './iso';
import type { Project, Session } from './types';

interface Props {
  projects: Project[];
  selected: string | null;
  onSelect: (name: string | null) => void;
}

type VB = { x: number; y: number; w: number; h: number };
const SPACING = 3;
const WALL = 64;
const MIN_W = 250;
const MAX_W = 12000;

export function Office({ projects, selected, onSelect }: Props) {
  const idle: Session[] = useMemo(
    () => projects.flatMap((p) => p.sessions.filter((s) => s.state === 'idle')),
    [projects],
  );

  // --- layout en grilla isométrica ---
  const n = Math.max(projects.length, 1);
  const cols = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(n))));
  const rows = Math.max(1, Math.ceil(n / cols));
  const W = cols * SPACING + 0.4;
  const D = rows * SPACING + 0.4;
  const L = { gx: W + 0.8, gy: 0, w: 3.6, d: Math.max(D, 1.25 + Math.ceil(Math.min(idle.length, 9) / 3) * 0.9 + 0.8, 3.6) };
  const totalW = L.gx + L.w;
  const totalD = Math.max(D, L.d);

  const fitBox = useMemo<VB>(() => {
    const left = iso(0, totalD).x - 90;
    const right = iso(totalW, 0).x + 90;
    const top = iso(0, 0, WALL).y - 40;
    const bottom = iso(totalW, totalD).y + 70;
    return { x: left, y: top, w: right - left, h: bottom - top };
  }, [totalW, totalD]);

  const [vb, setVb] = useState<VB>(fitBox);
  useEffect(() => setVb(fitBox), [fitBox]); // reencuadrar cuando cambia el tamaño de la oficina

  // --- zoom con Ctrl + scroll (y pellizco en trackpad, que llega como ctrl+wheel) ---
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return; // scroll normal: no tocamos nada
      e.preventDefault(); // evita el zoom de página del navegador
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const f = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * 0.01)));
      setVb((v) => {
        const w = Math.min(MAX_W, Math.max(MIN_W, v.w * f));
        const k = w / v.w;
        return { x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w, h: v.h * k };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  // --- paneo arrastrando el fondo ---
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const svg = svgRef.current;
    if (!d || !svg) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) svg.setPointerCapture(e.pointerId);
    d.moved = true;
    const r = svg.getBoundingClientRect();
    setVb((v) => {
      const s = Math.max(v.w / r.width, v.h / r.height); // escala de preserveAspectRatio="meet"
      return { ...v, x: v.x - dx * s, y: v.y - dy * s };
    });
    d.x = e.clientX;
    d.y = e.clientY;
  };
  const onPointerUp = useCallback(() => {
    // al soltar después de arrastrar, no cuenta como clic
    setTimeout(() => (drag.current = null), 0);
  }, []);
  const onClickCapture = (e: React.MouseEvent) => {
    if (drag.current?.moved) e.stopPropagation();
  };

  const desks = projects
    .map((p, i) => ({ p, gx: 0.4 + (i % cols) * SPACING, gy: 0.5 + Math.floor(i / cols) * SPACING }))
    .sort((a, b) => a.gx + a.gy - (b.gx + b.gy)); // pintor: de atrás hacia adelante

  const wall = (pts: [number, number, number][]) => pts.map(([gx, gy, z]) => { const p = iso(gx, gy, z); return `${p.x},${p.y}`; }).join(' ');

  return (
    <div className="office-wrap">
      <svg
        ref={svgRef}
        className="office"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}
        onClick={() => onSelect(null)}
        role="img"
        aria-label="Oficina isométrica con un escritorio por proyecto"
      >
        {/* paredes del fondo */}
        <polygon points={wall([[0, 0, 0], [W, 0, 0], [W, 0, WALL], [0, 0, WALL]])} fill="#252a35" />
        <polygon points={wall([[0, 0, 0], [0, D, 0], [0, D, WALL], [0, 0, WALL]])} fill="#1f232c" />
        {/* piso con grilla tenue */}
        <polygon points={diamond(0, 0, W, D)} fill="#1b1f27" stroke="#2a303c" />
        {Array.from({ length: Math.floor(W) }, (_, i) => (
          <polyline key={`x${i}`} points={`${iso(i + 1, 0).x},${iso(i + 1, 0).y} ${iso(i + 1, D).x},${iso(i + 1, D).y}`} stroke="#232833" />
        ))}
        {Array.from({ length: Math.floor(D) }, (_, i) => (
          <polyline key={`y${i}`} points={`${iso(0, i + 1).x},${iso(0, i + 1).y} ${iso(W, i + 1).x},${iso(W, i + 1).y}`} stroke="#232833" />
        ))}

        <Lounge {...L} idle={idle} onSelect={onSelect} />

        {desks.map(({ p, gx, gy }) => (
          <Desk key={p.name} project={p} gx={gx} gy={gy} selected={selected === p.name} onSelect={() => onSelect(p.name)} />
        ))}
        {/* capa de etiquetas, siempre encima */}
        {desks.map(({ p, gx, gy }) => (
          <DeskLabel key={p.name} project={p} gx={gx} gy={gy} selected={selected === p.name} onSelect={() => onSelect(p.name)} />
        ))}
      </svg>

      <div className="office-controls">
        <button onClick={() => setVb(fitBox)} title="Volver a encuadrar toda la oficina">Ajustar vista</button>
        <span>Ctrl + scroll para zoom · arrastra para mover</span>
      </div>
      {projects.length === 0 && (
        <div className="empty">
          <p>Todavía no hay sesiones.</p>
          <p>Abre Claude Code con los hooks instalados (<code>npm run install-hooks</code>) y aparecerán aquí.</p>
        </div>
      )}
    </div>
  );
}
