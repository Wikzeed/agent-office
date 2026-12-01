import { config, type Price } from './config.js';
import type { MessageUsage } from './db.js';

const keys = Object.keys(config.pricing)
  .filter((k) => k !== 'default')
  .sort((a, b) => b.length - a.length); // prefijo más largo primero

export function priceFor(model: string | null): Price | undefined {
  if (model) {
    const k = keys.find((key) => model.startsWith(key));
    if (k) return config.pricing[k];
  }
  return config.pricing.default;
}

/** Costo en USD de un mensaje, con el precio de su propio modelo. */
export function costOf(m: Omit<MessageUsage, 'cost_usd' | 'message_id'>): number {
  const p = priceFor(m.model);
  if (!p) return 0;
  return (
    m.input_tokens * p.input +
    m.output_tokens * p.output +
    m.cache_read * p.cache_read +
    m.cache_write_5m * p.cache_write_5m +
    m.cache_write_1h * p.cache_write_1h
  ) / 1_000_000;
}
