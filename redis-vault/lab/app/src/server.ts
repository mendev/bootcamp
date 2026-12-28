// Shop API: products cached with cache-aside, customers cached with the e-mail
// encrypted by Vault Transit. Plain node:http, no framework.
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { config } from './config.ts';
import { connectRedis } from './redis.ts';
import { cacheAside, cacheStats } from './cache.ts';
import { dbStats, loadCustomer, loadProduct } from './db.ts';
import { decrypt, encrypt } from './vault.ts';

const redis = await connectRedis();

const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const lock = url.searchParams.get('lock') !== 'off';
  let m: RegExpMatchArray | null;

  if (req.method === 'GET' && url.pathname === '/healthz') {
    await redis.ping();
    return send(res, 200, { status: 'ok' });
  }

  if (req.method === 'GET' && (m = url.pathname.match(/^\/products\/(\d+)$/))) {
    const id = Number(m[1]);
    const started = Date.now();
    const { value, source } = await cacheAside(redis, `shop:product:${id}`, () => loadProduct(id), {
      ttl: config.productTtl,
      lock,
    });
    if (value === null) return send(res, 404, { error: `product ${id} not found` });
    return send(res, 200, value, { 'X-Cache': source, 'X-Time-Ms': String(Date.now() - started) });
  }

  if (req.method === 'POST' && (m = url.pathname.match(/^\/products\/(\d+)\/invalidate$/))) {
    await redis.del(`shop:product:${m[1]}`);
    return send(res, 200, { invalidated: Number(m[1]) });
  }

  if (req.method === 'GET' && (m = url.pathname.match(/^\/customers\/(\d+)$/))) {
    const id = Number(m[1]);
    if (!config.transitKey) return send(res, 501, { error: 'TRANSIT_KEY is not set' });
    // The cached copy holds the e-mail as Transit ciphertext, never in plain text.
    const { value, source } = await cacheAside(
      redis,
      `shop:customer:${id}`,
      async () => {
        const customer = await loadCustomer(id);
        return customer && { ...customer, email: await encrypt(customer.email) };
      },
      { ttl: 300, lock },
    );
    if (value === null) return send(res, 404, { error: `customer ${id} not found` });
    return send(res, 200, { ...value, email: await decrypt(value.email) }, { 'X-Cache': source });
  }

  if (req.method === 'GET' && url.pathname === '/stats') {
    const total = cacheStats.hits + cacheStats.misses;
    return send(res, 200, {
      ...cacheStats,
      dbCalls: dbStats.calls,
      hitRatio: total ? Number((cacheStats.hits / total).toFixed(3)) : null,
    });
  }

  if (req.method === 'POST' && url.pathname === '/stats/reset') {
    Object.assign(cacheStats, { hits: 0, misses: 0, lockWaits: 0 });
    dbStats.calls = 0;
    return send(res, 200, { reset: true });
  }

  send(res, 404, { error: 'not found' });
}

createServer((req, res) => {
  handle(req, res).catch((err: Error) => {
    console.error(err);
    send(res, 500, { error: err.message });
  });
}).listen(config.port, () => console.log(`shop-api listening on :${config.port}`));
