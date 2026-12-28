// Minimal Vault HTTP client: login (AppRole or Kubernetes), KV v2 read, Transit encrypt/decrypt.
import { readFile } from 'node:fs/promises';
import { config } from './config.ts';

let token: string | undefined;
let tokenExpiresAt = 0;

async function call(method: string, path: string, body?: unknown, auth = true): Promise<any> {
  if (!config.vaultAddr) throw new Error('VAULT_ADDR is not set');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth && config.vaultAuth !== 'none') headers['X-Vault-Token'] = await getToken();
  const res = await fetch(`${config.vaultAddr}/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Vault ${method} ${path}: HTTP ${res.status} ${await res.text()}`);
  return res.status === 204 ? {} : res.json();
}

async function login(): Promise<void> {
  let result: any;
  if (config.vaultAuth === 'approle') {
    const role_id = (await readFile(config.roleIdFile!, 'utf8')).trim();
    const secret_id = (await readFile(config.secretIdFile!, 'utf8')).trim();
    result = await call('POST', 'auth/approle/login', { role_id, secret_id }, false);
  } else if (config.vaultAuth === 'kubernetes') {
    const jwt = (await readFile(config.k8sTokenPath, 'utf8')).trim();
    result = await call('POST', 'auth/kubernetes/login', { role: config.k8sRole, jwt }, false);
  } else {
    return;
  }
  token = result.auth.client_token;
  tokenExpiresAt = Date.now() + result.auth.lease_duration * 1000;
  console.log(`vault: logged in with ${config.vaultAuth}, token TTL ${result.auth.lease_duration}s`);
}

async function getToken(): Promise<string> {
  // Log in again shortly before the token expires (simpler than renewing).
  if (!token || Date.now() > tokenExpiresAt - 60_000) await login();
  return token!;
}

export async function readKv(path = config.kvPath): Promise<Record<string, string>> {
  const result = await call('GET', `${config.kvMount}/data/${path}`);
  return result.data.data;
}

export async function encrypt(plaintext: string): Promise<string> {
  const result = await call('POST', `transit/encrypt/${config.transitKey}`, {
    plaintext: Buffer.from(plaintext, 'utf8').toString('base64'),
  });
  return result.data.ciphertext; // vault:v1:...
}

export async function decrypt(ciphertext: string): Promise<string> {
  const result = await call('POST', `transit/decrypt/${config.transitKey}`, { ciphertext });
  return Buffer.from(result.data.plaintext, 'base64').toString('utf8');
}
