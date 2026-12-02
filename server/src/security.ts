// Defensas para los endpoints que actúan sobre tu Mac (abrir terminal, quitar proyectos):
//   - Host de loopback (contra DNS rebinding; también se aplica globalmente en app.ts).
//   - Origin obligatorio y en la lista permitida, Sec-Fetch-Site same-origin (contra CSRF).
//   - Content-Type application/json exacto: un <form> de otro sitio no puede mandarlo
//     sin preflight CORS, que este servidor nunca aprueba.
//   - Token secreto por arranque, solo inyectado en el HTML que servimos nosotros.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
export const TOKEN_HEADER = 'x-agent-office-token';

export const newToken = () => randomBytes(32).toString('hex');

export function allowedOrigins(...ports: number[]): Set<string> {
  return new Set(ports.flatMap((p) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`]));
}

function sameToken(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function guard(token: string, origins: Set<string>): RequestHandler {
  return (req, res, next) => {
    const deny = (status: number, error: string) => res.status(status).json({ ok: false, error });
    if (!LOCAL_HOST.test(req.headers.host ?? '')) return deny(403, 'host');
    const origin = req.headers.origin;
    if (!origin || !origins.has(origin)) return deny(403, 'origin');
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin') return deny(403, 'origin');
    const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return deny(415, 'json');
    const given = req.headers[TOKEN_HEADER];
    if (typeof given !== 'string' || !sameToken(given, token)) return deny(403, 'token');
    next();
  };
}
