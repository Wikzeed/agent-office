import { diamond, iso } from './iso';
import { Box, Person } from './Shapes';
import { truncate } from './format';
import type { Session } from './types';

interface Props {
  gx: number;
  gy: number;
  w: number;
  d: number;
  idle: Session[];
  onSelect: (project: string) => void;
}

/** Zona de descanso: sofá, mesa, planta y las sesiones idle como personajes. */
export function Lounge({ gx, gy, w, d, idle, onSelect }: Props) {
  const title = iso(gx, gy);
  const cols = Math.max(1, Math.floor(w / 1.1));
  const shown = idle.slice(0, cols * 3);
  const extra = idle.length - shown.length;

  return (
    <g className="lounge">
      <polygon points={diamond(gx, gy, w, d)} fill="#232838" stroke="#3a4260" strokeDasharray="6 4" />
      <polygon points={diamond(gx + 0.3, gy + 0.3, w - 0.6, d - 0.6)} fill="#2b3147" />
      <text x={title.x} y={title.y - 10} textAnchor="middle" fontSize={13} fontWeight={600} fill="#9db4e0">
        ☕ Lounge · {idle.length} idle
      </text>
      {/* sofá contra la pared del fondo */}
      <Box gx={gx + 0.4} gy={gy + 0.15} w={w - 0.8} d={0.35} h={26} color="#5b4b8a" />
      <Box gx={gx + 0.4} gy={gy + 0.5} w={w - 0.8} d={0.45} h={12} color="#6d5ca3" />
      {/* planta y máquina de café */}
      <Box gx={gx + 0.1} gy={gy + d - 0.5} w={0.3} d={0.3} h={14} color="#7a5232" />
      <circle cx={iso(gx + 0.25, gy + d - 0.35).x} cy={iso(gx + 0.25, gy + d - 0.35).y - 30} r={14} fill="#2f9e44" />
      <Box gx={gx + w - 0.45} gy={gy + d - 0.5} w={0.35} d={0.35} h={30} color="#4a5163" />
      {/* personajes idle, en grilla */}
      {shown.map((s, i) => {
        const pgx = gx + 0.6 + (i % cols) * 1.05;
        const pgy = gy + 1.25 + Math.floor(i / cols) * 0.9;
        const p = iso(pgx, pgy);
        return (
          <g
            key={s.session_id}
            className="lounge-person"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(s.project);
            }}
            onKeyDown={(e) => e.key === 'Enter' && onSelect(s.project)}
            tabIndex={0}
            role="button"
            aria-label={`${s.project}: Idle`}
          >
            <title>{`${s.project} — Idle`}</title>
            <Person gx={pgx} gy={pgy} state="idle" />
            <text x={p.x} y={p.y + 18} textAnchor="middle" fontSize={10} fill="#b8c0cc">
              {truncate(s.project, 14)}
            </text>
          </g>
        );
      })}
      {extra > 0 && (
        <text x={iso(gx + w / 2, gy + d).x} y={iso(gx + w / 2, gy + d).y + 16} textAnchor="middle" fontSize={11} fill="#b8c0cc">
          +{extra} más
        </text>
      )}
    </g>
  );
}
