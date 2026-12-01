const compact = new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('es');

export const fmtTokens = (n: number) => (n < 10_000 ? full.format(n) : compact.format(n));
export const fmtFull = (n: number) => full.format(n);
export const fmtUsd = (n: number) =>
  `US$ ${n.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function fmtDuration(ms: number) {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return `${Math.floor(ms / 1000)} s`;
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${min % 60} min`;
}

export function fmtAgo(ts: number, now: number) {
  const d = Math.max(0, now - ts);
  if (d < 5_000) return 'ahora';
  return `hace ${fmtDuration(d)}`;
}

export const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
