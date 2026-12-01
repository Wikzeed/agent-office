import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface Price {
  input: number; // USD por millón de tokens
  output: number;
  cache_read: number;
  cache_write_5m: number;
  cache_write_1h: number;
}

export interface Config {
  port: number;
  workingWindowSeconds: number;
  offlineAfterMinutes: number;
  pricing: Record<string, Price>;
}

function readJson(file: string): Partial<Config> {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

const base = readJson(join(ROOT, 'config.example.json'));
const local = readJson(join(ROOT, 'config.local.json'));

export const config: Config = {
  port: 4317,
  workingWindowSeconds: 30,
  offlineAfterMinutes: 10,
  ...base,
  ...local,
  pricing: { ...base.pricing, ...local.pricing },
} as Config;

if (process.env.AGENT_OFFICE_PORT) config.port = Number(process.env.AGENT_OFFICE_PORT);
