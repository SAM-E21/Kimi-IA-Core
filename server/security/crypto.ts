import crypto from 'node:crypto';
import { getEnv } from '../config/env.ts';

export interface GeneratedApiKey {
  rawKey: string;
  prefix: string;
  hash: string;
}

/**
 * Genera una API Key criptográficamente segura.
 * Solo `prefix` y `hash` se guardan en PostgreSQL.
 */
export function generateSecureApiKey(environment: 'Producción' | 'Desarrollo' | 'Pruebas'): GeneratedApiKey {
  const envPrefix = environment === 'Producción' ? 'km_live' : 'km_test';
  const randomBytes = crypto.randomBytes(32).toString('base64url');
  const rawKey = `${envPrefix}_${randomBytes}`;
  const tail = rawKey.slice(-4);
  const prefix = `${envPrefix}_••••${tail}`;
  const hash = hashApiKey(rawKey);
  return { rawKey, prefix, hash };
}

/**
 * Calcula hash determinista SHA-256 (o HMAC-SHA256 si existe API_KEY_PEPPER).
 */
export function hashApiKey(rawKey: string, overridePepper?: string): string {
  const pepper = overridePepper ?? getEnv().apiKeyPepper;
  if (pepper) {
    return crypto.createHmac('sha256', pepper).update(rawKey, 'utf8').digest('hex');
  }
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function timingSafeEqualSecret(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const hashA = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
