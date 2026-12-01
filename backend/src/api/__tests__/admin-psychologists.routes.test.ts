import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

import { app } from '../../index.js';
import { generateTestToken } from '../../test/utils/auth-mock.js';
import { pool } from '../../db/pool.js';

/**
 * DELETE /api/admin/psychologists backs the "Hapus" button on the admin
 * psychologist list. The list is driven off `users` (role = PSYCHOLOGIST), so
 * deleting must soft-delete the LOGIN ACCOUNT too — the old code only touched
 * `school_psychologists`, the row stayed alive in `users`, and the psychologist
 * kept showing up in the UI after a "successful" delete.
 *
 * POST must also survive re-adding a psychologist whose email belongs to a
 * soft-deleted account: the unique index on (tenant_id, email) has no
 * deleted_at filter, so a blind INSERT 500s — the account must be restored.
 */

const TENANT = 'tenant-123';
const USER_ID = 'bbbbbbbb-2222-4222-8222-222222222222';
const PROFILE_ID = 'cccccccc-3333-4333-8333-333333333333';

describe('/api/admin/psychologists (admin psychologist list)', () => {
  let mockClient: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = {
      query: vi.fn(),
      release: vi.fn(),
    };
    (pool.query as any).mockImplementation((queryStr: string) => {
      // setTenantContext verifies the tenant is alive before every route runs.
      if (/FROM tenants/i.test(queryStr)) {
        return Promise.resolve({ rows: [{ tenant_id: TENANT }], rowCount: 1 });
      }
      return mockClient.query(queryStr);
    });
    (pool.connect as any).mockResolvedValue(mockClient);
  });

  /** Script the transactional queries the DELETE handler runs. */
  function mockDeleteDb(opts: { targetFound?: boolean; userUpdated?: number } = {}) {
    mockClient.query.mockImplementation(async (queryStr: string) => {
      if (/BEGIN|COMMIT|ROLLBACK/i.test(queryStr)) return { rows: [], rowCount: 0 };
      if (/FROM users/i.test(queryStr) && /LEFT JOIN school_psychologists/i.test(queryStr)) {
        return {
          rows: opts.targetFound === false ? [] : [{ user_id: USER_ID }],
          rowCount: opts.targetFound === false ? 0 : 1,
        };
      }
      if (/UPDATE school_psychologists/i.test(queryStr)) return { rows: [], rowCount: 1 };
      if (/UPDATE users/i.test(queryStr)) {
        const rowCount = opts.userUpdated ?? 1;
        return { rows: [], rowCount };
      }
      return { rows: [], rowCount: 0 };
    });
  }

  it('DELETE soft-deletes the login account, not just the profile', async () => {
    mockDeleteDb();
    const token = generateTestToken(TENANT, 'aaaaaaaa-1111-4111-8111-111111111111', 'IT_ADMIN');

    const res = await request(app)
      .delete(`/api/admin/psychologists?id=${PROFILE_ID}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const updates = mockClient.query.mock.calls
      .map((c: any[]) => c[0] as string)
      .filter((sql) => /UPDATE users/i.test(sql));
    expect(updates).toHaveLength(1);
    // The user update must flip deleted_at — that is what drops the row from
    // the admin list.
    expect(updates[0]).toMatch(/deleted_at = now\(\)/i);
    // And the profile row is soft-deleted in the same transaction.
    const profileUpdates = mockClient.query.mock.calls
      .map((c: any[]) => c[0] as string)
      .filter((sql) => /UPDATE school_psychologists/i.test(sql));
    expect(profileUpdates).toHaveLength(1);
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
  });

  it('DELETE resolves an id that is the linked user_id (no profile id)', async () => {
    mockDeleteDb();
    const token = generateTestToken(TENANT, 'aaaaaaaa-1111-4111-8111-111111111111', 'IT_ADMIN');

    const res = await request(app)
      .delete(`/api/admin/psychologists?id=${USER_ID}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('DELETE reports 404 when nothing matches, instead of a false success', async () => {
    mockDeleteDb({ targetFound: false });
    const token = generateTestToken(TENANT, 'aaaaaaaa-1111-4111-8111-111111111111', 'IT_ADMIN');

    const res = await request(app)
      .delete(`/api/admin/psychologists?id=${PROFILE_ID}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.query).not.toHaveBeenCalledWith('COMMIT');
  });

  it('DELETE 404s when the user UPDATE matched no row (rolled back)', async () => {
    mockDeleteDb({ userUpdated: 0 });
    const token = generateTestToken(TENANT, 'aaaaaaaa-1111-4111-8111-111111111111', 'IT_ADMIN');

    const res = await request(app)
      .delete(`/api/admin/psychologists?id=${PROFILE_ID}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('DELETE is refused without auth', async () => {
    const res = await request(app)
      .delete(`/api/admin/psychologists?id=${PROFILE_ID}`);
    expect(res.status).toBe(401);
  });

  describe('POST re-adding a psychologist with a previously deleted email', () => {
    function mockPostDb(opts: { deletedAccountExists?: boolean } = {}) {
      mockClient.query.mockImplementation(async (queryStr: string, params: any[] = []) => {
        if (/BEGIN|COMMIT|ROLLBACK/i.test(queryStr)) return { rows: [], rowCount: 0 };
        if (/SELECT 1 FROM users WHERE .* deleted_at IS NULL/i.test(queryStr)) {
          // Not an active duplicate.
          return { rows: [], rowCount: 0 };
        }
        if (/SELECT user_id FROM users/i.test(queryStr)) {
          return opts.deletedAccountExists
            ? { rows: [{ user_id: USER_ID }], rowCount: 1 }
            : { rows: [], rowCount: 0 };
        }
        if (/INSERT INTO users/i.test(queryStr)) {
          return { rows: [{ user_id: USER_ID }], rowCount: 1 };
        }
        if (/INSERT INTO school_psychologists/i.test(queryStr)) {
          return {
            rows: [{
              psychologist_id: PROFILE_ID, tenant_id: TENANT, user_id: USER_ID,
              full_name: params[2], expertise: params[3], consultation_fee: params[4],
              photo_url: null, is_active: true, created_at: '', updated_at: '',
            }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      });
    }

    it('restores the soft-deleted account instead of INSERT (unique email)', async () => {
      mockPostDb({ deletedAccountExists: true });
      const token = generateTestToken(TENANT, 'aaaaaaaa-1111-4111-8111-111111111111', 'IT_ADMIN');

      const res = await request(app)
        .post('/api/admin/psychologists')
        .set('Authorization', `Bearer ${token}`)
        .send({
          full_name: 'Dr. Sari', email: 'sari@sekolah.sch.id',
          password: 'pass123', expertise: 'Anak', consultation_fee: 100000,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user_id).toBe(USER_ID);

      const sqls = mockClient.query.mock.calls.map((c: any[]) => c[0] as string);
      expect(sqls.some((s) => /UPDATE users/i.test(s) && /deleted_at = NULL/i.test(s))).toBe(true);
      expect(sqls.some((s) => /INSERT INTO users/i.test(s))).toBe(false);
    });

    it('still INSERTs when no soft-deleted account holds the email', async () => {
      mockPostDb({ deletedAccountExists: false });
      const token = generateTestToken(TENANT, 'aaaaaaaa-1111-4111-8111-111111111111', 'IT_ADMIN');

      const res = await request(app)
        .post('/api/admin/psychologists')
        .set('Authorization', `Bearer ${token}`)
        .send({
          full_name: 'Dr. Budi', email: 'budi@sekolah.sch.id',
          password: 'pass123', expertise: 'Remaja', consultation_fee: 150000,
        });

      expect(res.status).toBe(201);
      const sqls = mockClient.query.mock.calls.map((c: any[]) => c[0] as string);
      expect(sqls.some((s) => /INSERT INTO users/i.test(s))).toBe(true);
    });

    it('409s on an ACTIVE duplicate email', async () => {
      mockPostDb({ deletedAccountExists: false });
      mockClient.query.mockImplementation(async (queryStr: string) => {
        if (/BEGIN|COMMIT|ROLLBACK/i.test(queryStr)) return { rows: [], rowCount: 0 };
        if (/SELECT 1 FROM users WHERE .* deleted_at IS NULL/i.test(queryStr)) {
          return { rows: [{ user_id: USER_ID }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      });
      const token = generateTestToken(TENANT, 'aaaaaaaa-1111-4111-8111-111111111111', 'IT_ADMIN');

      const res = await request(app)
        .post('/api/admin/psychologists')
        .set('Authorization', `Bearer ${token}`)
        .send({
          full_name: 'Dr. Sari', email: 'sari@sekolah.sch.id',
          password: 'pass123', expertise: 'Anak', consultation_fee: 100000,
        });

      expect(res.status).toBe(409);
    });
  });
});
