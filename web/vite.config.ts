import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Mismo puerto que el servidor (config.local.json > config.example.json > env).
const cfg = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const port = Number(process.env.AGENT_OFFICE_PORT ?? cfg('../config.local.json').port ?? cfg('../config.example.json').port ?? 4317);
const target = `http://127.0.0.1:${port}`;

// Token por arranque del servidor: en desarrollo lo inyectamos en el HTML leyendo el archivo
// que escribe el servidor (data/.runtime-token, 0600). No existe ningún endpoint que lo entregue.
const tokenFile = resolve(dirname(process.env.AGENT_OFFICE_DB ?? resolve('../data/agent-office.db')), '.runtime-token');
const injectToken = (): Plugin => ({
  name: 'agent-office-token',
  apply: 'serve', // nunca en el build: ahí lo inyecta el servidor al servir index.html
  transformIndexHtml(html) {
    if (!existsSync(tokenFile)) return html;
    const token = readFileSync(tokenFile, 'utf8').trim();
    return /^[0-9a-f]{64}$/.test(token)
      ? html.replace('</head>', `  <meta name="agent-office-token" content="${token}" />\n  </head>`)
      : html;
  },
});

export default defineConfig({
  plugins: [react(), injectToken()],
  server: {
    host: '127.0.0.1', // solo local, igual que el servidor
    port: 5173,
    // la página de desarrollo también lleva el token: tampoco se puede enmarcar
    headers: { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" },
    proxy: { '/api': target, '/stream': target },
  },
});
