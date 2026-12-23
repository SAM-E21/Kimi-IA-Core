import type { NextFunction, Request, Response } from 'express';
import { getSupabaseAdmin } from '../db/supabase.ts';
import {
  getApiUserGrant,
  getOwnerUsageWindow,
  type ApiUserGrant,
} from '../security/apiAccess.ts';
import { hashApiKey, timingSafeEqualHex } from '../security/crypto.ts';
import { sharedRateLimiter } from '../security/rateLimiter.ts';

export type AppRole = 'USER' | 'API_USER' | 'ADMIN';

export interface AuthContext {
  userId: string;
  email: string;
  role: AppRole;
  accessToken: string;
  apiGrant: ApiUserGrant | null;
}

export interface ApiKeyContext {
  id: string;
  name: string;
  projectId: string;
  ownerUserId: string | null;
  permissions: string[];
  rateLimitPerMin: number;
  allowedModels: string[];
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
 * El rol se verifica exclusivamente en el servidor (`user_roles` + permisos `api_user_access_v1`).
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

    const [profileRes, roleRes, apiGrant] = await Promise.all([
      supabase.from('profiles').select('is_active').eq('id', data.user.id).maybeSingle(),
      supabase.from('user_roles').select('role').eq('user_id', data.user.id).maybeSingle(),
      getApiUserGrant(data.user.id),
    ]);

    if (profileRes.data && profileRes.data.is_active === false) {
      res.status(403).json({
        error: {
          code: 'account_disabled',
          message: 'Esta cuenta ha sido deshabilitada por un administrador.',
        },
      });
      return;
    }

    if (roleRes.error) {
      console.error('[auth] error reading user_roles:', roleRes.error.code, roleRes.error.message);
      res.status(500).json({
        error: {
          code: 'role_lookup_failed',
          message: 'No se pudo verificar tu rol en la base de datos. Revisa los permisos SQL en Supabase.',
        },
      });
      return;
    }

    const rawDbRole = String(roleRes.data?.role ?? 'USER').toUpperCase();
    let verifiedRole: AppRole = 'USER';
    if (rawDbRole === 'ADMIN') {
      verifiedRole = 'ADMIN';
    } else if (rawDbRole === 'API_USER' || apiGrant?.enabled === true) {
      verifiedRole = 'API_USER';
    }

    req.auth = {
      userId: data.user.id,
      email: data.user.email ?? '',
      role: verifiedRole,
      accessToken: token,
      apiGrant,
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
 * Permite acceso exclusivamente al Portal API (`/api/developer/*`) a usuarios con rol API_USER o ADMIN.
 * No otorga ningún privilegio sobre `/api/admin/*`.
 */
export function requireApiPortalAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    res.status(401).json({
      error: {
        code: 'unauthorized',
        message: 'Inicia sesión para acceder al Portal API.',
      },
    });
    return;
  }

  if (req.auth.role !== 'API_USER' && req.auth.role !== 'ADMIN') {
    res.status(403).json({
      error: {
        code: 'api_portal_forbidden',
        message: 'Tu cuenta aún no tiene permiso para crear o gestionar API Keys. Solicítalo a un administrador.',
      },
    });
    return;
  }

  next();
}

/**
 * Validación de API Keys criptográficas para endpoints `/v1/*`.
 * Verifica hash en PostgreSQL, rate limit por minuto y cuotas asignadas por admin al propietario.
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
        .select('id, name, project_id, permissions, rate_limit_per_min, status, key_hash, created_by')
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

      // Verificar suspensión y cuotas asignadas por admin al dueño (si aplica y no es ADMIN)
      let ownerAllowedModels: string[] = [];
      let effectiveRateLimit = Math.max(1, Number(keyRow.rate_limit_per_min || 60));

      if (keyRow.created_by) {
        const [ownerProfileRes, ownerRoleRes, ownerGrant] = await Promise.all([
          supabase.from('profiles').select('is_active').eq('id', keyRow.created_by).maybeSingle(),
          supabase.from('user_roles').select('role').eq('user_id', keyRow.created_by).maybeSingle(),
          getApiUserGrant(keyRow.created_by),
        ]);

        if (ownerProfileRes.data && ownerProfileRes.data.is_active === false) {
          res.status(403).json({
            error: {
              code: 'account_disabled',
              message: 'La cuenta propietaria de esta API Key ha sido deshabilitada.',
            },
          });
          return;
        }

        const isOwnerAdmin = ownerRoleRes.data?.role === 'ADMIN';

        if (!isOwnerAdmin && ownerGrant) {
          if (!ownerGrant.enabled || ownerGrant.isSuspended) {
            res.status(403).json({
              error: {
                code: 'api_access_suspended',
                message: 'El acceso API de esta cuenta está pausado o deshabilitado por un administrador.',
              },
            });
            return;
          }

          if (requiredScope && !ownerGrant.allowedScopes.includes(requiredScope as never)) {
            res.status(403).json({
              error: {
                code: 'scope_restricted',
                message: `El administrador ha restringido el permiso ${requiredScope} para esta cuenta.`,
              },
            });
            return;
          }

          effectiveRateLimit = Math.min(effectiveRateLimit, Math.max(1, ownerGrant.maxRateLimitPerMin));
          ownerAllowedModels = Array.isArray(ownerGrant.allowedModels) ? ownerGrant.allowedModels : [];

          if (
            requiredScope === 'chat:write' &&
            (ownerGrant.dailyRequestLimit > 0 ||
              ownerGrant.monthlyTokenLimit > 0 ||
              ownerGrant.monthlyBudgetUsd > 0)
          ) {
            const usage = await getOwnerUsageWindow(keyRow.created_by);
            if (ownerGrant.dailyRequestLimit > 0 && usage.todayRequests >= ownerGrant.dailyRequestLimit) {
              res.status(429).json({
                error: {
                  code: 'daily_quota_exceeded',
                  message: `Se alcanzó el límite diario de solicitudes (${ownerGrant.dailyRequestLimit}).`,
                },
              });
              return;
            }
            if (ownerGrant.monthlyTokenLimit > 0 && usage.monthTokens >= ownerGrant.monthlyTokenLimit) {
              res.status(429).json({
                error: {
                  code: 'monthly_quota_exceeded',
                  message: `Se alcanzó la cuota mensual de tokens (${ownerGrant.monthlyTokenLimit}).`,
                },
              });
              return;
            }
            if (ownerGrant.monthlyBudgetUsd > 0 && usage.monthCostUsd >= ownerGrant.monthlyBudgetUsd) {
              res.status(429).json({
                error: {
                  code: 'monthly_budget_exceeded',
                  message: `Se alcanzó el presupuesto mensual estimado ($${ownerGrant.monthlyBudgetUsd.toFixed(2)} USD).`,
                },
              });
              return;
            }
          }
        }
      }

      const rate = sharedRateLimiter.consume(`apikey:${keyRow.id}`, effectiveRateLimit, 60_000);
      res.setHeader('X-RateLimit-Limit', String(effectiveRateLimit));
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
        ownerUserId: keyRow.created_by ?? null,
        permissions,
        rateLimitPerMin: effectiveRateLimit,
        allowedModels: ownerAllowedModels,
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
