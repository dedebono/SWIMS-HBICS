import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/error-handler.middleware.js';
import { loginRateLimiter } from '../middleware/rate-limit.middleware.js';
import { authenticate } from '../middleware/auth.middleware.js';
import * as authService from '../services/auth.service.js';
import { createCaptcha, verifyCaptcha } from '../services/captcha.service.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { getTenantPermissionMatrix } from '../services/role-permissions.service.js';
import { setTenantContext } from '../middleware/tenant.middleware.js';
import { PERMISSIONS, type Role } from '@swims/shared';

const router = Router();

// ─── Validation Schemas ──────────────────────────────────────────────────────

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  tenant_slug: z.string().min(1),
  captcha_id: z.string().min(1),
  captcha_answer: z.string().min(1),
});

const refreshSchema = z.object({
  refresh_token: z.string().min(1),
});

// ─── POST /api/auth/login ────────────────────────────────────────────────────

router.post(
  '/login',
  loginRateLimiter,
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);

    // Verify captcha
    const captchaValid = verifyCaptcha(body.captcha_id, body.captcha_answer);
    if (!captchaValid) {
      return sendError(res, 'Invalid or expired captcha answer. Please try again.', 400);
    }

    const result = await authService.login(
      body.email,
      body.password,
      body.tenant_slug,
      req.ip,
    );

    sendSuccess(res, {
      access_token: result.tokens.accessToken,
      refresh_token: result.tokens.refreshToken,
      user: result.user,
    });
  }),
);

// ─── GET /api/auth/captcha ───────────────────────────────────────────────────

router.get(
  '/captcha',
  asyncHandler(async (req, res) => {
    const captcha = createCaptcha();
    sendSuccess(res, captcha);
  }),
);

// ─── POST /api/auth/refresh ──────────────────────────────────────────────────

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const body = refreshSchema.parse(req.body);
    const tokens = await authService.refreshAccessToken(body.refresh_token);

    sendSuccess(res, {
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
    });
  }),
);

// ─── GET /api/auth/me/permissions ───────────────────────────────────────────
// Matriks izin EFEKTIF untuk role pemilik token: baris DB per tenant menimpa
// matriks statis per resource+aksi (kontrak sama dengan permissions.middleware).
// Dipakai sidebar untuk menyembunyikan menu yang izinnya dimatikan.
const PERM_RESOURCES = [
  'cases', 'incidents', 'interventions', 'media_assets', 'alerts', 'reports',
  'consents', 'audit_logs', 'positive_observations', 'students',
  'appointments', 'availability', 'quisioner', 'staff_quisioner',
  'employee_counseling', 'admin',
] as const;
const PERM_ACTIONS = ['create', 'read', 'update', 'delete'] as const;

router.get(
  '/me/permissions',
  authenticate,
  setTenantContext,
  asyncHandler(async (req, res) => {
    const role = req.userRole as Role;
    let dbMatrix: Record<string, Record<string, Record<string, boolean>>> = {};
    try {
      dbMatrix = await getTenantPermissionMatrix(req.tenantId as string);
    } catch { /* DB gagal → fallback statis penuh (kontrak middleware) */ }

    const permissions: Record<string, Record<string, boolean>> = {};
    for (const resource of PERM_RESOURCES) {
      permissions[resource] = {};
      const actions = resource === 'admin' ? [...PERM_ACTIONS, 'manage' as const] : PERM_ACTIONS;
      for (const action of actions) {
        const dbAllowed = dbMatrix[role]?.[resource]?.[action];
        const staticAllowed = Boolean(
          (PERMISSIONS[role] as Record<string, Record<string, boolean>> | undefined)?.[resource]?.[action],
        );
        permissions[resource][action] =
          typeof dbAllowed === 'boolean' ? dbAllowed : staticAllowed;
      }
    }
    sendSuccess(res, { permissions });
  }),
);

// ─── POST /api/auth/logout ──────────────────────────────────────────────────

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await authService.revokeAllTokens(req.userId);
    sendSuccess(res, { message: 'Logged out successfully' });
  }),
);

export default router;
