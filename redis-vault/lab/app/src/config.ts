// All settings come from environment variables (see compose.yaml and k8s/app.yaml).
const env = (name: string, fallback?: string): string => {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`missing environment variable ${name}`);
  return value;
};

export const config = {
  port: Number(env('PORT', '3000')),
  redisUrl: env('REDIS_URL', 'redis://localhost:6379'),
  redisUsername: env('REDIS_USERNAME', 'shop'),
  // CA bundle that signed the Redis server certificate (rediss:// URLs)
  redisCaFile: process.env.REDIS_CA_FILE,
  // vault: read the password from Vault KV; file: read it from a file; env: REDIS_PASSWORD
  secretSource: env('SECRET_SOURCE', 'env') as 'vault' | 'file' | 'env',
  redisPasswordFile: process.env.REDIS_PASSWORD_FILE,
  redisPassword: process.env.REDIS_PASSWORD,
  vaultAddr: process.env.VAULT_ADDR,
  // approle | kubernetes | none (Vault Agent API proxy adds the token)
  vaultAuth: env('VAULT_AUTH', 'none') as 'approle' | 'kubernetes' | 'none',
  roleIdFile: process.env.VAULT_ROLE_ID_FILE,
  secretIdFile: process.env.VAULT_SECRET_ID_FILE,
  k8sRole: process.env.VAULT_K8S_ROLE,
  k8sTokenPath: env('VAULT_K8S_TOKEN_PATH', '/var/run/secrets/vault/token'),
  kvMount: env('VAULT_KV_MOUNT', 'secret'),
  kvPath: env('VAULT_KV_PATH', 'shop/redis'),
  transitKey: process.env.TRANSIT_KEY,
  productTtl: Number(env('PRODUCT_TTL', '60')),
  dbDelayMs: Number(env('DB_DELAY_MS', '200')),
};
