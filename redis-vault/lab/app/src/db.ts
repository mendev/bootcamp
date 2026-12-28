// A deliberately slow fake database, so cache hits and misses are easy to see.
import { config } from './config.ts';

export const dbStats = { calls: 0 };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Product { id: number; name: string; priceCents: number; stock: number }
export interface Customer { id: number; name: string; email: string }

export async function loadProduct(id: number): Promise<Product | null> {
  dbStats.calls++;
  await sleep(config.dbDelayMs);
  if (id < 1 || id > 1000) return null;
  return { id, name: `Product ${id}`, priceCents: 1000 + (id % 50) * 100, stock: id % 17 };
}

export async function loadCustomer(id: number): Promise<Customer | null> {
  dbStats.calls++;
  await sleep(config.dbDelayMs);
  if (id < 1 || id > 1000) return null;
  return { id, name: `Customer ${id}`, email: `customer${id}@example.test` };
}
