import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { generateTestToken } from '../../test/utils/auth-mock.js';

// Mock service role_permissions sebelum app diimport (pola case-shares test).
vi.mock('../../services/role-permissions.service.js', () => ({
  getTenantPermissionMatrix: vi.fn(),
  getRolePermissions: vi.fn(),
  setRolePermissions: vi.fn(),
  resetRolePermissions: vi.fn(),
}));

import { app } from '../../index.js';
import { getTenantPermissionMatrix } from '../../services/role-permissions.service.js';

describe('GET /api/auth/me/permissions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('mengembalikan matriks izin efektif untuk role pemilik token', async () => {
    (getTenantPermissionMatrix as any).mockResolvedValue({
      TEACHER: { cases: { create: true, read: false, update: true, delete: false } },
    });
    const token = generateTestToken('tenant-123', 'user-123', 'TEACHER');
    const res = await request(app)
      .get('/api/auth/me/permissions')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    // DB override menang atas statis untuk semua aksi cases:
    expect(res.body.data.permissions.cases).toEqual({
      create: true, read: false, update: true, delete: false,
    });
    // resource lain tanpa baris DB → fallback statis TEACHER (incidents = cru):
    expect(res.body.data.permissions.incidents.read).toBe(true);
    expect(res.body.data.permissions.incidents.delete).toBe(false);
    // admin.manage ada (tipe boolean):
    expect(typeof res.body.data.permissions.admin.manage).toBe('boolean');
  });

  it('fallback statis penuh saat DB gagal (tidak melempar error)', async () => {
    (getTenantPermissionMatrix as any).mockRejectedValue(new Error('db down'));
    const token = generateTestToken('tenant-123', 'user-123', 'TEACHER');
    const res = await request(app)
      .get('/api/auth/me/permissions')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.permissions.incidents.read).toBe(true);
  });

  it('401 tanpa token', async () => {
    const res = await request(app).get('/api/auth/me/permissions');
    expect(res.status).toBe(401);
  });
});
