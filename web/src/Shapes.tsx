import { box, iso, shade } from './iso';
import { STATE_META, type State } from './types';

export function Box(props: { gx: number; gy: number; w: number; d: number; h: number; z?: number; color: string; className?: string }) {
  const f = box(props.gx, props.gy, props.w, props.d, props.h, props.z);
  return (
    <g className={props.className}>
      <polygon points={f.left} fill={shade(props.color, 0.72)} />
      <polygon points={f.right} fill={shade(props.color, 0.55)} />
      <polygon points={f.top} fill={props.color} />
    </g>
  );
}

/** Personaje simple: cuerpo + cabeza; la camiseta lleva el color del estado. */
export function Person({ gx, gy, state, scale = 1 }: { gx: number; gy: number; state: State; scale?: number }) {
  const p = iso(gx, gy);
  const color = STATE_META[state].color;
  return (
    <g transform={`translate(${p.x},${p.y}) scale(${scale})`} className={`person person-${state}`}>
      <ellipse cx={0} cy={0} rx={11} ry={5} fill="#000" opacity={0.25} />
      <path d="M -10 -4 Q -11 -26 0 -28 Q 11 -26 10 -4 Z" fill={color} stroke="#16181d" strokeWidth={1.5} />
      <circle cx={0} cy={-36} r={8} fill="#e8c4a0" stroke="#16181d" strokeWidth={1.5} />
      <path d="M -8 -38 Q 0 -48 8 -38 Q 4 -42 0 -42 Q -4 -42 -8 -38 Z" fill="#3b2f2a" />
      {state === 'waiting' && (
        <g className="bubble" transform="translate(14,-58)">
          <rect x={-9} y={-11} width={18} height={20} rx={6} fill="#fbb315" stroke="#16181d" strokeWidth={1.5} />
          <text x={0} y={4} textAnchor="middle" fontSize={14} fontWeight={700} fill="#16181d">?</text>
        </g>
      )}
      {state === 'working' && (
        <g className="typing" transform="translate(0,-56)">
          <circle cx={-6} cy={0} r={2.2} />
          <circle cx={0} cy={0} r={2.2} />
          <circle cx={6} cy={0} r={2.2} />
        </g>
      )}
    </g>
  );
}

/** Glifo + etiqueta: el estado nunca se comunica solo con color. */
export function StateChip({ state, x, y }: { state: State; x: number; y: number }) {
  const m = STATE_META[state];
  return (
    <g transform={`translate(${x},${y})`}>
      <circle cx={-34} cy={-4} r={6} fill={m.color} />
      <text x={-34} y={-1} textAnchor="middle" fontSize={8} fontWeight={700} fill="#16181d">{state === 'idle' ? '' : m.glyph}</text>
      <text x={-24} y={0} fontSize={11} fill="#b8c0cc">{m.label}</text>
    </g>
  );
}
