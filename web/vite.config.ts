import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, existsSync } from 'node:fs';

// Mismo puerto que el servidor (config.local.json > config.example.json > env).
const cfg = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const port = Number(process.env.AGENT_OFFICE_PORT ?? cfg('../config.local.json').port ?? cfg('../config.example.json').port ?? 4317);
const target = `http://127.0.0.1:${port}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1', // solo local, igual que el servidor
    port: 5173,
    proxy: { '/api': target, '/stream': target },
  },
});
