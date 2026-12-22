import type { NextFunction, Request, Response } from 'express';
import { getSupabaseAdmin } from '../db/supabase.ts';
import { hashApiKey, timingSafeEqualHex } from '../security/crypto.ts';
import { sharedRateLimiter } from '../security/rateLimiter.ts';

export interface AuthContext {
  userId: string;
  email: string;
  role: 'USER' | 'ADMIN';
  accessToken: string;
}

export interface ApiKeyContext {
  id: string;
  name: string;
  projectId: string;
  permissions: string[];
  rateLimitPerMin: number;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      apiKey?: ApiKeyContext;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Autenticación real contra Supabase Auth.
 * El rol se consulta exclusivamente en PostgreSQL (`user_roles`), nunca desde el cliente.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    res.status(503).json({
      error: {
        code: 'supabase_not_configured',
        message:
          'Supabase no está configurado en el servidor. Define SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY.',
      },
    });
    return;
  }

  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: {
        code: 'unauthorized',
        message: 'Se requiere iniciar sesión para acceder a este recurso.',
      },
    });
    return;
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({
        error: {
          code: 'invalid_session',
          message: 'Tu sesión no es válida o ha expirado. Inicia sesión nuevamente.',
        },
      });
      return;
    }

    const { data: profileRow } = await supabase
      .from('profiles')
      .select('is_active')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileRow && profileRow.is_active === false) {
      res.status(403).json({
        error: {
          code: 'account_disabled',
          message: 'Esta cuenta ha sido deshabilitada por un administrador.',
        },
      });
      return;
    }

    const { data: roleRow, error: roleError } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', data.user.id)
      .maybeSingle();

    if (roleError) {
      console.error('[auth] error reading user_roles:', roleError.code, roleError.message);
      res.status(500).json({
        error: {
          code: 'role_lookup_failed',
          message: 'No se pudo verificar tu rol en la base de datos. Revisa los permisos SQL en Supabase.',
        },
      });
      return;
    }

    const verifiedRole: 'USER' | 'ADMIN' = roleRow?.role === 'ADMIN' ? 'ADMIN' : 'USER';

    req.auth = {
      userId: data.user.id,
      email: data.user.email ?? '',
      role: verifiedRole,
      accessToken: token,
    };
    next();
  } catch {
    res.status(401).json({
      error: {
        code: 'auth_verification_failed',
        message: 'No se pudo verificar la autenticación.',
      },
    });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    res.status(401).json({
      error: {
        code: 'unauthorized',
        message: 'Se requiere autenticación administrativa.',
      },
    });
    return;
  }

  if (req.auth.role !== 'ADMIN') {
    res.status(403).json({
      error: {
        code: 'forbidden',
        message: 'Acceso denegado: se requiere rol ADMIN verificado en servidor.',
      },
    });
    return;
  }

  next();
}

/**
 * Validación de API Keys criptográficas para endpoints `/v1/*`.
 * Compara únicamente hashes almacenados en PostgreSQL y aplica límite por minuto.
 */
export function requireApiKey(requiredScope?: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({
        error: {
          code: 'supabase_not_configured',
          message: 'La API pública requiere Supabase configurado en el backend.',
        },
      });
      return;
    }

    const rawKey = extractBearerToken(req);
    if (!rawKey || (!rawKey.startsWith('km_live_') && !rawKey.startsWith('km_test_'))) {
      res.status(401).json({
        error: {
          code: 'invalid_api_key',
          message: 'API Key faltante o con formato inválido.',
        },
      });
      return;
    }

    try {
      const candidateHash = hashApiKey(rawKey);
      const { data: keyRow, error } = await supabase
        .from('api_keys')
        .select('id, name, project_id, permissions, rate_limit_per_min, status, key_hash')
        .eq('key_hash', candidateHash)
        .maybeSingle();

      if (error || !keyRow || !timingSafeEqualHex(candidateHash, keyRow.key_hash)) {
        res.status(401).json({
          error: {
            code: 'invalid_api_key',
            message: 'La API Key proporcionada no es válida.',
          },
        });
        return;
      }

      if (keyRow.status !== 'active') {
        res.status(401).json({
          error: {
            code: 'api_key_revoked',
            message: 'Esta API Key fue revocada.',
          },
        });
        return;
      }

      const permissions: string[] = Array.isArray(keyRow.permissions) ? keyRow.permissions : [];
      if (requiredScope && !permissions.includes(requiredScope)) {
        res.status(403).json({
          error: {
            code: 'insufficient_scope',
            message: `La API Key no posee el permiso requerido: ${requiredScope}.`,
          },
        });
        return;
      }

      const limit = Math.max(1, Number(keyRow.rate_limit_per_min || 60));
      const rate = sharedRateLimiter.consume(`apikey:${keyRow.id}`, limit, 60_000);
      res.setHeader('X-RateLimit-Limit', String(limit));
      res.setHeader('X-RateLimit-Remaining', String(rate.remaining));

      if (!rate.allowed) {
        res.status(429).json({
          error: {
            code: 'rate_limited',
            message: 'Se superó el límite de solicitudes por minuto para esta API Key.',
          },
        });
        return;
      }

      // Actualizar last_used_at sin bloquear la solicitud
      supabase
        .from('api_keys')
        .update({ last_used_at: new Date().toISOString() })
        .eq('id', keyRow.id)
        .then(() => undefined, () => undefined);

      req.apiKey = {
        id: keyRow.id,
        name: keyRow.name,
        projectId: keyRow.project_id,
        permissions,
        rateLimitPerMin: limit,
      };
      next();
    } catch {
      res.status(500).json({
        error: {
          code: 'auth_error',
          message: 'Error al validar la API Key.',
        },
      });
    }
  };
}
