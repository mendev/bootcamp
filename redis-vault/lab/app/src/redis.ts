// Creates the Redis client. The password comes from Vault, a file or the environment.
import { readFile } from 'node:fs/promises';
import { createClient } from 'redis';
import { config } from './config.ts';
import { readKv } from './vault.ts';

export async function redisPassword(): Promise<string> {
  switch (config.secretSource) {
    case 'vault':
      return (await readKv()).password;
    case 'file':
      return (await readFile(config.redisPasswordFile!, 'utf8')).trim();
    default:
      if (!config.redisPassword) throw new Error('REDIS_PASSWORD is not set');
      return config.redisPassword;
  }
}

export async function connectRedis() {
  const tls = config.redisUrl.startsWith('rediss://');
  const client = createClient({
    url: config.redisUrl,
    username: config.redisUsername,
    password: await redisPassword(),
    socket: {
      reconnectStrategy: (retries: number) => Math.min(retries * 200, 3000),
      ...(tls && config.redisCaFile ? { tls: true, ca: await readFile(config.redisCaFile, 'utf8') } : {}),
    },
  });
  client.on('error', (err: Error) => console.error(`redis: ${err.message}`));
  await client.connect();
  console.log(`redis: connected to ${config.redisUrl} as ${config.redisUsername}`);
  return client;
}

export type Redis = Awaited<ReturnType<typeof connectRedis>>;
