import { truncate } from './format';
import { diamond, iso } from './iso';
import { Box, Person, StateChip } from './Shapes';
import { STATE_META, type Project } from './types';

interface Props {
  project: Project;
  gx: number;
  gy: number;
  selected: boolean;
  onSelect: () => void;
}

export function Desk({ project, gx, gy, selected, onSelect }: Props) {
  const { state } = project;
  const meta = STATE_META[state];
  // En el escritorio se sientan las sesiones activas; las idle se van al lounge.
  const seated = project.sessions.filter((s) => s.state === 'working' || s.state === 'waiting');
  const screen = state === 'working' ? '#7ff59a' : state === 'waiting' ? '#ffd56b' : '#232832';

  return (
    <g
      className={`desk desk-${state}${selected ? ' selected' : ''}`}
      opacity={state === 'offline' ? 0.5 : 1}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect()}
      tabIndex={0}
      role="button"
      aria-label={`${project.name}: ${meta.label}, ${project.sessions.length} sesión(es)`}
    >
      <title>{`${project.name} — ${meta.label}`}</title>
      {/* zona del escritorio */}
      <polygon
        points={diamond(gx - 0.1, gy - 0.1, 1.4, 1.4)}
        fill={meta.color}
        fillOpacity={selected ? 0.28 : 0.12}
        stroke={selected ? '#ffffff' : meta.color}
        strokeOpacity={selected ? 0.9 : 0.35}
        strokeWidth={selected ? 2 : 1}
      />
      {/* personas detrás del escritorio (se dibujan antes = quedan atrás) */}
      {seated.slice(0, 3).map((s, i) => (
        <Person key={s.session_id} gx={gx + 0.55 - i * 0.28} gy={gy + 0.12 + i * 0.05} state={s.state} />
      ))}
      {seated.length === 0 && <Box gx={gx + 0.42} gy={gy + 0.02} w={0.28} d={0.28} h={14} color="#3a4150" />}
      {/* escritorio: cubo con el color del estado */}
      <Box gx={gx + 0.1} gy={gy + 0.38} w={0.95} d={0.5} h={20} color={meta.color} />
      {/* monitor */}
      <Box gx={gx + 0.3} gy={gy + 0.5} w={0.45} d={0.06} h={24} z={20} color="#2a2f3a" />
      <polygon
        className="screen"
        points={(() => {
          const a = iso(gx + 0.33, gy + 0.56, 23);
          const b = iso(gx + 0.72, gy + 0.56, 23);
          const c = iso(gx + 0.72, gy + 0.56, 41);
          const d = iso(gx + 0.33, gy + 0.56, 41);
          return `${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`;
        })()}
        fill={screen}
      />
    </g>
  );
}

/** Etiqueta del escritorio. Va en una capa aparte, encima de toda la escena, para que nunca quede tapada. */
export function DeskLabel({ project, gx, gy, selected, onSelect }: Props) {
  const { state } = project;
  const label = iso(gx + 1, gy + 1);
  return (
    <g
      className={`desk desk-label-group${selected ? ' selected' : ''}`}
      opacity={state === 'offline' ? 0.6 : 1}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* etiqueta: nombre (tinta de texto) + glifo/estado */}
      <g transform={`translate(${label.x},${label.y + 4})`} className="desk-label">
        <rect x={-62} y={-2} width={124} height={36} rx={6} fill="#1d2129" stroke={selected ? "#ffffff" : "#2e3440"} />
        <text x={0} y={12} textAnchor="middle" fontSize={12} fontWeight={600} fill="#e6e9ef">
          {truncate(project.name, 18)}
        </text>
        <StateChip state={state} x={10} y={28} />
        {project.sessions.length > 1 && (
          <g transform="translate(58,-2)">
            <circle r={9} fill="#e6e9ef" />
            <text y={4} textAnchor="middle" fontSize={10} fontWeight={700} fill="#16181d">
              {project.sessions.length}
            </text>
          </g>
        )}
      </g>
    </g>
  );
}
